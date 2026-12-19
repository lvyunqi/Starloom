import { equipment, isKit, planCraft } from './game/craftPlan';
import { ITEMS } from './game/data';
import type { CraftJob, GameState } from './game/types';

type Product=CraftJob['id'];
const label=(id:Product)=>isKit(id)?equipment[id].short:ITEMS[id].name;
const seconds=(n:number)=>Number(n.toFixed(2))+'s';

export function patchRecipeTimes(panel:HTMLElement,s:GameState) {
  const list=panel.querySelector<HTMLElement>('.bag-recipes')!;
  const stock=JSON.stringify([s.inv,s.done]);
  if(list.dataset.stock===stock) return;
  list.dataset.stock=stock;
  for(const button of list.querySelectorAll<HTMLButtonElement>('.recipe:enabled')) {
    const plan=planCraft(s,button.dataset.id as Product);
    const hint=button.querySelector('em')!;
    const chained=typeof plan!=='string' && plan.parts>0;
    hint.textContent=chained?'补造 '+plan.parts+' · '+seconds(plan.seconds):hint.dataset.base!;
    hint.classList.toggle('chain-time',chained);
  }
}

export function patchQueue(panel:HTMLElement,jobs:CraftJob[],glyph:(id:string)=>string) {
  const row=panel.querySelector<HTMLElement>('.jobs')!;
  const active=jobs[0];
  const key=jobs.map(j=>j.id+(j.parts?':'+j.parts:'')).join(',');
  if(row.dataset.queue!==key) {
    row.dataset.queue=key;
    const stacks=new Map<Product,{count:number,orders:number}>();
    for(const job of jobs) {
      const stack=stacks.get(job.id)??{count:0,orders:0};
      stack.count+=job.parts??1;
      if(!job.parts) stack.orders++;
      stacks.set(job.id,stack);
    }
    const cells=Array.from(stacks,([id,{count,orders}])=>{
      const title=label(id)+' ×'+count+(orders?' · 取消最近追加的 1 件':' · 自动补造');
      const body=glyph(id)+'<b>+'+count+'</b>';
      return orders
        ? '<button class="slot" data-action="handcraft-cancel" data-id="'+id+'" aria-label="'+title+'" title="'+title+'">'+body+'</button>'
        : '<span class="slot auto-part" data-id="'+id+'" title="'+title+'">'+body+'</span>';
    });
    row.innerHTML=cells.join('')+'<span class="slot"></span>'.repeat(Math.max(0,12-cells.length));
  }
  const status=panel.querySelector<HTMLElement>('.remaining')!;
  if(!active) {
    status.textContent='空闲';
    return;
  }
  const target=jobs.find(j=>!j.parts)!;
  const total=jobs.reduce((n,j)=>n+j.left+((j.parts??1)-1)*j.duration,0);
  const clock=total<60?total.toFixed(1)+'s':Math.floor(total/60)+'分'+Math.floor(total%60)+'秒';
  const task=active.parts?'补造 '+label(active.id)+' → ':'';
  status.textContent=active.left?task+label(target.id)+' · '+clock:'背包已满';
  row.style.setProperty('--progress',String(1-active.left/active.duration));
}
