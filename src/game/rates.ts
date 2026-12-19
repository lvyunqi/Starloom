import {BELT_GAP,BELT_SPEED,BUILDINGS,INDUSTRY_POWER,INDUSTRY_RATE,INDUSTRY_RECIPE_TIER,RECIPES} from './data';
import type {Inventory,RecipeId} from './types';

export type Tier=1|2|3;
export const tiers=[1,2,3] as const;
export const STEP=1/30;
export const SORTER_TIME=.48;
export const PAD_TIME=12;
export const PAYLOAD={rocket:1,panel:6} as const;
export const EJECTOR_TIME=1.5;
export const MINER_TIME=.9;
export const ROCKET_AU_PER_SECOND=.05;
export const chargingKW=BUILDINGS.exchange.power;
export const capacityMJ=300;
export const chargeEfficiency=.9;

// The sim issues individual transfers on whole steps. These are clear-line
// ceilings, before turns, back-pressure, starving and underpowered machines.
const steps=(seconds:number)=>Math.ceil(seconds/STEP-1e-9);
export function logisticsRates(tier:Tier) {
  const speed=BELT_SPEED*INDUSTRY_RATE[tier];
  const spacing=steps(BELT_GAP/speed);
  return {
    belt:60/(spacing*STEP),sorter:60/(steps(SORTER_TIME/INDUSTRY_RATE[tier])*STEP),
    cellSeconds:steps(1/speed)*STEP,spacing
  };
}
export const sorterPower=(tier:Tier)=>9*INDUSTRY_POWER[tier];
export function machinePower(type:keyof typeof BUILDINGS,tier:Tier){
  return BUILDINGS[type].power*(type==='exchange'?INDUSTRY_RATE[tier]:INDUSTRY_POWER[tier]);
}
export function recipeRate(id:RecipeId,tier:Tier){
  const r=RECIPES[id];
  const seconds=r.time/INDUSTRY_RATE[tier];
  const power=machinePower(r.building,tier)*(id==='discharge'?-1:1);
  const perMinute=60/seconds;
  const flows=(inv:Inventory)=>Object.fromEntries(Object.entries(inv).map(([k,n])=>[k,n*perMinute])) as Inventory;
  const arms=(inv:Inventory)=>Object.values(inv).reduce((sum,n)=>sum+Math.ceil(n*perMinute/logisticsRates(tier).sorter-1e-9),0);
  return {allowed:tier>=(INDUSTRY_RECIPE_TIER[id]??1),seconds,power,perMinute,
    energyMJ:power*seconds/1000,input:flows(r.in),output:flows(r.out),feeds:arms(r.in),exits:arms(r.out)};
}
