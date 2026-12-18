import {BUILDINGS,ITEMS,RECIPES,TECHS,TECH_REQUIRES,FLIGHT_TIERS,INDUSTRY_RECIPE_TIER} from './game/data';
import {canResearch,techById} from './game/sim';
import type {GameState,TechId,Tech,ItemId} from './game/types';
import {buildingIcon,itemIcon} from './iconKit';

const branches: {name:string;rows:TechId[][]}[]=[
  {name:'基础科研',rows:[['assembly','matrix_lab','energy_matrix','structure_matrix','info_matrix'],['silicon','dyson_theory','sail_boost']]},
  {name:'机甲',rows:[['exoskeleton','mobility_2','mobility_3'],['jetpack','ion_drive','solar_wing']]},
  {name:'建造物流',rows:[['industrial_2','industrial_3'],['logistics_2','logistics_3']]},
  {name:'材料电子',rows:[['chemistry','carbon_materials','precision','electronics','processor_design'],['battery_engineering','photonics','propulsion']]},
  {name:'聚变航行',rows:[['fusion','fusion_reactor','magnetic_confinement','fusion_propulsion'],['curvature','gravity_optics','phase_navigation','warp_engineering','spacetime_matrix']]},
  {name:'恒星工程',rows:[['orbital','orbital_frame','orbital_nodes','launch_vehicle'],['solar_collection']]}
];
export const positions=new Map<TechId,{x:number;y:number;group:number}>();
branches.forEach(({rows},group)=>{
  rows.forEach((row,lane)=>row.forEach(id=>positions.set(id,{x:0,y:lane*92+26,group})));
  for(const t of TECHS){
    const point=positions.get(t.id);
    if(point?.group!==group)continue;
    const parents=TECH_REQUIRES[t.id].map(id=>positions.get(id)!).filter(p=>p?.group===group);
    const peers=Array.from(positions.values()).filter(p=>p.group===group&&p.y===point.y&&p.x);
    point.x=Math.max(24,...[...parents,...peers].map(p=>p.x+164));
  }
});
function emblem(t:Tech) {
  const building=t.unlocks.buildings?.[0];
  if(building)return buildingIcon(building);
  const product=t.unlocks.recipes?.[0];
  const pick:Partial<Record<TechId,ItemId>>={jetpack:'coil',ion_drive:'thruster',solar_wing:'solar_sail',industrial_2:'gear',industrial_3:'diamond',sail_boost:'solar_sail',curvature:'lens',fusion:'rod',orbital:'rocket',chemistry:'fuel',precision:'processor'};
  return itemIcon(pick[t.id]??(product?Object.keys(RECIPES[product].out)[0] as ItemId:'circuit'));
}
export function researchView(){
  const tabs=branches.map(({name,rows},i)=>'<button data-action="tech-select" data-group="'+i+'" data-id="'+rows[0][0]+'">'+name+'</button>');
  const maps=branches.map(({rows},group)=>{
  const width=Math.max(...rows.flat().map(id=>positions.get(id)!.x))+154;
  const edges:string[]=[],nodes:string[]=[];
  for(const id of rows.flat()){
    const t=techById(id)!;
    const {x,y}=positions.get(id)!;
    for(const parent of TECH_REQUIRES[t.id]){
      const start=positions.get(parent)!;
      if(start.group!==group)continue;
      const from=start;
      const a=from.x+130,b=from.y+29;
      const d=x-a<45?'M'+a+' '+b+' C'+(a+23)+' '+b+' '+(x-23)+' '+(y+29)+' '+x+' '+(y+29):
        'M'+a+' '+b+' h14 V'+(from.y+(y>from.y?74:-16))+' H'+(x-18)+' V'+(y+29)+' H'+x;
      edges.push('<path data-from="'+parent+'" data-to="'+t.id+'" d="'+d+'"/>');
    }
    nodes.push('<button class="tech-node" data-tech="'+t.id+'" data-action="tech-select" data-id="'+t.id+'" style="left:'+x+'px;top:'+y+'px">'+emblem(t)+'<strong>'+t.name+'</strong><small></small></button>');
  }
  return '<div class="lab-map" data-map="'+group+'" style="width:'+width+'px" hidden><svg width="'+width+'" height="204" aria-hidden="true">'+edges.join('')+'</svg>'+nodes.join('')+'</div>';
  });
  return '<section class="sheet lab-tree"><div class="sheet-head"><h2>科技研究</h2><output></output><button class="x" data-action="close-panel" aria-label="关闭">×</button></div>'+
    '<nav class="lab-tabs">'+tabs.join('')+'</nav><div class="lab-view"><div class="lab-scroll">'+maps.join('')+'</div>'+
    '<aside><div class="lab-details"></div><button class="btn primary" data-action="research"></button></aside></div></section>';
}
const grants:Partial<Record<TechId,string>>={
  industrial_2:'设备升至 II 级 · 产能 ×1.5',industrial_3:'设备升至 III 级 · 产能 ×2.25',
  fusion_propulsion:'本星系采运 · 熔岩星矿物、气态行星氢与重氢',
  warp_engineering:'曲率飞行 · 跨星系勘探与采运 · 往返消耗 2 枚曲率芯',
  orbital:'部署集光板与外层骨架',sail_boost:'电磁弹射速度 ×2',
  exoskeleton:'步行速度 21 m/s',mobility_2:'步行速度 24 m/s',mobility_3:'步行速度 28 m/s',
  logistics_2:'传送带与分拣器升至 II 级',logistics_3:'传送带与分拣器升至 III 级'
};
export function patchResearch(root:HTMLElement,s:GameState,selected:string|null,reveal=false){
  const current=techById(selected??s.active?.id??'')??TECHS.find(t=>canResearch(s,t.id).ok)??TECHS[0];
  const active=s.active;
  const group=positions.get(current.id)!.group;
  for(const map of root.querySelectorAll<HTMLElement>('[data-map]'))map.hidden=Number(map.dataset.map)!==group;
  for(const tab of root.querySelectorAll<HTMLElement>('.lab-tabs button')){
    const i=Number(tab.dataset.group);
    tab.setAttribute('aria-pressed',String(i===group));
    const ids=branches[i].rows.flat();
    tab.dataset.id=ids.find(id=>canResearch(s,id).ok)??ids.find(id=>!s.done.includes(id))??ids[0];
    if(reveal&&i===group)tab.scrollIntoView({block:'nearest',inline:'nearest'});
  }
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
    ...(t.unlocks.recipes??[]).map(r=>itemIcon(Object.keys(RECIPES[r].out)[0] as ItemId)+RECIPES[r].name+' · '+BUILDINGS[RECIPES[r].building].short+[""," I"," II"," III"][INDUSTRY_RECIPE_TIER[r]??1])].map(x=>'<span>'+x+'</span>').join('');
  const successors=TECHS.filter(t=>TECH_REQUIRES[t.id].includes(id)).map(t=>'<button data-action="tech-select" data-id="'+t.id+'">'+t.name+'</button>').join('');
  const detail=root.querySelector<HTMLElement>('.lab-details')!;
  const html='<small>'+t.tag+'　/　'+t.time+' 秒</small><h3>'+t.name+'</h3><p>'+t.desc+'</p>'+
    (grantsText?'<b>'+grantsText+'</b>':'')+(prereqs?'<h4>前置科技</h4>'+prereqs:'')+
    '<h4>研究材料</h4><div>'+cost+'</div>'+(unlocks?'<h4>设备与配方</h4><div>'+unlocks+'</div>':'')+(successors?'<h4>后续研究</h4>'+successors:'');
  if(detail.dataset.key!==html){detail.dataset.key=html;detail.innerHTML=html;if(reveal)detail.scrollTop=0;}
  const action=root.querySelector<HTMLButtonElement>('[data-action=research]')!;
  const check=canResearch(s,id);
  action.dataset.id=id;action.disabled=!check.ok;
  action.textContent=active?.id===id?'研究中　'+Math.floor(100*(1-active.remaining/active.total))+'%':check.reason||'开始研究';
}
