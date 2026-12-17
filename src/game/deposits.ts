import { MAP_W, MAP_H } from './data';
import type { Inventory, ItemId } from './types';

export const reserves = {
  iron_ore: 5600, copper_ore: 3900, coal: 3300, stone: 4800,
  titanium_ore: 2400, water: 6000, oil: 3100,
};
export type Resource = keyof typeof reserves;
export type Site = { x:number; y:number; type:Resource; amount:number };
/** Number of finite sites on the starter world at the default richness. */
export const STARTER_SITE_TARGET = 96;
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
    ['iron_ore',17,68],['iron_ore',29,69],['copper_ore',18,60],['coal',31,60],
    ['stone',31,73],['water',14,75],['oil',39,65],['titanium_ore',10,53],
    ['iron_ore',52,8],['copper_ore',58,29],['coal',47,31],['stone',60,15],
    ['iron_ore',70,20],['coal',78,10],['copper_ore',82,31],['stone',75,39],
    ['iron_ore',88,15],['copper_ore',90,39],['coal',40,42],['stone',22,39],
    ['iron_ore',30,44],['copper_ore',65,43],['iron_ore',100,10],['copper_ore',104,26],
    ['coal',110,40],['stone',98,44],['iron_ore',116,18],['copper_ore',122,48],
    ['coal',120,34],['stone',126,12],['iron_ore',108,54],['copper_ore',30,56],
  ];
  // Keep neighbouring finite cells a couple of tiles apart. A miner still
  // reads a coherent field, while one machine does not instantly consume an
  // entire cluster in a single extraction tick.
  const offsets=[[0,0],[2,0],[-2,0],[0,2],[0,-2],[2,2],[-2,2],[2,-2],[-2,-2]];
  for(let i=0;i<anchors.length;i++) {
    const [type,cx,cy]=anchors[i];
    // Small fields get 2-4 sites and major fields get 5-9 sites.
    const count=2+Math.floor(randomAt(seed,700+i)*4);
    const order=offsets.map((_,k)=>k).filter(k=>k!==0).sort((a,b)=>randomAt(seed,900+i*13+a)-randomAt(seed,900+i*13+b));
    add(type,cx,cy);
    for(const k of order.slice(0,count-1)) add(type,cx+offsets[k][0],cy+offsets[k][1]);
  }
  const kinds:Resource[]=['iron_ore','copper_ore','stone','coal','water','oil','titanium_ore'];
  for(let i=0;sites.length<STARTER_SITE_TARGET && i<80;i++) {
    const x=42+Math.floor(randomAt(seed,2000+i*2)*(MAP_W-42));
    const y=10+Math.floor(randomAt(seed,2001+i*2)*(MAP_H-20));
    const type=kinds[Math.floor(randomAt(seed,2100+i)*kinds.length)];
    // Two nearby cells are preferred so the fallback never creates a new
    // scattered one-tile field just to hit the target count.
    add(type,x,y);
    if(sites.length<STARTER_SITE_TARGET && randomAt(seed,2200+i)>.35) add(type,x+1,y);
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
