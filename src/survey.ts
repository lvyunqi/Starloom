import {BUILDINGS,ITEMS,RECIPES,SAIL_GOAL,TECHS,INDUSTRY_RECIPE_TIER,INDUSTRY_RATE,INDUSTRY_POWER} from './game/data';
import {explored,scoutPlan,cargoLimit,distanceAU,fuelMJ,flightProfile,goal,requirements,route} from './game/expedition';
import type {GameState,Inventory,ItemId,RecipeId} from './game/types';
import {hasWater,type Galaxy} from './game/galaxy';
import {itemIcon} from './iconKit';
import {orbitalPeriod,rotationHours,isTidallyLocked} from './game/astronomy';

const esc=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const num=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:1});
const sku=(id:ItemId)=>itemIcon(id)+ITEMS[id].name;
const line=(inv:Inventory)=>Object.entries(inv).map(([k,v])=>`<span>${sku(k as ItemId)} × ${num(v)}</span>`).join('');
const sheet=(name:string,body:string)=>`<div class="sheet survey"><div class="sheet-head"><h2>${name}</h2>
  <button class="x" data-action="close-panel" aria-label="关闭">×</button></div><div class="sheet-body">${body}</div></div>`;

export function fuelPanel(s:GameState) {
  const charge=s.charge??60;
  const {capacity:cap,cruise,speed,peak}=flightProfile(s);
  return sheet('机甲能源',`<h3>${num(charge)} / ${cap} MJ</h3><div class="bar"><i style="width:${Math.min(100,charge/cap*100)}%"></i></div>
    <p>巡航 ${cruise} m/s · 上限 ${speed} m/s · 巡航 1 MJ/s · 峰值 ${peak} MJ/s<br>能源耗尽自动降落，装填超出容量的部分会损失。</p>
    ${Object.entries(fuelMJ).map(([key,v])=>{
      const id=key as ItemId,n=s.inv[id]??0;
      return `<button class="fuel-row" data-action="fuel" data-id="${key}" ${!n||charge>=cap?'disabled':''}>${sku(id)}<span>库存 ${n}</span><b>＋${num(Math.min(v,cap-charge))} MJ</b></button>`;
    }).join('')}`);
}

export function industryPanel(s:GameState){
  const rockets=s.project?.rockets??0,panels=s.project?.panels??0;
  const pending={solar_sail:Math.max(0,SAIL_GOAL-s.dyson.sails),rocket:goal.rockets-rockets,panel:goal.panels-panels};
  const bill=requirements(pending);
  const rows=Object.entries(RECIPES).map(([key,r])=>{
    const tech=TECHS.find(t=>t.unlocks.recipes?.includes(key as RecipeId));
    const tier=INDUSTRY_RECIPE_TIER[key as RecipeId]??1;
    const seconds=r.time/INDUSTRY_RATE[tier];
    const id=Object.keys(r.out)[0] as ItemId;
    return `<details class="formula"><summary><b>${sku(id)}</b><small>${tech?(s.done.includes(tech.id)?'✓ ':'')+tech.name:BUILDINGS[r.building].name}</small><strong>${num(60/seconds)}/分</strong></summary>
      <p>${BUILDINGS[r.building].name} · ${['','I','II','III'][tier]} 级 · ${+seconds.toFixed(2)} 秒 / 件 · ${Math.round(BUILDINGS[r.building].power*INDUSTRY_POWER[tier])} kW</p>
      <div class="materials">${line(r.in)}</div><p>每分钟满速供料</p><div class="materials">${line(Object.fromEntries(Object.entries(r.in).map(([k,n])=>[k,60*n/seconds])))}</div>
      <p>单件折算原矿</p><div class="materials">${line(requirements({[id]:1}).raw)}</div></details>`;
  }).join('');
  return sheet('工程图谱',`<div class="project">
    <h3>恒星采能壳　${panels===goal.panels?'已建成':'第二层'}</h3>
    <p>首层帆 ${Math.min(s.dyson.sails,100)} / 100　火箭 ${rockets} / 40　集光板 ${panels} / 240</p>
    <p>首层完工并研究恒星工程后，每枚火箭可部署 6 块集光板。</p>
    <button class="btn primary" data-action="deliver" ${s.dyson.sails<100||!s.done.includes('orbital')||panels===goal.panels?'disabled':''}>交付背包物资 · 火箭 ${s.inv.rocket??0} / 集光板 ${s.inv.panel??0}</button>
    <p>待建部分共需太阳帆 ${bill.totals.solar_sail??0} 枚 · 碳钛桁架 ${bill.totals.truss??0} 件 · 光电薄片 ${bill.totals.cell??0} 件</p>
    <p>待建部分折算原矿 · 未扣库存，不含科研及设备</p>
    <div class="materials">${line(bill.raw)||'交付完成'}</div></div>
    <h3>自动化配方 · ${Object.keys(RECIPES).length}　按最低设备等级满电计算</h3><input class="formula-search" type="search" placeholder="按产物、原料或科技搜索" aria-label="筛选配方">${rows}`);
}

export function survey(g:Galaxy,i:number,j:number,state?:GameState) {
  const system=g.systems[i],p=system.planets[j];
  const selector=`<div class="system-select"><select aria-label="切换星系">${g.systems.map((sys,k)=>`<option value="${k}" ${i===k?'selected':''}>${esc(sys.name)}</option>`).join('')}</select>
    ${state?'':'<button class="x" data-action="hide-survey">×</button>'}</div>`;
  const star=({yellow:'黄矮星',red:'红矮星',blue_giant:'蓝巨星',radio:'射电星',black_hole:'黑洞'})[system.starType];
  const title=i===0?'太阳':esc(system.name);
  const intro=`<h3>${title} · ${star}</h3><p>${i?num(distanceAU(system))+' AU':'本地恒星系'}</p>`;
  if(!explored(g,i,state)) {
    const plan=state&&scoutPlan(state,i);
    return selector+intro+'<p>尚未抵达 · 行星与资源未知</p>'+(plan?
      `<p>勘探航程 ${plan.time} 秒 · 聚变棒 ×1 · 曲率芯 ×2</p>
      <button class="btn primary" data-action="scout" data-id="${i}" ${plan.reason?'disabled':''}>${plan.reason||'出发勘探'}</button>`:'');
  }
  const planets=system.planets.map((q,k)=>`<button data-action="planet" data-id="${i},${k}" aria-pressed="${k===j}"><i class="orb ${esc(q.type).replaceAll(/[^a-z_]/g,'')}"></i>${esc(q.name)}</button>`).join('');
  const tabs=selector+`<div class="planet-row"><button data-action="planet" data-id="${i},-1" aria-pressed="${j===-1}">${i?'恒星':'太阳'}</button>${planets}</div>`;
  if(!p) return tabs+intro+`<p>质量 ${num(system.starMass??1)} M☉ · 半径 ${num(system.starRadius??1)} R☉</p>`;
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
    const trip=state&&route(state,i,j,id);
    return `<div>${head}${trip?`<button class="btn" data-action="dispatch" data-id="${i},${j},${key}" ${trip.reason?'disabled':''}>${trip.reason||'采运 '+trip.amount+' 份 · '+trip.time+' 秒'}</button>`:''}</div>`;
  }).join('');
  const au=i===0?'本地恒星系':`${num(distanceAU(system))} AU · ${system.starType==='blue_giant'?'蓝巨星':system.starType==='red'?'红矮星':system.starType==='radio'?'射电星':'恒星'}`;
  return tabs+`<h3>${esc(p.name)}　${esc(p.ecology)}</h3>
    <p>${p.hasLife?'生命星球':'未探测到生命'} · ${p.type==='gas_giant'?'气态巨行星':'轨道 '+p.orbit}${p.orbitAU?` · ${num(p.orbitAU)} AU`:''} · ${au} · 半径 ${num(p.radius)} R⊕ · 剩余储量</p>
    <p>公转 ${num(orbitalPeriod(p,system))} 日 · 自转 ${num(rotationHours(p,system))} 小时${isTidallyLocked(p,system)?' · 潮汐锁定，同一面恒昼、背面恒夜':''}<br><small>星图采用示意比例，航行距离按实际 AU 计算。公转与自转时间分别压缩。</small></p>
    ${local?'<p>点资源查看矿点坐标与余量。岸边可持续取水。</p>':state?'<p>每次往返消耗聚变棒 ×1'+(i?'、曲率芯 ×2':'')+'，最多带回 '+cargoLimit+' 份。航程按三维 AU 距离估算。</p>':''}
    <div class="stock">${list}</div>`;
}
