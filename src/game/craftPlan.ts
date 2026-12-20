import { BUILDINGS, HAND_RECIPES, INDUSTRY_RECIPE_TIER, ITEMS, TECHS } from './data';
import type { CraftJob, GameState, Inventory, ItemId, Kit } from './types';

export const equipment={...BUILDINGS,sorter:{name:'分拣器',short:'分拣器',cost:{gear:1,iron_ingot:1}}};
export const isKit=(id:string):id is Kit=>Object.hasOwn(equipment,id);
export const kitSeconds=(id:Kit)=>(id==='belt'||id==='sorter') ? .45 : id==='pylon'?3:id==='spaceRelay'?8:1.5;
export const ORDER_LIMIT=64;
const STEP_LIMIT=512;

function formula(id:Kit|ItemId) {
  if(isKit(id)) {
    const tech=TECHS.find(t=>id!=='sorter' && t.unlocks.buildings?.includes(id));
    return {in:equipment[id].cost as Inventory,time:kitSeconds(id),need:tech?[tech.id]:[]};
  }
  return HAND_RECIPES.find(r=>r.id===id);
}

interface CraftPlan {
  steps: CraftJob[];
  cost: Inventory;
  seconds: number;
  parts: number;
}

/** Resolve against a private reservation ledger. Only enqueue commits a complete plan. */
export function planCraft(s:Pick<GameState,'inv'|'done'>,target:Kit|ItemId): CraftPlan|string {
  const cost:Inventory={}, steps:CraftJob[]=[];
  const path=new Set<Kit|ItemId>();
  let seconds=0, parts=0;
  function expand(id:Kit|ItemId,count:number):string {
    const name=isKit(id)?equipment[id].name:ITEMS[id]?.name;
    if(Object.hasOwn(INDUSTRY_RECIPE_TIER,id)) return name+'需要工业设备';
    if(!isKit(id)&&ITEMS[id]?.kind==='matrix')return name+'需在矩阵研究站合成';
    const recipe=formula(id);
    if(!recipe) return '材料不足 · '+name+' 缺 '+count;
    const locked=recipe.need?.find(t=>!s.done.includes(t));
    if(locked) return name+'需解锁「'+TECHS.find(t=>t.id===locked)?.name+'」';
    if(path.has(id)||!Number.isSafeInteger(count)||count<=0||parts+count>STEP_LIMIT) return '制造配方异常';
    path.add(id);
    const auto=id!==target;
    if(auto) parts+=count;
    for(const key of Object.keys(recipe.in) as ItemId[]) {
      const need=recipe.in[key]!*count;
      const reserved=cost[key]??0;
      const stock=Math.min(need,Math.floor(s.inv[key]??0)-reserved);
      if(stock>0) cost[key]=reserved+stock;
      if(stock<need) {
        const error=expand(key,need-stock);
        if(error) return error;
      }
    }
    path.delete(id);
    seconds+=recipe.time*count;
    const job={id,left:recipe.time,duration:recipe.time};
    steps.push(auto?{...job,parts:count}:job);
    return '';
  }
  const error=expand(target,1);
  return error||{steps,cost,seconds,parts};
}

/** Walk backwards from the product. Pending steps replace their outputs with
 * inputs. Completed parts remain refundable as parts, never as raw ore too. */
export function refundFor(jobs:CraftJob[],start:number,end:number):Inventory|null {
  const refund:Inventory={};
  for(let i=end;i>=start;i--) {
    const {id,parts}=jobs[i];
    const recipe=id==='blue_matrix'?legacyMatrix:formula(id);
    if(!recipe) return null;
    if(parts!==undefined) {
      if(isKit(id)||(refund[id]??0)<parts) return null;
      refund[id]!-=parts;
      if(!refund[id]) delete refund[id];
    }
    for(const key of Object.keys(recipe.in) as ItemId[]) {
      refund[key]=(refund[key]??0)+recipe.in[key]!*(parts??1);
    }
  }
  return refund;
}

export function validJobs(raw:unknown):boolean {
  if(!Array.isArray(raw)) return false;
  let start=0, units=0;
  for(let i=0;i<raw.length;i++) {
    const j=raw[i];
    if(!j||typeof j.id!=='string'||!Number.isFinite(j.left)||!Number.isFinite(j.duration)||
       j.duration<=0||j.left<0||j.left>j.duration) return false;
    if(j.parts!==undefined) {
      if(!Number.isSafeInteger(j.parts)||j.parts<1) return false;
      units+=j.parts;
      if(units>=STEP_LIMIT) return false;
    } else {
      if(!refundFor(raw,start,i)) return false;
      start=i+1;
      units=0;
    }
  }
  return start===raw.length;
}

const legacyMatrix:{in:Inventory}={in:{coil:1,circuit:1}};
// Unwind a pre-1.53 matrix order, including unfinished prerequisite steps.
export function retireMatrixJobs(s:GameState){
  const jobs=s.jobs??[];
  for(let end=jobs.length-1;end>=0;end--){
    if(jobs[end].id!=='blue_matrix')continue;
    let start=end;
    while(start>0&&jobs[start-1].parts)start--;
    const refund=refundFor(jobs,start,end)!;
    for(const k of Object.keys(refund) as ItemId[])s.inv[k]=(s.inv[k]??0)+refund[k]!;
    jobs.splice(start,end-start+1);
    end=start;
  }
  if(s.hand?.recipe==='blue_matrix'){
    const n=s.hand.queue+1;
    if(Number.isSafeInteger(n)&&n>0)for(const k of ['coil','circuit'] as const)s.inv[k]=(s.inv[k]??0)+n;
    s.hand=null;
  }
}
