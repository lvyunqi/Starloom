import {bagKey,unpack} from './fabrication';
import { isKit, ORDER_LIMIT, planCraft, retireMatrixJobs, refundFor } from './craftPlan';
export { equipment, isKit, kitSeconds } from './craftPlan';
import type { GameState, Inventory, ItemId, Kit, StorageTile } from './types';

export const BAG=40, STACK=100, BOX=24;
export function used(inv:Record<string,number|undefined>) {
  return Object.values(inv).reduce<number>((n,v)=>n+Math.ceil((v||0)/STACK),0);
}
export function fits(inv:Record<string,number|undefined>,id:string,n:number,max:number) {
  return used(inv)+Math.ceil(((inv[id]||0)+n)/STACK)-Math.ceil((inv[id]||0)/STACK)<=max;
}
export const bag=(s:GameState)=>({...s.inv,...s.kits});
export type CargoId=ItemId|Kit;
export function take(s:GameState,id:CargoId,count:number) {
  const source=bag(s)[id]??0;
  if(!Number.isSafeInteger(count)||count<=0||source<count)return false;
  if(isKit(id))s.kits![id]=source-count;
  else s.inv[id]=source-count;
  return true;
}
export function stow(s:GameState,id:CargoId,count:number) {
  const all=bag(s),held=all[bagKey(id) as CargoId]??0;
  const capacity=(BAG-used(all)+Math.ceil(held/STACK))*STACK-held;
  const n=Math.max(0,Math.min(count,capacity));
  if(n){
    if(isKit(id))(s.kits??={})[id]=held+n;
    else unpack(s,id,n);
  }
  return n;
}
export function canReturn(s:GameState,...loads:Record<string,number|undefined>[]) {
  if(!s.kits) return true;
  const total:Record<string,number|undefined>=bag(s);
  for(const load of loads) for(const [id,n] of Object.entries(load)) total[bagKey(id)]=(total[bagKey(id)]??0)+(n??0);
  return used(total)<=BAG;
}
export const bins=(t:StorageTile)=>[t.slots,...t.upper??[]];
export const receiving=(t:StorageTile,id:ItemId)=>bins(t).find(b=>fits(b,id,1,BOX));
export function transfer(s:GameState,t:StorageTile,id:ItemId,deposit:boolean,layer?:number,amount=STACK,offset=0) {
  if(!Number.isInteger(amount)||amount<1||amount>STACK||!Number.isInteger(offset)||offset<0||offset%STACK) return 0;
  let count=0;
  for(const [i,bin] of bins(t).entries()) {
    if(layer!==undefined && layer!==i) continue;
    const a=deposit?s.inv:bin,b=deposit?bin:s.inv;
    while(count<amount && (a[id]??0)>offset && fits(deposit?b:bag(s),deposit?id:bagKey(id),1,deposit?BOX:BAG)) {
      a[id]!--; if(deposit)b[id]=(b[id]??0)+1;else unpack(s,id,1); count++;
    }
    if(count) break;
  }
  return count;
}
export function workshop(s:GameState) {
  retireMatrixJobs(s);
  s.kits??={};
  s.jobs??=[];
  if(s.hand) {
    const h=s.hand;
    for(let i=0;i<=h.queue;i++) s.jobs.push({id:h.recipe,left:i?h.total:h.remaining,duration:h.total});
    s.hand=null;
  }
}
export function enqueue(s:GameState,id:Kit|ItemId) {
  if((s.jobs?.filter(j=>!j.parts).length??0)>=ORDER_LIMIT) return '制造队列已满';
  const plan=planCraft(s,id);
  if(typeof plan==='string') return plan;
  for(const k of Object.keys(plan.cost) as ItemId[]) s.inv[k]!-=plan.cost[k]!;
  (s.jobs??=[]).push(...plan.steps);
  return '';
}

export function cancelJob(s:GameState,index:number) {
  const jobs=s.jobs;
  if(!jobs?.[index]) return false;
  let start=index,end=index;
  while(start>0 && jobs[start-1].parts) start--;
  while(jobs[end]?.parts) end++;
  if(!jobs[end]) return false;
  const refund=refundFor(jobs,start,end);
  if(!refund||!canReturn(s,refund)) return false;
  jobs.splice(start,end-start+1);
  for(const k of Object.keys(refund) as ItemId[]) s.inv[k]=(s.inv[k]??0)+refund[k]!;
  return true;
}

// Match by product, even if the active step finished between touch and click.
export function cancelLatest(s:GameState,id:string) {
  const jobs=s.jobs??[];
  for(let i=jobs.length-1;i>=0;i--) {
    if(!jobs[i].parts && jobs[i].id===id) return cancelJob(s,i);
  }
  return true;
}

export function work(s:GameState,dt:number) {
  const jobs=s.jobs;
  if(!jobs) return;
  while(jobs.length) {
    const j=jobs[0];
    const elapsed=Math.min(dt,j.left);
    j.left-=elapsed;
    dt-=elapsed;
    if(j.left>1e-9) return;
    j.left=0;
    if(j.parts) {
      if(--j.parts) {
        j.left=j.duration;
        continue;
      }
    } else {
      if(!fits(bag(s),j.id,1,BAG)) return;
      if(isKit(j.id)) {
        s.kits??={};
        s.kits[j.id]=(s.kits[j.id]??0)+1;
      } else s.inv[j.id]=(s.inv[j.id]??0)+1;
    }
    jobs.shift();
  }
}
