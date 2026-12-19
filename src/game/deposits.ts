import { MAP_W, MAP_H } from './data';
import type { Inventory, ItemId } from './types';

export const reserves = {
  iron_ore: 5600, copper_ore: 3900, coal: 3300, stone: 4800,
  titanium_ore: 2400, water: 6000, oil: 3100,
};
export type Resource = keyof typeof reserves;
export type Site = { x:number; y:number; type:Resource; amount:number };
export function randomAt(seed:number,k:number) {
  let n = Math.imul(seed ^ Math.imul(k+1,0x9e3779b9),0x21f0aaad);
  n = Math.imul(n^(n>>>16),0x735a2d97);
  return ((n^(n>>>15))>>>0)/4294967296;
}

// Use canonical expanded coordinates for both the catalog and the simulation.
export function deposits(seed:number, factor=1, previous=false, legacy=false) {
  const sites:Site[]=[];
  const occupied=new Set<string>();
  function add(type:Resource,x:number,y:number) {
    // Keep the legacy seed sequence so old mineral cells retain their coordinates.
    if(type==='water') return;
    x=((Math.round(x)%MAP_W)+MAP_W)%MAP_W;
    y=Math.round(y);
    if(y<0||y>=MAP_H) return;
    const key=x+','+y;
    if(occupied.has(key)) return;
    occupied.add(key);
    const amount=Math.round(reserves[type]*factor*(.8+.4*randomAt(seed,y*(legacy?320:MAP_W)+x)));
    sites.push({type,x,y,amount});
  }
  // Each field has a centre and a seeded ring of neighbouring finite sites.
  // This keeps mineral regions visually clustered while preserving exact
  // depletion and deterministic preview values.
  const anchors:[Resource,number,number][]=[
    // Home belt: authored fields stay close enough to form readable mining
    // regions around the landing site.
    ['iron_ore',17,68],['iron_ore',29,69],['copper_ore',18,60],['coal',31,60],
    ['stone',31,73],['water',14,75],['oil',39,65],['titanium_ore',10,53],
  ];
  const kinds:Resource[]=['iron_ore','copper_ore','stone','coal','water','oil','titanium_ore'];
  // Remote fields cover the whole expanded sphere. Their centres are separated
  // into broad sectors, so the map reads as mineral provinces instead of a
  // handful of unrelated dots.
  for(let i=0;i<40;i++) {
    const sectorX=i%8, sectorY=Math.floor(i/8);
    const x=52+sectorX*32+Math.floor(randomAt(seed,3000+i*2)*18);
    const y=10+sectorY*29+Math.floor(randomAt(seed,3001+i*2)*16);
    anchors.push([kinds[Math.floor(randomAt(seed,3100+i)*kinds.length)],x,y]);
  }
  if (!previous) {
    // Fill the strip either side of the longitude seam and the gaps between rows.
    for(let i=0;i<32;i++) {
      const x=i<12? 7+(i%3)*16 : 77+((i-12)%7)*32;
      const y=i<12? [17,39,98,136][Math.floor(i/3)]+(i%3===1?12:0) : 31+Math.floor((i-12)/7)*42;
      anchors.push([kinds[Math.floor(randomAt(seed,4100+i)*kinds.length)],x,y]);
    }
    if(!legacy) {
      // More room between seams, while each seam still supports a mining fan.
      anchors[2]=['copper_ore',15,58];
      anchors[3]=['coal',34,56];
      anchors[4]=['stone',33,80];
      anchors[6]=['oil',44,66];
      anchors[7]=['titanium_ore',8,47];
      for(let i=0;i<16;i++) {
        const x=i<10?332+30*(i%2):35+56*(i-10);
        const y=i<10?17+33*Math.floor(i/2):168;
        anchors.push([kinds[Math.floor(randomAt(seed,4300+i)*kinds.length)],x,y]);
      }
    }
    anchors.forEach(([type,x,y],i)=>{
      // Keep the landing iron's western edge accessible to the tutorial miner.
      const cx=i===1?x+2:x;
      const count=12+Math.floor(randomAt(seed,700+i)*8);
      // All lower Manhattan shells are filled first so every cell has a path
      // back to the centre, even for a partially filled outer shell.
      const offsets=[];
      for(let dy=-3;dy<=3;dy++) for(let dx=-3;dx<=3;dx++) {
        const shell=Math.abs(dx)+Math.abs(dy);
        if(shell>3 || (i===1 && dx < -2)) continue;
        const noise=randomAt(seed,5000+i*49+(dy+3)*7+dx+3);
        offsets.push({dx,dy,order:shell+noise});
      }
      offsets.sort((a,b)=>a.order-b.order);
      add(type,x,y);
      // Leave a one-intersection service aisle through new fields. Moving
      // the smaller lobe preserves the number of sites and connected fans.
      const vertical=i%2===0;
      for(const {dx,dy} of offsets.slice(0,count)) {
        const aisle=!legacy && (vertical?dx:dy)>0;
        add(type,cx+dx+Number(aisle && vertical),y+dy+Number(aisle && !vertical));
      }
    });
    return sites;
  }
  // Reconstruct 1.16 fields for spent cells and working miners on old saves.
  const offsets:{x:number;y:number}[]=[];
  for(let y=-6;y<=6;y++) for(let x=-6;x<=6;x++) {
    const radius=x*x+y*y;
    if(radius>=16 && radius<=52) offsets.push({x,y});
  }
  for(let i=0;i<anchors.length;i++) {
    const [type,cx,cy]=anchors[i];
    const count=6+Math.floor(randomAt(seed,700+i)*7);
    const order=offsets.map((_,k)=>k).sort((a,b)=>{
      const da=offsets[a].x*offsets[a].x+offsets[a].y*offsets[a].y;
      const db=offsets[b].x*offsets[b].x+offsets[b].y*offsets[b].y;
      return da-db || randomAt(seed,900+i*31+a)-randomAt(seed,900+i*31+b);
    });
    const centre=offsets.findIndex(p=>p.x===0&&p.y===0);
    add(type,cx,cy);
    for(const k of order.filter(k=>k!==centre).slice(0,count-1)) add(type,cx+offsets[k].x,cy+offsets[k].y);
  }
  return sites;
}

export function initialStock(seed:number,factor:number):Inventory {
  const totals:Inventory={};
  for(const {type,amount} of deposits(seed,factor)) totals[type]=(totals[type]??0)+amount;
  return totals;
}
export function validGeology(g:unknown) {
  if(g===undefined) return true;
  if(!g || typeof g!=='object') return false;
  const {rings}=g as {rings?:{north:number;south:number}};
  if(rings!==undefined && (!rings||![rings.north,rings.south].every(n=>Number.isInteger(n)&&n>=0&&n<=40))) return false;
  const {spent,retained={},veins,legacySurvey,surveyCut}=g as Record<string,unknown>;
  if(surveyCut!==undefined && (typeof surveyCut!=='number'||!Number.isInteger(surveyCut)||surveyCut<1||surveyCut>320)) return false;
  if(legacySurvey!==undefined && typeof legacySurvey!=='boolean') return false;
  if(veins!==undefined && typeof veins!=='boolean') return false;
  const valid=(v:unknown,old:boolean)=>!!v && typeof v==='object' && !Array.isArray(v) &&
    Object.entries(v).every(([k,n])=>String(Number(k))===k && Number.isInteger(+k) && +k>=0 && +k<MAP_W*MAP_H &&
      (old?typeof n==='string' && Object.hasOwn(reserves,n):Number.isSafeInteger(n) && n>=0));
  return valid(spent,false)&&valid(retained,true);
}
