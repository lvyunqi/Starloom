import {hasWater,type Galaxy} from './galaxy';
import { flightTier, FLIGHT_TIERS, ITEMS, RECIPES, SAIL_GOAL } from './data';
import { BAG,bag,fits } from './inventory';
import type { GameState,Inventory,ItemId } from './types';

export const cargoLimit=600;
export const fuelMJ={coal:12,graphite:30,fuel:75,rod:120};
export const flightProfile=(s:GameState)=>FLIGHT_TIERS[flightTier(s.done)];
/** Three-dimensional interstellar distance used by the route planner. */
export function distanceAU(system:{position?:{x:number;y:number;z:number};positionAU?:{x:number;y:number;z:number}}) {
  const p=system.positionAU??system.position;
  return p?Math.hypot(p.x,p.y,p.z):0;
}
export function refuel(s:GameState,id:keyof typeof fuelMJ) {
  if(!Object.hasOwn(fuelMJ,id)||!s.inv[id]) return false;
  const current=s.charge??60;
  const cap=flightProfile(s).capacity;
  if(current>=cap) return false;
  s.inv[id]!--;
  s.charge=Math.min(cap,current+fuelMJ[id]);
  return true;
}

export function burn(s:GameState,dt:number,boost:boolean) {
  s.charge=Math.max(0,(s.charge??60)-Math.max(0,dt)*(boost?flightProfile(s).peak:1));
  return s.charge>0;
}

export function explored(g:Galaxy,i:number,s?:GameState) {
  const system=g.systems[i];
  return !!system && (i===0 || !!s?.visitedSystems?.includes(system.id));
}

export function scoutPlan(s:GameState,i:number) {
  const g=s.galaxy, system=g?.systems[i];
  if(!g||!system||explored(g,i,s)||system.starType==='black_hole') return;
  const time=Math.ceil(distanceAU(system)/10000)+20;
  const reason=s.scouting||s.voyage?'任务进行中':!s.done.includes('fusion')?'需聚变动力':
    !s.done.includes('curvature')?'需曲率航行':(s.inv.warp??0)<2?'缺曲率芯 ×2':!s.inv.rod?'缺聚变棒':'';
  return {system:system.id,time,reason};
}
export function scout(s:GameState,i:number) {
  const plan=scoutPlan(s,i);
  if(!plan||plan.reason) return false;
  s.inv.warp!-=2;
  s.inv.rod!--;
  s.scouting={system:plan.system,left:plan.time,total:plan.time};
  return true;
}

export function route(s:GameState,i:number,j:number,id:ItemId) {
  const system=s.galaxy?.systems[i], p=system?.planets[j];
  if(!system||!explored(s.galaxy!,i,s)||!p||p.type==='starter'||!Object.hasOwn(ITEMS,id)) return;
  const inter=i!==0;
  const amount=id==='water'?(hasWater(p)?cargoLimit:0):Math.min(cargoLimit,p.resources[id]??0);
  // The simulation compresses interstellar flight into seconds while keeping
  // the persisted distance in AU for the star map and future seamless flight.
  const time=inter?Math.ceil(distanceAU(system)/10000)+20:20;
  const reason=!amount?'已耗尽':s.voyage||s.scouting?'任务进行中':!s.done.includes('fusion')?'需聚变动力':
    inter&&!s.done.includes('curvature')?'需曲率航行':inter&&(s.inv.warp??0)<2?'缺曲率芯 ×2':!s.inv.rod?'缺聚变棒':'';
  return {amount,time,reason,inter,p};
}

export function dispatch(s:GameState,i:number,j:number,id:ItemId) {
  const trip=route(s,i,j,id);
  if(!trip||trip.reason) return false;
  const {amount,time,inter,p}=trip;
  if(inter) s.inv.warp!-=2;
  s.inv.rod!--;
  if(id!=='water') p.resources[id]!-=amount;
  s.voyage={amount,id,total:time,left:time};
  return true;
}
export function advanceVoyage(s:GameState,dt:number) {
  if(s.scouting) {
    s.scouting.left-=dt;
    if(s.scouting.left<=0) {
      (s.visitedSystems??=[]).push(s.scouting.system);
      delete s.scouting;
    }
    return;
  }
  const v=s.voyage;
  if(!v) return;
  v.left=Math.max(0,v.left-dt);
  if(v.left || !fits(bag(s),v.id,v.amount,BAG)) return;
  s.inv[v.id]=(s.inv[v.id]??0)+v.amount;
  delete s.voyage;
}

export const goal={rockets:40,panels:240};
export function deliver(s:GameState) {
  if(!s.done.includes('orbital')||s.dyson.sails<SAIL_GOAL) return 0;
  const p=s.project??={rockets:0,panels:0};
  const rockets=Math.min(goal.rockets-p.rockets,s.inv.rocket??0);
  const panels=Math.min((p.rockets+rockets)*6-p.panels,s.inv.panel??0);
  if(rockets<0||panels<0) return 0;
  p.rockets+=rockets; p.panels+=panels;
  s.inv.rocket=(s.inv.rocket??0)-rockets;
  s.inv.panel=(s.inv.panel??0)-panels;
  return rockets+panels;
}

// Standard route assumes local electrolysis even when imported gas is available.
export function requirements(order:Inventory) {
  const raw:Inventory={}, totals:Inventory={};
  const times={smelter:0,assembler:0,lab:0};
  function expand(id:ItemId,n:number) {
    if(n<=0) return;
    const r=Object.values(RECIPES).find(r=>r.out[id]);
    if(!r) {raw[id]=(raw[id]??0)+n;return;}
    const count=n/r.out[id]!;
    times[r.building]+=count*r.time;
    totals[id]=(totals[id]??0)+n;
    for(const [k,v] of Object.entries(r.in)) expand(k as ItemId,v*count);
  }
  for(const [id,n] of Object.entries(order)) expand(id as ItemId,n);
  return {raw,times,totals};
}
