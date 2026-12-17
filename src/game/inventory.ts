import { BUILDINGS, HAND_RECIPES, TECHS } from './data';
import type { GameState, Inventory, ItemId, Kit, StorageTile } from './types';

export const BAG=40, STACK=100, BOX=24;
export const equipment={...BUILDINGS,sorter:{name:'分拣器',short:'分拣器',cost:{gear:1,iron_ingot:1}}};
export const isKit=(id:string):id is Kit=>Object.hasOwn(equipment,id);
export function used(inv:Record<string,number|undefined>) {
  return Object.values(inv).reduce<number>((n,v)=>n+Math.ceil((v||0)/STACK),0);
}
export function fits(inv:Record<string,number|undefined>,id:string,n:number,max:number) {
  return used(inv)+Math.ceil(((inv[id]||0)+n)/STACK)-Math.ceil((inv[id]||0)/STACK)<=max;
}
export const bag=(s:GameState)=>({...s.inv,...s.kits});
export const bins=(t:StorageTile)=>[t.slots,...t.upper??[]];
export const receiving=(t:StorageTile,id:ItemId)=>bins(t).find(b=>fits(b,id,1,BOX));
export function transfer(s:GameState,t:StorageTile,id:ItemId,deposit:boolean) {
  let count=0;
  for(const bin of bins(t)) {
    const a=deposit?s.inv:bin,b=deposit?bin:s.inv;
    while((a[id]??0)>0 && fits(deposit?b:bag(s),id,1,deposit?BOX:BAG)) {
      a[id]!--; b[id]=(b[id]??0)+1; count++;
    }
  }
  return count;
}
export function workshop(s:GameState) {
  s.kits??={};
  s.jobs??=[];
  if(s.hand) {
    const h=s.hand;
    for(let i=0;i<=h.queue;i++) s.jobs.push({id:h.recipe,left:i?h.total:h.remaining,duration:h.total});
    s.hand=null;
  }
}
function formula(id:Kit|ItemId) {
  if(isKit(id)) {
    const tech=TECHS.find(t=>id!=='sorter' && t.unlocks.buildings?.includes(id));
    return {in:equipment[id].cost as Inventory,time:id==='belt'||id==='sorter'?.45:1.5,need:tech?[tech.id]:[]};
  }
  return HAND_RECIPES.find(r=>r.id===id);
}
export function enqueue(s:GameState,id:Kit|ItemId) {
  const f=formula(id);
  if(!f||f.need?.some(t=>!s.done.includes(t))) return '科技尚未解锁';
  if((s.jobs?.length??0)>=64) return '制造队列已满';
  const keys=Object.keys(f.in) as ItemId[];
  if(keys.some(k=>(s.inv[k]??0)<f.in[k]!)) return '材料不足';
  for(const k of keys) s.inv[k]=s.inv[k]!-f.in[k]!;
  (s.jobs??=[]).push({id,left:f.time,duration:f.time});
  return '';
}
export function cancelJob(s:GameState,index:number) {
  const job=s.jobs?.splice(index,1)[0];
  if(!job) return;
  const f=formula(job.id)!;
  for(const k of Object.keys(f.in) as ItemId[]) s.inv[k]=(s.inv[k]??0)+f.in[k]!;
}
export function work(s:GameState,dt:number) {
  const j=s.jobs?.[0];
  if(!j) return;
  j.left=Math.max(0,j.left-dt);
  if(j.left || !fits(bag(s),j.id,1,BAG)) return;
  if(isKit(j.id)) s.kits![j.id]=(s.kits![j.id]??0)+1;
  else s.inv[j.id]=(s.inv[j.id]??0)+1;
  s.jobs!.shift();
}
