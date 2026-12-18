import {fits,bag,BAG} from './inventory';
import {PAYLOAD,ROCKET_AU_PER_SECOND} from './rates';
import {type Galaxy} from './galaxy';
import { flightTier, FLIGHT_TIERS, ITEMS, RECIPES, SAIL_GOAL } from './data';
import type { GameState,Inventory,ItemId,RecipeId } from './types';

export const cargoLimit=600;
export const warpAUPerSecond=10000;
export const tripFuel={warp:2,rod:1};
export const tripSeconds=(system:Galaxy['systems'][number])=>Math.ceil(2*distanceAU(system)/warpAUPerSecond)+20;
export const fuelMJ=Object.fromEntries(Object.entries(ITEMS)
  .filter(([,item])=>!!item.fuel)
  .map(([id,item])=>[id,item.fuel!.mj])) as Partial<Record<ItemId,number>>;
export const flightProfile=(s:GameState)=>FLIGHT_TIERS[flightTier(s.done)];
export const MECH_SOLAR_RECHARGE_MJ_PER_SECOND=.35;
export function solarRecharge(s:GameState,dt:number,efficiency:number){
  const cap=flightProfile(s).capacity,current=s.charge??60;
  const next=Math.min(cap,current+Math.max(0,dt)*MECH_SOLAR_RECHARGE_MJ_PER_SECOND*Math.max(0,Math.min(1,efficiency)));
  s.charge=next;
  return next-current;
}
/** Three-dimensional interstellar distance used by the route planner. */
export function distanceAU(system:{position?:{x:number;y:number;z:number};positionAU?:{x:number;y:number;z:number}}) {
  const p=system.positionAU??system.position;
  return p?Math.hypot(p.x,p.y,p.z):0;
}
export function refuel(s:GameState,id:ItemId) {
  const energy=fuelMJ[id];
  if(!energy||!s.inv[id]) return false;
  const current=s.charge??60;
  const cap=flightProfile(s).capacity;
  if(current>=cap) return false;
  s.inv[id]!--;
  s.charge=Math.min(cap,current+energy);
  return true;
}

export function loadFuelChamber(s:GameState,id:ItemId,requested=99,targetIndex?:number){
  const available=Math.max(0,Math.floor(s.inv[id]??0));
  if(!fuelMJ[id]||!available)return {ok:false,loaded:0,reason:'燃料不足'};
  const chambers=s.chambers??=(Array.from({length:6},()=>null));
  const slot=chambers.findIndex(c=>c?.id===id&&c.count<99);
  const index=targetIndex??(slot>=0?slot:chambers.findIndex(c=>c===null));
  if(!Number.isInteger(index)||index<0||index>=chambers.length)return {ok:false,loaded:0,reason:targetIndex===undefined?'燃料舱已满':'无效槽位'};
  if(chambers[index]&&chambers[index]!.id!==id)return {ok:false,loaded:0,reason:'该燃料格已装入其他燃料'};
  const current=chambers[index]?.count??0;
  const loaded=Math.min(available,Math.max(1,Math.floor(requested)),99-current);
  if(!loaded)return {ok:false,loaded:0,reason:'该燃料格已满 99 件'};
  chambers[index]={id,count:current+loaded};
  s.inv[id]=available-loaded;
  return {ok:true,loaded};
}

export function unloadFuelChamber(s:GameState,index:number,requested=99){
  const slot=s.chambers?.[index];
  if(!slot)return {ok:false,unloaded:0};
  const unloaded=Math.min(slot.count,Math.max(1,Math.floor(requested)));
  if(!fits(bag(s),slot.id,unloaded,BAG))return {ok:false,unloaded:0};
  s.inv[slot.id]=(s.inv[slot.id]??0)+unloaded;
  slot.count-=unloaded;
  if(!slot.count)s.chambers![index]=null;
  return {ok:true,unloaded};
}

export function loadBoostChamber(s:GameState,id:ItemId,count=50){
  if(!ITEMS[id]?.boost)return {ok:false,loaded:0,reason:'速率燃料不匹配'};
  const amount=Math.min(Math.max(0,Math.floor(s.inv[id]??0)),Math.max(1,Math.floor(count)),50-(s.burstCount??0));
  if(!amount)return {ok:false,loaded:0,reason:'速率物品格已满或背包库存不足'};
  s.inv[id]=(s.inv[id]??0)-amount;s.burstCell=id;s.burstCount=(s.burstCount??0)+amount;
  return {ok:true,loaded:amount};
}

export function unloadBoostChamber(s:GameState,count=50){
  const id=s.burstCell,amount=Math.min(Math.max(0,Math.floor(s.burstCount??0)),Math.max(1,Math.floor(count)));
  if(!id||!amount||!fits(bag(s),id,amount,BAG))return {ok:false,unloaded:0};
  s.inv[id]=(s.inv[id]??0)+amount;s.burstCount=(s.burstCount??0)-amount;
  if(!s.burstCount)s.burstCell=undefined;
  return {ok:true,unloaded:amount};
}

export function burn(s:GameState,dt:number,powerMW:number,boost=false) {
  if(dt<=0)return true;
  const rate=Math.max(0,Math.min(powerMW,flightProfile(s).peak));
  if(boost&&(s.boostLeft??0)<=0){
    if(!s.burstCell||!(s.burstCount??0))return false;
    s.burstCount!--;s.boostLeft=ITEMS[s.burstCell].boost!.duration;
    if(!s.burstCount)s.burstCell=undefined;
  }
  let charge=Math.max(0,s.charge??60),needed=Math.max(0,dt)*rate;
  while(charge+1e-9<needed){
    if(!s.core||s.core.mj<=1e-9){
      const chamber=s.chambers?.find(slot=>slot&&slot.count>0&&fuelMJ[slot.id]);
      if(!chamber)break;
      chamber.count--;
      s.core={id:chamber.id,mj:fuelMJ[chamber.id]!};
      if(!chamber.count)s.chambers![s.chambers!.indexOf(chamber)]=null;
    }
    const transfer=Math.min(needed-charge,s.core.mj);
    charge+=transfer;s.core.mj-=transfer;
    if(s.core.mj<=1e-9)s.core=undefined;
  }
  s.charge=Math.max(0,charge-needed);
  if(boost)s.boostLeft=Math.max(0,(s.boostLeft??0)-Math.max(0,dt));
  return s.charge>0||!!s.core?.mj||!!s.chambers?.some(slot=>slot&&slot.count>0);
}

export function explored(g:Galaxy,i:number,s?:GameState) {
  const system=g.systems[i];
  return !!system && (i===0 || !!s?.visitedSystems?.includes(system.id));
}

const rockets=40;
export const goal={rockets,panels:rockets*PAYLOAD.panel};
export function flightSeconds(s:GameState){
  return (s.galaxy?.systems[0].planets[0]?.orbitAU??1)/ROCKET_AU_PER_SECOND;
}
export const reserved=(s:GameState)=>(s.project?.rockets??0)+(s.rocketsInFlight?.length??0);
export function deliver(s:GameState,selected?:string) {
  if(!s.done.includes('launch_vehicle')||s.dyson.sails<SAIL_GOAL)return 0;
  let count=0;
  const pads=Object.values(s.tiles).filter(t=>t.type==='launchpad');
  let remaining=goal.rockets-reserved(s);
  for(const pad of pads)if(pad.type==='launchpad')remaining-=pad.inbuf.rocket??0;
  for(const pad of pads){
    if(pad.type!=='launchpad'||selected&&selected!==pad.x+','+pad.y)continue;
    const n=Math.min(remaining,s.inv.rocket??0,Math.floor((s.inv.panel??0)/PAYLOAD.panel),
      4-(pad.inbuf.rocket??0),Math.floor((24-(pad.inbuf.panel??0))/PAYLOAD.panel));
    if(n<=0)continue;
    s.inv.rocket!-=n;s.inv.panel!-=n*PAYLOAD.panel;
    pad.inbuf.rocket=(pad.inbuf.rocket??0)+n;
    pad.inbuf.panel=(pad.inbuf.panel??0)+n*PAYLOAD.panel;
    count+=n;remaining-=n;
  }
  return count;
}

export function advanceRockets(s:GameState,dt:number){
  const flights=s.rocketsInFlight;
  if(!flights?.length)return;
  for(let i=flights.length-1;i>=0;i--){
    flights[i]-=dt;
    if(flights[i]>1e-9)continue;
    flights.splice(i,1);
    const p=s.project??={rockets:0,panels:0};
    p.rockets++;p.panels+=PAYLOAD.panel;
    if(p.rockets===goal.rockets)s.events.push({kind:'victory'});
  }
}

// Allocate whole batches across the entire order. Reserve the two coupled
// oil products until all consumers have contributed their net demand.
export function requirements(order:Inventory) {
  const raw:Inventory={}, totals:Inventory={};
  const batches:Partial<Record<RecipeId,number>>={};
  const times={exchange:0,smelter:0,assembler:0,lab:0,refinery:0,chemical:0,separator:0};
  const routes=new Map<ItemId,typeof RECIPES[keyof typeof RECIPES]>();
  const ids=new Map(Object.entries(RECIPES).map(([k,r])=>[r,k as RecipeId]));
  for(const r of Object.values(RECIPES)){
    if(r===RECIPES.discharge||r===RECIPES.cracking||r===RECIPES.hydrotreat)continue;
    for(const item of Object.keys(r.out) as ItemId[])if(!routes.has(item))routes.set(item,r);
  }
  // Cracking is an optional outlet. Always budget graphite from coal.
  routes.set('graphite',RECIPES.smelt_graphite);
  function expand(id:ItemId,n:number) {
    if(n<=0)return;
    const r=routes.get(id);
    if(!r){raw[id]=(raw[id]??0)+n;return;}
    const prev=totals[id]??0;
    totals[id]=prev+n;
    if(id==='naphtha'||id==='hydrogen')return;
    const out=r.out[id]!;
    const count=Math.ceil((prev+n)/out)-Math.ceil(prev/out);
    if(!count)return;
    const key=ids.get(r)!;
    batches[key]=(batches[key]??0)+count;
    times[r.building]+=count*r.time;
    for(const [k,v] of Object.entries(r.in))expand(k as ItemId,v*count);
  }
  for(const [id,n] of Object.entries(order))expand(id as ItemId,n);
  const basic=RECIPES.naphtha,hydro=RECIPES.hydrotreat,water=RECIPES.hydrogen;
  const oil=totals.naphtha??0,h=totals.hydrogen??0;
  // Each pair of routes consumes oil. Only recycle hydrogen that is
  // surplus to the rest of the factory; top up shortages by electrolysis.
  const a=basic.out.naphtha!,b=basic.out.hydrogen!,c=hydro.out.naphtha!,d=hydro.in.hydrogen!;
  const treat=Math.max(0,Math.floor((oil*b-h*a)/(c*b+d*a)));
  const refine=Math.ceil((oil-treat*c)/a);
  const split=Math.max(0,Math.ceil((h+treat*d-refine*b)/water.out.hydrogen!));
  const excess={naphtha:refine*a+treat*c-oil,hydrogen:refine*b+split*water.out.hydrogen!-treat*d-h};
  for(const [recipe,batches] of [[basic,refine],[hydro,treat],[water,split]] as const){
    if(!batches)continue;
    times[recipe.building]+=recipe.time*batches;
    for(const [id,n] of Object.entries(recipe.in))if(id!=='hydrogen')expand(id as ItemId,n*batches);
  }
  return {raw,times,totals,refine,treat,split,excess,batches:{...batches,naphtha:refine,hydrotreat:treat,hydrogen:split}};
}
