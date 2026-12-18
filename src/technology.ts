import {BUILDINGS,ITEMS,RECIPES,TECHS,TECH_REQUIRES,FLIGHT_TIERS} from './game/data';
import {canResearch,techById} from './game/sim';
import type {GameState,TechId,Tech,ItemId} from './game/types';
import {buildingIcon,itemIcon} from './iconKit';

const lanes:Record<TechId,number>={
  assembly:1,matrix_lab:1,energy_matrix:1,structure_matrix:1,info_matrix:1,dyson_theory:1,sail_boost:1,
  silicon:0,chemistry:0,precision:0,fusion:0,curvature:0,orbital:0,
  jetpack:2,ion_drive:2,solar_wing:2,industrial_2:2,industrial_3:2
};
export const positions=new Map<TechId,{x:number;y:number}>();
for(const t of TECHS){
  const x=22+Math.max(0,...TECH_REQUIRES[t.id].map(id=>positions.get(id)!.x+144));
  positions.set(t.id,{x,y:22+lanes[t.id]*92});
}
const width=Math.max(...Array.from(positions.values(),p=>p.x))+160;
function emblem(t:Tech) {
  const building=t.unlocks.buildings?.[0];
  if(building)return buildingIcon(building);
  const product=t.unlocks.recipes?.[0];
  const pick:Partial<Record<TechId,ItemId>>={jetpack:'coil',ion_drive:'thruster',solar_wing:'solar_sail',industrial_2:'gear',industrial_3:'diamond',sail_boost:'solar_sail',curvature:'lens',fusion:'rod',orbital:'rocket',chemistry:'fuel',precision:'processor'};
  return itemIcon(pick[t.id]??(product?Object.keys(RECIPES[product].out)[0] as ItemId:'circuit'));
}
export function researchView(){
  const edges:string[]=[],nodes:string[]=[];
  for(const t of TECHS){
    const {x,y}=positions.get(t.id)!;
    for(const parent of TECH_REQUIRES[t.id]){
      const from=positions.get(parent)!;
      const a=from.x+130,b=from.y+29;
      const d=x-a<45?'M'+a+' '+b+' C'+(a+23)+' '+b+' '+(x-23)+' '+(y+29)+' '+x+' '+(y+29):
        'M'+a+' '+b+' h14 V'+(from.y+(y>from.y?74:-16))+' H'+(x-18)+' V'+(y+29)+' H'+x;
      edges.push('<path data-from="'+parent+'" data-to="'+t.id+'" d="'+d+'"/>');
    }
    nodes.push('<button class="tech-node" data-tech="'+t.id+'" data-action="tech-select" data-id="'+t.id+'" style="left:'+x+'px;top:'+y+'px">'+emblem(t)+'<strong>'+t.name+'</strong><small></small></button>');
  }
  return '<section class="sheet lab-tree"><div class="sheet-head"><h2>科技研究</h2><output></output><button class="x" data-action="close-panel" aria-label="关闭">×</button></div>'+
    '<div class="lab-view"><div class="lab-scroll"><div class="lab-map" style="width:'+width+'px"><svg width="'+width+'" height="284" aria-hidden="true">'+edges.join('')+'</svg>'+nodes.join('')+'</div></div>'+
    '<aside><div class="lab-details"></div><button class="btn primary" data-action="research"></button></aside></div></section>';
}
const grants:Partial<Record<TechId,string>>={
  industrial_2:'设备升至 II 级 · 产能 ×1.5',industrial_3:'设备升至 III 级 · 产能 ×2.25',
  fusion:'本星系采运 · 熔岩星矿物、气态行星氢与重氢',
  curvature:'曲率飞行 · 跨星系勘探与采运 · 往返消耗 2 枚曲率芯',
  orbital:'部署集光板与外层骨架',sail_boost:'电磁弹射速度 ×2'
};
export function patchResearch(root:HTMLElement,s:GameState,selected:string|null,reveal=false){
  const current=techById(selected??s.active?.id??'')??TECHS.find(t=>canResearch(s,t.id).ok)??TECHS[0];
  const active=s.active;
  root.querySelector('output')!.textContent=active?techById(active.id)?.name+' · '+Math.ceil(active.remaining)+' 秒':s.done.length+' / '+TECHS.length+' 已完成';
  for(const node of root.querySelectorAll<HTMLElement>('.tech-node')){
    const id=node.dataset.tech as TechId;
    const state=s.done.includes(id)?'done':active?.id===id?'busy':canResearch(s,id).ok?'ready':'locked';
    node.dataset.state=state;
    node.setAttribute('aria-pressed',String(current.id===id));
    node.querySelector('small')!.textContent=({done:'已完成',busy:'研究中',ready:'可研究',locked:TECH_REQUIRES[id].some(p=>!s.done.includes(p))?'待解锁':'待研究'})[state];
    if(reveal&&current.id===id)node.scrollIntoView({block:'nearest',inline:'center'});
  }
  for(const path of root.querySelectorAll<SVGPathElement>('[data-from]')){
    path.classList.toggle('lit',path.dataset.to===current.id||path.dataset.from===current.id);
    path.classList.toggle('done',s.done.includes(path.dataset.from as TechId));
  }
  const t=current,id=t.id;
  const tier=FLIGHT_TIERS.find(v=>v.tech===id);
  const grantsText=tier?tier.speed+' m/s · '+tier.capacity+' MJ · 峰值 '+tier.peak+' MJ/s':grants[id];
  const prereqs=TECH_REQUIRES[id].map(k=>'<button data-action="tech-select" data-id="'+k+'">'+(s.done.includes(k)?'✓ ':'')+techById(k)!.name+'</button>').join('');
  const cost=Object.entries(t.cost).map(([k,n])=>{
    const item=k as ItemId,have=s.inv[item]??0,paid=s.done.includes(id)||active?.id===id;
    return '<span class="'+(!paid&&have<n?'lack':'')+'">'+itemIcon(item)+ITEMS[item].name+' '+(paid?'':have+'/')+n+'</span>';
  }).join('');
  const unlocks=[...(t.unlocks.buildings??[]).map(b=>buildingIcon(b)+BUILDINGS[b].name),
    ...(t.unlocks.recipes??[]).map(r=>itemIcon(Object.keys(RECIPES[r].out)[0] as ItemId)+RECIPES[r].name)].map(x=>'<span>'+x+'</span>').join('');
  const detail=root.querySelector<HTMLElement>('.lab-details')!;
  const html='<small>'+t.tag+'　/　'+t.time+' 秒</small><h3>'+t.name+'</h3><p>'+t.desc+'</p>'+
    (grantsText?'<b>'+grantsText+'</b>':'')+(prereqs?'<h4>前置科技</h4>'+prereqs:'')+
    '<h4>研究材料</h4><div>'+cost+'</div>'+(unlocks?'<h4>设备与配方</h4><div>'+unlocks+'</div>':'');
  if(detail.dataset.key!==html){detail.dataset.key=html;detail.innerHTML=html;if(reveal)detail.scrollTop=0;}
  const action=root.querySelector<HTMLButtonElement>('[data-action=research]')!;
  const check=canResearch(s,id);
  action.dataset.id=id;action.disabled=!check.ok;
  action.textContent=active?.id===id?'研究中　'+Math.floor(100*(1-active.remaining/active.total))+'%':check.reason||'开始研究';
}
