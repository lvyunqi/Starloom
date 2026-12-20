import {BUILDINGS,ITEMS,RECIPES,TECHS,TECH_REQUIRES,FLIGHT_TIERS,INDUSTRY_RECIPE_TIER} from './game/data';
import {canResearch,techById} from './game/sim';
import type {GameState,TechId,Tech,ItemId} from './game/types';
import {buildingIcon,itemIcon} from './iconKit';

// All routes share a coordinate system. Keep the industrial chain in the
// middle and reserve the outer lanes for parallel research.
const branches: {name:string;color:string;ids:TechId[]}[]=[
  {name:'能源与储运',color:'#d7de93',ids:['combustion','fluid_storage','fission','stellar_power']},
  {name:'基础科研',color:'#7fc4da',ids:['assembly','matrix_lab','energy_matrix','structure_matrix','silicon','info_matrix','dyson_theory','sail_boost']},
  {name:'机甲',color:'#89d7b4',ids:['exoskeleton','mobility_2','mobility_3','jetpack','ion_drive','solar_wing']},
  {name:'建造物流',color:'#d7a77c',ids:['lab_stack','lab_array','forge_2','forge_3','automation_2','automation_3','industrial_2','industrial_3','logistics_2','logistics_3']},
  {name:'材料电子',color:'#9caff2',ids:['petroleum','sulfur_process','separation','chemistry','carbon_materials','precision','electronics','processor_design','battery_engineering','photonics','propulsion']},
  {name:'聚变航行',color:'#c6a0ef',ids:['fusion','fusion_reactor','magnetic_confinement','fusion_propulsion','curvature','gravity_optics','phase_navigation','warp_engineering','spacetime_matrix']},
  {name:'恒星工程',color:'#eebf72',ids:['rare_materials','orbital','orbital_frame','orbital_nodes','launch_vehicle','solar_collection']}
];
// Allocate vertical space to independent branches. Each list follows the
// production path, while horizontal depth comes from actual dependencies.
const lanes:TechId[][]=[
  ['combustion','fluid_storage','fission','stellar_power'],
  ['separation','jetpack','ion_drive','solar_wing','fusion_reactor','magnetic_confinement'],
  ['exoskeleton','mobility_2','mobility_3','battery_engineering','propulsion','fusion','fusion_propulsion','gravity_optics','phase_navigation','warp_engineering'],
  ['assembly','matrix_lab','petroleum','energy_matrix','chemistry','structure_matrix','industrial_2','sulfur_process','carbon_materials','precision','electronics','processor_design','curvature','spacetime_matrix','rare_materials','solar_collection'],
  ['silicon','info_matrix','dyson_theory','sail_boost','photonics','industrial_3','orbital','orbital_frame','orbital_nodes','launch_vehicle'],
  ['lab_stack','lab_array','forge_2','forge_3'],
  ['automation_2','automation_3'],
  ['logistics_2','logistics_3']
];
const pitch=168,laneHeight=128,height=laneHeight*(lanes.length-1)+144;
export const positions=new Map<TechId,{x:number;y:number;group:number}>();
const columns=lanes.map(()=>new Set<number>());
for(const {id} of TECHS){
  const group=branches.findIndex(b=>b.ids.includes(id));
  const lane=lanes.findIndex(row=>row.includes(id));
  let x=Math.max(32,...TECH_REQUIRES[id].map(parent=>positions.get(parent)!.x+pitch));
  while(columns[lane].has(x))x+=pitch;
  positions.set(id,{x,y:43+lane*laneHeight,group});
  columns[lane].add(x);
}
const width=Math.max(...Array.from(positions.values(),p=>p.x))+154;
function connection(parent:TechId,id:TechId,track:number){
  const from=positions.get(parent)!,to=positions.get(id)!;
  const x=from.x+130,y=from.y+29,end=to.x-1,top=to.y+29;
  // Use the gaps between lanes for long connections so a line never
  // passes through an intermediate node.
  if(to.x-from.x===pitch)return 'M'+x+' '+y+' C'+(x+25)+' '+y+' '+(end-25)+' '+top+' '+end+' '+top;
  const offset=(track%5-2)*6;
  const sign=top<y||top===y&&y>height/2?-1:1;
  const aisle=y+sign*laneHeight/2+offset;
  const exit=x+19+offset*.45,enter=end-18+offset*.45,turn=Math.sign(top-aisle);
  const r=7;
  return `M${x} ${y} H${exit-r} Q${exit} ${y} ${exit} ${y+sign*r}
    V${aisle-sign*r} Q${exit} ${aisle} ${exit+r} ${aisle}
    H${enter-r} Q${enter} ${aisle} ${enter} ${aisle+turn*r}
    V${top-turn*r} Q${enter} ${top} ${enter+r} ${top} H${end}`;
}
function emblem(t:Tech) {
  const building=t.unlocks.buildings?.[0];
  if(building)return buildingIcon(building);
  const product=t.unlocks.recipes?.[0];
  const pick:Partial<Record<TechId,ItemId>>={jetpack:'coil',ion_drive:'thruster',solar_wing:'solar_sail',industrial_2:'gear',industrial_3:'diamond',sail_boost:'solar_sail',curvature:'lens',fusion:'rod',orbital:'rocket',chemistry:'fuel',precision:'processor'};
  return itemIcon(pick[t.id]??(product?Object.keys(RECIPES[product].out)[0] as ItemId:'circuit'));
}
export function researchView(){
  const edges:string[]=[],nodes:string[]=[],overview:string[]=[];
  for(const t of TECHS){
    const {x,y,group}=positions.get(t.id)!;
    const branch=branches[group];
    for(const parent of TECH_REQUIRES[t.id]){
      edges.push(`<path data-from="${parent}" data-to="${t.id}" d="${connection(parent,t.id,edges.length)}"/>`);
    }
    nodes.push(`<button class="tech-node" data-tech="${t.id}" data-action="tech-select" data-id="${t.id}" style="left:${x}px;top:${y}px;--route:${branch.color}">${emblem(t)}<strong>${t.name}</strong><small>${branch.name}</small></button>`);
    overview.push(`<rect x="${x}" y="${y}" width="128" height="56" fill="${branch.color}"/>`);
  }
  return `<section class="sheet lab-tree">
    <div class="sheet-head"><h2>科技研究</h2><output></output><button class="x" data-action="close-panel" aria-label="关闭">×</button></div>
    <div class="lab-view"><div class="lab-canvas">
      <div class="lab-scroll"><div class="lab-bounds"><div class="lab-map" style="width:${width}px;height:${height}px">
        <svg width="${width}" height="${height}" aria-hidden="true">${edges.join('')}</svg>${nodes.join('')}
      </div></div></div>
      <div class="lab-tools">
        <button aria-label="缩小科技树">−</button><button aria-label="定位选中科技">定位</button><button aria-label="放大科技树">+</button>
        <div class="lab-mini" title="拖动查看整棵科技树"><svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${overview.join('')}</svg><i></i></div>
      </div>
    </div><aside><div class="lab-details"></div><button class="btn primary" data-action="research"></button></aside></div></section>`;
}

// Keep node hit boxes, the overview and the pointer anchor in the same space.
export function bindResearch(root:HTMLElement){
  const rail=root.querySelector<HTMLElement>('.lab-scroll')!;
  const bounds=rail.firstElementChild as HTMLElement,map=bounds.firstElementChild as HTMLElement;
  const mini=root.querySelector<HTMLElement>('.lab-mini')!,frame=mini.querySelector('i')!;
  let scale=1;
  const update=()=>{
    frame.style.width=100*rail.clientWidth/rail.scrollWidth+'%';
    frame.style.left=100*rail.scrollLeft/rail.scrollWidth+'%';
    frame.style.height=100*rail.clientHeight/rail.scrollHeight+'%';
    frame.style.top=100*rail.scrollTop/rail.scrollHeight+'%';
  };
  const zoom=(factor:number,x=rail.clientWidth/2,y=rail.clientHeight/2)=>{
    const next=Math.min(1.55,Math.max(.6,scale*factor));
    const sx=(rail.scrollLeft+x)/scale,sy=(rail.scrollTop+y-bounds.offsetTop)/scale;
    scale=next;
    bounds.style.width=width*scale+'px';
    bounds.style.height=height*scale+'px';
    map.style.transform='scale('+scale+')';
    rail.scrollTo(sx*scale-x,sy*scale-y+bounds.offsetTop);
    update();
  };
  const [minus,locate,plus]=root.querySelectorAll<HTMLButtonElement>('.lab-tools button');
  minus.onclick=()=>zoom(1/1.2);
  plus.onclick=()=>zoom(1.2);
  locate.onclick=()=>root.querySelector('.tech-node[aria-pressed=true]')?.scrollIntoView({block:'center',inline:'center'});
  rail.onscroll=update;
  rail.onwheel=e=>{
    e.preventDefault();
    if(e.deltaX||e.shiftKey)rail.scrollLeft+=e.deltaX||e.deltaY;
    else {
      const box=rail.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY*.0015),e.clientX-box.left,e.clientY-box.top);
    }
  };
  const seek=(e:PointerEvent)=>{
    const box=mini.getBoundingClientRect();
    rail.scrollTo((e.clientX-box.left)/box.width*rail.scrollWidth-rail.clientWidth/2,
      (e.clientY-box.top)/box.height*rail.scrollHeight-rail.clientHeight/2);
  };
  mini.onpointerdown=e=>{mini.setPointerCapture(e.pointerId);seek(e);};
  mini.onpointermove=e=>{if(mini.hasPointerCapture(e.pointerId))seek(e);};
  const touches=new Map<number,PointerEvent>();
  let dragged=false;
  rail.onpointerdown=e=>{
    if(e.button!==0||touches.size>=2)return;
    dragged=touches.size>0;
    touches.set(e.pointerId,e);
    (e.target as Element).setPointerCapture(e.pointerId);
  };
  rail.onpointermove=e=>{
    const prev=touches.get(e.pointerId);
    if(!prev)return;
    const dx=e.clientX-prev.clientX,dy=e.clientY-prev.clientY;
    if(!dragged&&Math.hypot(dx,dy)<5)return;
    dragged=true;
    const other=[...touches.values()].find(p=>p.pointerId!==e.pointerId);
    if(other){
      const dist=(p:PointerEvent)=>Math.max(12,Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY));
      const box=rail.getBoundingClientRect();
      zoom(dist(e)/dist(prev),(e.clientX+other.clientX)/2-box.left,(e.clientY+other.clientY)/2-box.top);
    }else rail.scrollBy(-dx,-dy);
    touches.set(e.pointerId,e);
  };
  rail.onlostpointercapture=rail.onpointercancel=rail.onpointerup=e=>{touches.delete(e.pointerId);};
  rail.addEventListener('click',e=>{if(dragged&&e.detail)e.stopPropagation();},true);
  const visibleRows=rail.clientHeight>=550?5:3;
  const span=(visibleRows-1)*laneHeight+58;
  zoom(Math.max(.84,Math.min(1,(rail.clientHeight-12)/span)));
  rail.scrollTop=(rail.scrollHeight-rail.clientHeight)/2;
  const observer=new ResizeObserver(()=>{
    if(!rail.isConnected)observer.disconnect();
    else update();
  });
  observer.observe(rail);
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
  root.querySelector('output')!.textContent=active?techById(active.id)?.name+' · '+Math.ceil(active.remaining)+' 秒':s.done.length+' / '+TECHS.length+' 已完成';
  for(const node of root.querySelectorAll<HTMLElement>('.tech-node')){
    const id=node.dataset.tech as TechId;
    const state=s.done.includes(id)?'done':active?.id===id?'busy':canResearch(s,id).ok?'ready':'locked';
    node.dataset.state=state;
    node.classList.toggle('related',TECH_REQUIRES[current.id].includes(id)||TECH_REQUIRES[id].includes(current.id));
    node.setAttribute('aria-pressed',String(current.id===id));
    node.querySelector('small')!.textContent=branches[positions.get(id)!.group].name+' · '+({done:'已完成',busy:'研究中',ready:'可研究',locked:TECH_REQUIRES[id].some(p=>!s.done.includes(p))?'待解锁':'待研究'})[state];
    if(reveal&&current.id===id){
      const viewport=root.querySelector('.lab-scroll')!.getBoundingClientRect();
      const box=node.getBoundingClientRect();
      if(box.left<viewport.left+6||box.right>viewport.right-6||box.top<viewport.top+6||box.bottom>viewport.bottom-6)
        node.scrollIntoView({block:'center',inline:'center'});
    }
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
  const html='<small>'+branches[positions.get(id)!.group].name+'　/　'+t.time+' 秒</small><h3>'+t.name+'</h3><p>'+t.desc+'</p>'+
    (grantsText?'<b>'+grantsText+'</b>':'')+(prereqs?'<h4>前置科技</h4>'+prereqs:'')+
    '<h4>研究材料</h4><div>'+cost+'</div>'+(unlocks?'<h4>设备与配方</h4><div>'+unlocks+'</div>':'')+(successors?'<h4>后续研究</h4>'+successors:'');
  if(detail.dataset.key!==html){detail.dataset.key=html;detail.innerHTML=html;if(reveal)detail.scrollTop=0;}
  const action=root.querySelector<HTMLButtonElement>('[data-action=research]')!;
  const check=canResearch(s,id);
  action.dataset.id=id;action.disabled=!check.ok;
  action.textContent=active?.id===id?'研究中　'+Math.floor(100*(1-active.remaining/active.total))+'%':check.reason||'开始研究';
}
