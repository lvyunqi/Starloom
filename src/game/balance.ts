import {replacement} from './fabrication';
import {BUILDINGS,INDUSTRY_RATE,INDUSTRY_RECIPE_TIER,INDUSTRY_UPGRADE_COST,RECIPES,SAIL_GOAL,TECHS} from './data';
import {goal,cargoLimit,requirements,tripFuel} from './expedition';
import {equipment,kitSeconds} from './inventory';
import {EJECTOR_TIME,MINER_TIME,PAD_TIME,logisticsRates,sorterPower,machinePower,recipeRate,type Tier} from './rates';
import type {Inventory,ItemId,Kit,RecipeId} from './types';

export const shell:Inventory={solar_sail:SAIL_GOAL,rocket:goal.rockets,panel:goal.panels};
export function addOrder(order:Inventory,more:Inventory,count=1){
  for(const [k,n] of Object.entries(more)){
    const id=k as ItemId;
    order[id]=(order[id]??0)+count*n;
  }
  return order;
}
export const researchOrder=()=>TECHS.reduce((bag,t)=>addOrder(bag,t.cost),{} as Inventory);
export function campaign(extra:Inventory={}){
  // One mother tower, two remote landing kits and one reusable freighter.
  const fleet=addOrder({freighter:1},BUILDINGS.relay.cost,3);
  const order=addOrder(addOrder(addOrder({...shell},researchOrder()),fleet),extra);
  const {raw}=requirements(order);
  const trips={lodestone:Math.ceil(raw.lodestone!/cargoLimit)+2,prism_ore:Math.ceil(raw.prism_ore!/cargoLimit)+2};
  const fuel=addOrder({},tripFuel,trips.lodestone+trips.prism_ore);
  addOrder(order,fuel);
  return {order,trips,fuel,fleet,bill:requirements(order),researchSeconds:TECHS.reduce((n,t)=>n+t.time,0)};
}

// A recipe gets its own bank of machines. A requested floor of I/II still
// respects hard recipe gates. Arms use the same grade as the attached machine.
export function planLine(order:Inventory,minutes:number,floor:Tier){
  if(!Number.isFinite(minutes)||minutes<=0)throw Error('Invalid production horizon');
  const bill=requirements(order),cost:Inventory={};
  const counts:Partial<Record<Kit,number>>={};
  let power=0,craft=0,activeMJ=0;
  function install(id:Kit,n:number,t:Tier){
    if(!n)return;
    counts[id]=(counts[id]??0)+n;
    addOrder(cost,equipment[id].cost,n);
    craft+=n*kitSeconds(id);
    const item=replacement(id,t);
    if(item){
      addOrder(cost,RECIPES[item].in,n);
      craft+=n*RECIPES[item].time;
    }else{
      if(t>=2)addOrder(cost,INDUSTRY_UPGRADE_COST[2],n);
      if(t>=3)addOrder(cost,INDUSTRY_UPGRADE_COST[3],n);
    }
    if(id==='sorter')power+=sorterPower(t)*n;
    else if(BUILDINGS[id].power>0)power+=machinePower(id,t)*n;
  }
  const ceil=(n:number)=>Math.ceil(n-1e-9);
  const rows=Object.entries(bill.batches).filter(([,n])=>n>0).map(([key,batches])=>{
    const id=key as RecipeId,r=RECIPES[id];
    const tier=Math.max(floor,INDUSTRY_RECIPE_TIER[id]??1) as Tier;
    const rate=recipeRate(id,tier),seconds=rate.seconds*batches;
    const machines=ceil(seconds/(minutes*60));
    const arms=machines*(rate.feeds+rate.exits);
    activeMJ+=rate.energyMJ*batches;
    install(r.building,machines,tier);
    install('sorter',arms,tier);
    return {id,tier,batches,machines,arms,seconds,power:machines*rate.power};
  });
  // One active mineral site per miner is conservative. Imported materials
  // arrive in lots and should be buffered, never counted as local mining.
  const feeds=Object.entries(bill.raw).map(([key,n])=>{
    const id=key as ItemId;
    const source=id==='water'?'pump':id==='oil'?'well':id==='lodestone'||id==='prism_ore'?null:'miner';
    const perMinute=n/minutes,seconds=(source==='miner'?MINER_TIME:1)/INDUSTRY_RATE[floor];
    const machines=source?ceil(perMinute*seconds/60):0;
    if(source){
      install(source,machines,floor);
      activeMJ+=machinePower(source,floor)*n*seconds/1000;
    }
    return {id,perMinute,machines,belts:ceil(perMinute/logisticsRates(floor).belt)};
  });
  for(const [type,time,n] of [['launchpad',PAD_TIME,order.rocket??0],['ejector',EJECTOR_TIME,order.solar_sail??0]] as const){
    const seconds=n*time/INDUSTRY_RATE[floor];
    const machines=ceil(seconds/(minutes*60));
    install(type,machines,floor);
    install('sorter',machines*(type==='launchpad'?2:1),floor);
    activeMJ+=machinePower(type,floor)*seconds/1000;
  }
  install('solar',ceil(power/-BUILDINGS.solar.power),1);
  return {rows,feeds,cost,counts,power,craft,activeMJ};
}
