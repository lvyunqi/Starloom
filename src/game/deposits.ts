import { MAP_W, MAP_H } from './data';
import type { Inventory, ItemId } from './types';

export const reserves = {
  iron_ore: 5600, copper_ore: 3900, coal: 3300, stone: 4800,
  titanium_ore: 2400, water: 6000, oil: 3100,
};
export type Resource = keyof typeof reserves;
export type Site = { x:number; y:number; type:Resource; amount:number };
/** Approximate finite-site budget on the starter world at default richness. */
export const STARTER_SITE_TARGET = 420;
export function randomAt(seed:number,k:number) {
  let n = Math.imul(seed ^ Math.imul(k+1,0x9e3779b9),0x21f0aaad);
  n = Math.imul(n^(n>>>16),0x735a2d97);
  return ((n^(n>>>15))>>>0)/4294967296;
}

// Use canonical expanded coordinates for both the catalog and the simulation.
export function deposits(seed:number, factor=1) {
  const sites:Site[]=[];
  const occupied=new Set<string>();
  function add(type:Resource,x:number,y:number) {
    x=((Math.round(x)%MAP_W)+MAP_W)%MAP_W;
    y=Math.round(y);
    if(y<0||y>=MAP_H) return;
    const key=x+','+y;
    if(occupied.has(key)) return;
    occupied.add(key);
    const amount=Math.round(reserves[type]*factor*(.8+.4*randomAt(seed,y*MAP_W+x)));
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
  // Remote fields cover the whole 320x160 sphere. Their centres are separated
  // into broad sectors, so the map reads as mineral provinces instead of a
  // handful of unrelated dots.
  for(let i=0;i<40;i++) {
    const sectorX=i%8, sectorY=Math.floor(i/8);
    const x=52+sectorX*32+Math.floor(randomAt(seed,3000+i*2)*18);
    const y=10+sectorY*29+Math.floor(randomAt(seed,3001+i*2)*16);
    anchors.push([kinds[Math.floor(randomAt(seed,3100+i)*kinds.length)],x,y]);
  }
  // Keep the centre clear inside a miner's seven-cell fan. The surrounding
  // annulus still reads as one dense vein on the map, while a miner at the
  // centre has a deterministic one-site head and does not skip unpredictably.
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
  const {spent,retained={}}=g as Record<string,unknown>;
  const valid=(v:unknown,old:boolean)=>!!v && typeof v==='object' && !Array.isArray(v) &&
    Object.entries(v).every(([k,n])=>String(Number(k))===k && Number.isInteger(+k) && +k>=0 && +k<MAP_W*MAP_H &&
      (old?typeof n==='string' && Object.hasOwn(reserves,n):Number.isSafeInteger(n) && n>=0));
  return valid(spent,false)&&valid(retained,true);
}
