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
export function deposits(seed:number, factor=1) {
  const sites:Site[]=[];
  function add(type:Resource,x:number,y:number) {
    const amount=Math.round(reserves[type]*factor*(.8+.4*randomAt(seed,y*MAP_W+x)));
    sites.push({type,x,y,amount});
  }
  add('iron_ore',17,68); add('iron_ore',16,69); add('iron_ore',29,69);
  add('copper_ore',18,60); add('copper_ore',19,60);
  add('coal',31,60); add('stone',31,73);
  add('water',14,75); add('oil',39,65); add('titanium_ore',10,53);
  const kinds:Resource[]=['iron_ore','copper_ore','stone','coal','water','oil','titanium_ore'];
  for(let i=0;i<22;i++) {
    // Stratify by longitude so no two remote sites coincide.
    const x=52+i*12+Math.floor(randomAt(seed,2*i)*9);
    const y=23+Math.floor(randomAt(seed,2*i+1)*114);
    add(kinds[i%kinds.length],x,y);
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
