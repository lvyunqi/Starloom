import {BUILDINGS,ITEMS,RECIPES,SAIL_GOAL,TECHS,INDUSTRY_RECIPE_TIER,INDUSTRY_RATE} from './game/data';
import {scoutPlan,outpost,planetRoute,launchMJ} from './game/freight';
import {explored,cargoLimit,distanceAU,fuelMJ,flightProfile,MECH_SOLAR_RECHARGE_MJ_PER_SECOND,goal,requirements,reserved,flightSeconds} from './game/expedition';
import type {GameState,Inventory,ItemId,RecipeId} from './game/types';
import {planLine} from './game/balance';
import {equipment} from './game/inventory';
import {logisticsRates,recipeRate,tiers,PAD_TIME,PAYLOAD,ROCKET_AU_PER_SECOND} from './game/rates';
import {hasWater,type Galaxy} from './game/galaxy';
import {itemIcon} from './iconKit';
import {orbitalPeriod,rotationHours,isTidallyLocked,windEfficiency} from './game/astronomy';

const esc=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const num=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:2});
const sku=(id:ItemId)=>itemIcon(id)+ITEMS[id].name;
const line=(inv:Inventory)=>Object.entries(inv).map(([k,v])=>`<span>${sku(k as ItemId)} × ${num(v)}</span>`).join('');
const sheet=(name:string,body:string)=>`<div class="sheet survey"><div class="sheet-head"><h2>${name}</h2>
  <button class="x" data-action="close-panel" aria-label="关闭">×</button></div><div class="sheet-body">${body}</div></div>`;

export function fuelPanel(s:GameState) {
  const charge=s.charge??60;
  const {capacity:cap,cruise,speed,peak}=flightProfile(s);
  const chambers=s.chambers??Array.from({length:6},()=>null);
  const fuelChoices=(index:number)=>Object.entries(fuelMJ).filter(([id])=>(s.inv[id as ItemId]??0)>0).map(([id])=>
    `<button class="mech-choice" data-action="fuel-load-to" data-id="${id}" data-value="${index}">${sku(id as ItemId)}<small>×${num(s.inv[id as ItemId]??0)}</small></button>`).join('');
  const cells=chambers.map((slot,index)=>slot?
    `<button class="mech-slot occupied" data-action="fuel-unload" data-id="${index}" title="卸下燃料"><span class="slot-index">${String(index+1).padStart(2,'0')}</span>${itemIcon(slot.id)}<b>${slot.count}<small> / 99</small></b><span class="slot-name">${ITEMS[slot.id].name}</span></button>`:
    fuelChoices(index)?`<details class="mech-slot-picker"><summary class="mech-slot empty"><span class="slot-index">${String(index+1).padStart(2,'0')}</span><span class="slot-plus">＋</span><span class="slot-name">空燃料格</span></summary><div class="mech-choice-list">${fuelChoices(index)}</div></details>`:
    `<div class="mech-slot empty"><span class="slot-index">${String(index+1).padStart(2,'0')}</span><span class="slot-plus">＋</span><span class="slot-name">空燃料格</span></div>`).join('');
  const boostChoices=Object.entries(ITEMS).filter(([id,item])=>!!item.boost&&(s.inv[id as ItemId]??0)>0).map(([id])=>
    `<button class="mech-choice" data-action="fuel-boost-load" data-id="${id}">${sku(id as ItemId)}<small>×${num(s.inv[id as ItemId]??0)}</small></button>`).join('');
  const boost=s.burstCell?
    `<button class="mech-slot occupied" data-action="fuel-boost-unload" title="卸下速率燃料"><span class="slot-index">01</span>${itemIcon(s.burstCell)}<b>${s.burstCount??0}<small> / 50</small></b><span class="slot-name">${ITEMS[s.burstCell].name}</span></button>`:
    boostChoices?`<details class="mech-slot-picker"><summary class="mech-slot empty"><span class="slot-index">01</span><span class="slot-plus">＋</span><span class="slot-name">速率燃料</span></summary><div class="mech-choice-list">${boostChoices}</div></details>`:
    `<div class="mech-slot empty"><span class="slot-index">01</span><span class="slot-plus">＋</span><span class="slot-name">速率燃料</span></div>`;
  const energyPct=Math.min(100,charge/cap*100);
  const status=s.core?`燃烧核心 · ${ITEMS[s.core.id].name} · ${num(s.core.mj)} MJ`:charge<cap?'太阳能回充':'待机';
  return `<div class="sheet character-sheet"><div class="sheet-head"><h2>工程师档案</h2><button class="x" data-action="close-panel" aria-label="关闭">×</button></div>
    <div class="mech-layout"><aside class="mech-profile"><div class="mech-avatar" aria-hidden="true"><span></span><i></i><b></b></div>
      <div class="mech-identity"><strong>工程机甲</strong><small>行星作业单元 · Mk-I</small></div>
      <div class="mech-metrics"><div><small>巡航速度</small><b>${cruise} m/s</b></div><div><small>最高速度</small><b>${speed} m/s</b></div>
        <div><small>常规功耗</small><b>1 MJ/s</b></div><div><small>峰值功耗</small><b>${peak} MJ/s</b></div></div>
      <div class="mech-energy"><div><span>储能</span><b>${num(charge)} / ${cap} MJ</b></div><div class="mech-energy-bar"><i style="width:${energyPct}%"></i></div>
        <small>${status} · 日照回充上限 ${MECH_SOLAR_RECHARGE_MJ_PER_SECOND} MJ/s</small></div>
    </aside><div class="mech-systems"><section class="mech-module"><header><b>燃料舱</b><small>${chambers.filter(Boolean).length} / 6 · 单格上限 99</small></header><div class="mech-slots">${cells}</div></section>
      <section class="mech-module speed-module"><header><b>速率飞行</b><small>1 格 · 上限 50</small></header><div class="mech-speed-slot">${boost}<div class="boost-state">${s.boostLeft?`燃烧中 · 剩余 ${num(s.boostLeft)} 秒`:s.burstCell?`${num(ITEMS[s.burstCell].boost?.duration??0)} 秒/件`: '待装填'}</div></div></section>
    </div></div></div>`;
}

const rank=['','I','II','III'];
const flow=(inv:Inventory)=>Object.entries(inv).map(([id,n])=>ITEMS[id as ItemId].name+' × '+num(n)).join(' · ');
const formulaBody=(id:RecipeId)=>{
  const r=RECIPES[id];
  const rows=tiers.map(t=>{
    const v=recipeRate(id,t);
    if(!v.allowed)return '';
    return `<div class="process-grade"><strong>${rank[t]} 级　${num(v.perMinute)} 批/分</strong>
      <small>${+v.seconds.toFixed(3)} 秒/批 · ${v.power<0?'供电 ':''}${num(Math.abs(v.power))} kW · ${num(Math.abs(v.energyMJ))} MJ/批</small>
      <p>进 / 分　${flow(v.input)}<br>出 / 分　${flow(v.output)}</p>
      <small>同级分拣器　进 ${v.feeds} · 出 ${v.exits}</small></div>`;
  }).join('');
  return `<p>${BUILDINGS[r.building].name}　每批投入</p><div class="materials">${line(r.in)}</div>
    <p>每批产出</p><div class="materials">${line(r.out)}</div>${rows}
    <p>单批投入折算原料 · 按全工艺路线</p><div class="materials">${line(requirements(r.in).raw)}</div>`;
};

function projectBill(s:GameState){
  const left=Math.max(0,goal.rockets-reserved(s));
  const bill=requirements({solar_sail:Math.max(0,SAIL_GOAL-s.dyson.sails),rocket:left,panel:left*PAYLOAD.panel});
  if(!Object.keys(bill.raw).length)return '<p>所需物资已全部发射</p>';
  return `<p>含太阳帆 ${bill.totals.solar_sail??0} 枚 · 碳钛桁架 ${bill.totals.truss??0} 件 · 光电薄片 ${bill.totals.cell??0} 件</p>
    <p>联产 ${bill.refine} 批 · 加氢 ${bill.treat} 批 · 电解 ${bill.split} 批 · 余轻质油 ${bill.excess.naphtha} · 余氢 ${bill.excess.hydrogen}</p>
    <div class="materials">${line(bill.raw)}</div>
    <p>石墨按煤制。已扣除在途物资，未扣库存和台内缓存，不含科研、运输与设备。</p>`;
}

export function patchIndustry(root:HTMLElement,s:GameState){
  const status=root.querySelector<HTMLElement>('[data-orbit]');
  if(!status)return;
  const flights=s.rocketsInFlight??[],arrived=s.project?.rockets??0;
  status.textContent=`首层帆 ${Math.min(s.dyson.sails,SAIL_GOAL)} / ${SAIL_GOAL}　达轨 ${arrived} / ${goal.rockets}　集光板 ${s.project?.panels??0} / ${goal.panels}　`+
    (flights.length?`在途 ${flights.length} 枚 · ${num(Math.min(...flights))} 秒后抵达`:arrived===goal.rockets?'已建成':'在途 0 枚');
  const button=root.querySelector<HTMLButtonElement>('[data-action=deliver]')!;
  const gate=s.dyson.sails<SAIL_GOAL?'等待首层完工':!s.done.includes('launch_vehicle')?'待研究行星际运载器':
    reserved(s)>=goal.rockets?'已全部发射':!Object.values(s.tiles).some(t=>t.type==='launchpad')?'待建造发射台':'装填发射台';
  button.textContent=gate+' · 背包 '+(s.inv.rocket??0)+' 箭 / '+(s.inv.panel??0)+' 板';
  button.disabled=gate!=='装填发射台'||!s.inv.rocket||(s.inv.panel??0)<PAYLOAD.panel;
  const bill=root.querySelector<HTMLElement>('[data-bill]')!;
  const key=Math.min(SAIL_GOAL,s.dyson.sails)+'/'+reserved(s);
  if(bill.dataset.bill!==key){bill.innerHTML=projectBill(s);bill.dataset.bill=key;}
}

function bindPlanner(root:HTMLElement){
  const details=root.querySelector<HTMLDetailsElement>('[data-plan]')!;
  const select=details.querySelectorAll('select');
  const result=details.querySelector<HTMLElement>('[data-result]')!;
  function update(){
    if(!details.open)return;
    const tier=tiers[select[0].selectedIndex],rpm=Number(select[1].value);
    const minutes=goal.rockets/rpm;
    const plan=planLine({rocket:goal.rockets,panel:goal.panels},minutes,tier);
    const rows=plan.rows.sort((a,b)=>b.machines-a.machines||b.seconds-a.seconds);
    const bottleneck=rows[0];
    result.innerHTML=`<p>每分钟 ${rpm} 枚火箭、${rpm*PAYLOAD.panel} 块集光板 · 稳态供料 ${num(minutes)} 分钟<br>装机 ${num(plan.power/1000)} MW · 光伏 ${plan.counts.solar} 台 · 分拣器 ${plan.counts.sorter} 台 · 发射台 ${plan.counts.launchpad} 台</p>
      <p>优先扩建 · ${RECIPES[bottleneck.id].name}需 ${bottleneck.machines} 台${BUILDINGS[RECIPES[bottleneck.id].building].name}</p>
      <table><thead><tr><th>原料</th><th>每分钟</th><th>采集台数</th><th>干线数</th></tr></thead><tbody>${plan.feeds.map(f=>`<tr><th>${ITEMS[f.id].name}</th><td>${num(f.perMinute)}</td><td>${f.machines||'系外'}</td><td>${f.belts}</td></tr>`).join('')}</tbody></table>
      <details><summary>各工序设备与分拣器</summary>
      <table><thead><tr><th>工序</th><th>设备</th><th>等级</th><th>台数</th><th>分拣器</th></tr></thead><tbody>${rows.map(r=>`<tr><th>${RECIPES[r.id].name}</th><td>${equipment[RECIPES[r.id].building].short}</td><td>${rank[r.tier]}</td><td>${r.machines}</td><td>${r.arms}</td></tr>`).join('')}</tbody></table></details>
      <details><summary>产线设备制造与逐级升级用料</summary><div class="materials">${line(plan.cost)}</div></details>
      <p>按单矿点、满电、同级分拣器与独立工序估算，高阶配方自动升至最低可用等级。干线数为各原料的理论下限。未计铺带、仓储、科研、预热、采运与飞行。</p>`;
  }
  details.ontoggle=update;
  for(const el of select)el.onchange=update;
}

export function bindIndustry(root:HTMLElement,s:GameState){
  patchIndustry(root,s);
  bindPlanner(root);
  const search=root.querySelector<HTMLInputElement>('.formula-search')!;
  const rows=root.querySelectorAll<HTMLDetailsElement>('.formula');
  search.oninput=()=>rows.forEach(row=>row.hidden=!row.dataset.search!.includes(search.value.trim()));
  for(const row of rows)row.ontoggle=()=>{
    if(row.open&&!row.querySelector('.process-grade'))row.insertAdjacentHTML('beforeend',formulaBody(row.dataset.recipe as RecipeId));
  };
}

export function industryPanel(s:GameState){
  const rows=Object.entries(RECIPES).map(([key,r])=>{
    const id=key as RecipeId,tech=TECHS.find(t=>t.unlocks.recipes?.includes(id));
    const tier=INDUSTRY_RECIPE_TIER[id]??1;
    const product=Object.keys(r.out)[0] as ItemId;
    const query=[r.name,BUILDINGS[r.building].name,tech?.name,flow(r.in),flow(r.out)].join(' ');
    return `<details class="formula" data-recipe="${id}" data-search="${query}"><summary><b>${itemIcon(product)}${r.name}</b><small>${tech?(s.done.includes(tech.id)?'✓ ':'')+tech.name:BUILDINGS[r.building].name}</small><strong>${rank[tier]} · ${num(recipeRate(id,tier).perMinute)} 批/分</strong></summary></details>`;
  }).join('');
  const transport=tiers.map(t=>{
    const v=logisticsRates(t),rpm=60*INDUSTRY_RATE[t]/PAD_TIME;
    return `<tr><th>${rank[t]}</th><td>${num(v.belt)}</td><td>${num(v.sorter)}</td><td>${+rpm.toFixed(2)}</td><td>${num(rpm*PAYLOAD.panel)}</td><td>${+(60/rpm).toFixed(2)} s</td></tr>`;
  }).join('');
  return sheet('工程图谱',`<div class="project">
    <h3>恒星采能壳</h3><p data-orbit></p>
    <button class="btn primary" data-action="deliver" disabled>装填发射台</button>
    <details class="rate-sheet"><summary>运输与发射节拍</summary>
      <p>每枚火箭携带 ${PAYLOAD.panel} 块集光板，飞行速度 ${ROCKET_AU_PER_SECOND} AU/s，本世界约 ${num(flightSeconds(s))} 秒达轨。</p>
      <table><thead><tr><th>等级</th><th>直带</th><th>分拣</th><th>箭/分</th><th>板/分</th><th>装填</th></tr></thead><tbody>${transport}</tbody></table>
      <p>每分钟单线满载上限。转弯、并线与堵料会影响流量。火箭和集光板各接一条进料线。</p></details>
    <details class="rate-sheet"><summary>货运舰队与物流塔</summary>
      <p>星系塔 · 25 架运输机、6 枚货运火箭，储能 300 MJ，充电上限 3 MW。<br>星际塔 · 50 架运输机、12 枚货运火箭，储能 1200 MJ，充电上限 12 MW。</p>
      <p>同星球每趟 50 件，12 格/秒。跨行星每趟 600 件，本星系 0.25 AU/秒，曲率航行 10,000 AU/秒。货运火箭可复用，工程火箭单次入轨。</p>
      <p>往返时间按派遣时刻的行星位置计算。物流塔的航线测算面板列出距离、往返时间和每分钟运量。</p></details>
    <details class="rate-sheet" data-plan><summary>外层产线配平 · ${goal.rockets} 枚火箭与 ${goal.panels} 块集光板</summary>
      <div class="planner-select"><select aria-label="基础设备等级"><option>I 级起步</option><option>II 级起步</option><option>全 III 级</option></select>
      <select aria-label="目标发射速度">${[1,...tiers.map(t=>60*INDUSTRY_RATE[t]/PAD_TIME)].map(n=>`<option value="${n}">${n} 箭 / 分</option>`).join('')}</select></div>
      <div data-result></div></details>
    <details class="rate-sheet"><summary>剩余工程用料</summary><div data-bill></div>
    <p>到射电脉冲星系寻找天然磁石，到蓝巨星系寻找辉光晶矿。系外每次勘探、建站或采运需星际塔内 2 曲率芯、1 聚变棒和 180 MJ。</p></details></div>
    <h3>自动化配方 · ${Object.keys(RECIPES).length}</h3><p>列表按最低等级满电计算，展开比较各级产能。</p>
    <input class="formula-search" type="search" placeholder="搜索产物、原料、设备或科技" aria-label="筛选配方">${rows}`);
}

export function survey(g:Galaxy,i:number,j:number,state?:GameState) {
  const system=g.systems[i],p=system.planets[j];
  const classes={yellow:'黄矮星',red:'红矮星',blue_giant:'蓝巨星',radio:'射电脉冲星',black_hole:'黑洞'};
  const star=classes[system.starType];
  const selector=`<div class="system-select"><select aria-label="切换星系">${g.systems.map((sys,k)=>`<option value="${k}" ${i===k?'selected':''}>${esc(sys.name)} · ${classes[sys.starType]}</option>`).join('')}</select>
    ${state?'':'<button class="x" data-action="hide-survey">×</button>'}</div>`;
  const title=i===0?'太阳':esc(system.name);
  const intro=`<h3>${title} · ${star}</h3><p>${i?num(distanceAU(system))+' AU':'本地恒星系'}</p>`;
  if(!explored(g,i,state)) {
    const plan=state&&scoutPlan(state,i);
    return selector+intro+'<p>尚未抵达 · 行星与资源未知</p>'+(plan?
      `<p>星际塔勘探 ${plan.time} 秒 · 180 MJ · 聚变棒 ×1 · 曲率芯 ×2</p>
      <button class="btn primary" data-action="scout" data-id="${i}" ${plan.reason?'disabled':''}>${plan.reason||'出发勘探'}</button>`:'');
  }
  const planets=system.planets.map((q,k)=>`<button data-action="planet" data-id="${i},${k}" aria-pressed="${k===j}"><i class="orb ${esc(q.type).replaceAll(/[^a-z_]/g,'')}"></i>${esc(q.name)}</button>`).join('');
  const tabs=selector+`<div class="planet-row"><button data-action="planet" data-id="${i},-1" aria-pressed="${j===-1}">${i?'恒星':'太阳'}</button>${planets}</div>`;
  if(!p) return tabs+intro+`<p>质量 ${num(system.starMass??1)} M☉ · 半径 ${system.starType==='radio'?num((system.starRadius??0)*696340)+' km':num(system.starRadius??1)+' R☉'}</p>`;
  const local=state&&i===0&&j===0?state._map:undefined;
  const stock={...p.resources};
  if(hasWater(p)) stock.water=Infinity;
  const list=Object.entries(stock).map(([key,n])=>{
    const id=key as ItemId;
    const head=`<span>${sku(id)}<b>${id==='water'?'无限':num(n)}</b></span>`;
    if(id==='water'&&i===0&&j===0) return '<div>'+head+'</div>';
    if(local) {
      const sites=local.patches.filter(a=>a.type===id).map(a=>`<li>坐标　${a.x}, ${a.y}<b>${num(local.amounts![a.y*local.W+a.x])}</b></li>`).join('');
      return `<details><summary>${head}</summary><ul>${sites}</ul></details>`;
    }
    return '<div>'+head+'</div>';
  }).join('');
  const key=outpost(i,j);
  const trip=state&&p.type!=='starter'?planetRoute(state,i,j):undefined;
  const stationUI=!state||p.type==='starter'?'':state.outposts?.[key]?
    `<button class="btn primary" data-action="manage-tower" data-id="${key}">管理物流塔</button>`:
    state.deploying?.destination===key?'<p>部署中 · 返回地表继续航程</p>':
    `<p>从母星派出货运火箭 · ${trip!.seconds} 秒 · ${i?launchMJ.inter:launchMJ.system} MJ · 聚变棒 ×1${i?' · 曲率芯 ×2':''}。另扣背包中一座物流塔。</p>`+
    (i?['relay']:['tower','relay']).map(k=>`<button class="btn" data-action="deploy" data-id="${i},${j},${k}">部署${k==='relay'?'星际':'星系'}物流塔</button>`).join('');
  const au=i===0?'本地恒星系':num(distanceAU(system))+' AU · '+star;
  return tabs+`<h3>${esc(p.name)}　${esc(p.ecology)}</h3>
    <p>${p.hasLife?'生命星球':'未探测到生命'} · ${p.type==='gas_giant'?'气态巨行星':'轨道 '+p.orbit}${p.orbitAU?` · ${num(p.orbitAU)} AU`:''} · ${au} · 半径 ${num(p.radius)} R⊕ · 剩余储量</p>
    <p>风力 ${Math.round(windEfficiency(p)*100)}% · 风机额定 300 kW，按星球风力折算为 ${num(300*windEfficiency(p))} kW<br>光伏额定 600 kW · 白昼按受光角度发电，夜间约 24 kW${isTidallyLocked(p,system)?' · 潮汐锁定使昼面持续受光、背面持续处于低发电状态':''}</p>
    <p>公转 ${num(orbitalPeriod(p,system))} 日 · 自转 ${num(rotationHours(p,system))} 小时${isTidallyLocked(p,system)?' · 潮汐锁定，同一面恒昼、背面恒夜':''}<br><small>星图采用示意比例，航行距离按实际 AU 计算。公转与自转时间分别压缩。</small></p>
    ${local?'<p>展开资源条目查看矿点坐标与余量。水域支持持续取水。</p>':state?'<p>往返消耗聚变棒 ×1'+(i?'、曲率芯 ×2':'')+'，载货上限 '+cargoLimit+' 份。航程按三维 AU 距离估算。</p>':''}
    ${trip?`<p>距启明 ${trip.distance.toFixed(2)} AU · ${trip.speed} AU/s · 往返 ${trip.seconds} 秒<br>出发时按两星位置确定航程，航行中保持本次时长。</p>`:''}
    ${stationUI}<div class="stock">${list}</div>`;
}
