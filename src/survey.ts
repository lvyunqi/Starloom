import {BUILDINGS,ITEMS,RECIPES,SAIL_GOAL,TECHS} from './game/data';
import {cargoLimit,distanceAU,fuelMJ,goal,requirements,route} from './game/expedition';
import type {GameState,Inventory,ItemId,RecipeId} from './game/types';
import type {Galaxy} from './game/galaxy';
import {itemIcon} from './iconKit';

const esc=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const num=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:1});
const sku=(id:ItemId)=>itemIcon(id)+ITEMS[id].name;
const line=(inv:Inventory)=>Object.entries(inv).map(([k,v])=>`<span>${sku(k as ItemId)} × ${num(v)}</span>`).join('');
const sheet=(name:string,body:string)=>`<div class="sheet survey"><div class="sheet-head"><h2>${name}</h2>
  <button class="x" data-action="close-panel" aria-label="关闭">×</button></div><div class="sheet-body">${body}</div></div>`;

export function fuelPanel(s:GameState) {
  const charge=s.charge??60;
  return sheet('机甲能源',`<h3>${num(charge)} / 120 MJ</h3><div class="bar"><i style="width:${charge/1.2}%"></i></div>
    <p>悬停与巡航每秒消耗 1 MJ，加速消耗 3 MJ。耗尽时自动降落。选择一种燃料装填 1 份，超出上限的能量会损失。</p>
    ${Object.entries(fuelMJ).map(([key,v])=>{
      const id=key as ItemId,n=s.inv[id]??0;
      return `<button class="fuel-row" data-action="fuel" data-id="${key}" ${!n||charge>=120?'disabled':''}>${sku(id)}<span>库存 ${n}</span><b>＋${num(Math.min(v,120-charge))} MJ</b></button>`;
    }).join('')}`);
}

export function industryPanel(s:GameState){
  const rockets=s.project?.rockets??0,panels=s.project?.panels??0;
  const pending={solar_sail:Math.max(0,SAIL_GOAL-s.dyson.sails),rocket:goal.rockets-rockets,panel:goal.panels-panels};
  const rows=Object.entries(RECIPES).map(([key,r])=>{
    const tech=TECHS.find(t=>t.unlocks.recipes?.includes(key as RecipeId));
    const id=Object.keys(r.out)[0] as ItemId;
    return `<details class="formula"><summary><b>${sku(id)}</b><small>${tech?(s.done.includes(tech.id)?'✓ ':'')+tech.name:BUILDINGS[r.building].name}</small><strong>${num(60/r.time)}/分</strong></summary>
      <p>${BUILDINGS[r.building].name} · ${r.time} 秒 / 件 · ${BUILDINGS[r.building].power} kW</p>
      <div class="materials">${line(r.in)}</div><p>每分钟满速供料</p><div class="materials">${line(Object.fromEntries(Object.entries(r.in).map(([k,n])=>[k,60*n/r.time])))}</div>
      <p>单件折算原矿</p><div class="materials">${line(requirements({[id]:1}).raw)}</div></details>`;
  }).join('');
  return sheet('工程图谱',`<div class="project">
    <h3>恒星采能壳　${panels===goal.panels?'已建成':'第二层'}</h3>
    <p>首层帆 ${Math.min(s.dyson.sails,100)} / 100　火箭 ${rockets} / 40　集光板 ${panels} / 240</p>
    <p>首层完工并研究恒星工程后，每枚火箭可部署 6 块集光板。</p>
    <button class="btn primary" data-action="deliver" ${s.dyson.sails<100||!s.done.includes('orbital')||panels===goal.panels?'disabled':''}>交付背包物资 · 火箭 ${s.inv.rocket??0} / 集光板 ${s.inv.panel??0}</button>
    <p>待建部分折算原矿 · 未扣库存，不含科研及设备</p>
    <div class="materials">${line(requirements(pending).raw)||'交付完成'}</div></div>
    <h3>自动化配方 · ${Object.keys(RECIPES).length}</h3><input class="formula-search" type="search" placeholder="按产物、原料或科技搜索" aria-label="筛选配方">${rows}`);
}

export function survey(g:Galaxy,i:number,j:number,state?:GameState) {
  const system=g.systems[i],p=system.planets[j];
  const selector=`<div class="system-select"><select aria-label="切换星系">${g.systems.map((sys,k)=>`<option value="${k}" ${i===k?'selected':''}>${esc(sys.name)}</option>`).join('')}</select>
    ${state?'':'<button class="x" data-action="hide-survey">×</button>'}</div>`;
  if(!p) return selector+'<h3>黑洞 · 深渊边界</h3><p>尚未发现可采集的行星。</p>';
  const planets=system.planets.map((q,k)=>`<button data-action="planet" data-id="${i},${k}" aria-pressed="${k===j}"><i class="orb ${esc(q.type).replaceAll(/[^a-z_]/g,'')}"></i>${esc(q.name)}</button>`).join('');
  const local=state&&i===0&&j===0?state._map:undefined;
  const list=Object.entries(p.resources).map(([key,n])=>{
    const id=key as ItemId;
    const head=`<span>${sku(id)}<b>${num(n)}</b></span>`;
    if(local) {
      const sites=local.patches.filter(a=>a.type===id).map(a=>`<li>坐标　${a.x}, ${a.y}<b>${num(local.amounts![a.y*local.W+a.x])}</b></li>`).join('');
      return `<details><summary>${head}</summary><ul>${sites}</ul></details>`;
    }
    const trip=state&&route(state,i,j,id);
    return `<div>${head}${trip?`<button class="btn" data-action="dispatch" data-id="${i},${j},${key}" ${trip.reason?'disabled':''}>${trip.reason||'采运 '+trip.amount+' 份 · '+trip.time+' 秒'}</button>`:''}</div>`;
  }).join('');
  const au=i===0?'本地恒星系':`${num(distanceAU(system))} AU · ${system.starType==='blue_giant'?'蓝巨星':system.starType==='red'?'红矮星':system.starType==='radio'?'射电星':'恒星'}`;
  return selector+`<div class="planet-row">${planets}</div><h3>${esc(p.name)}　${esc(p.ecology)}</h3>
    <p>${p.hasLife?'生命星球':'未探测到生命'} · ${p.type==='gas_giant'?'气态巨行星':'轨道 '+p.orbit}${p.orbitAU?` · ${num(p.orbitAU)} AU`:''} · ${au} · 半径 ${num(p.radius)} R⊕ · 剩余储量</p>
    ${local?'<p>点资源查看矿点坐标与余量。水井由抽水机直接接入流体管线。</p>':state?'<p>每次往返消耗聚变棒 ×1'+(i?'、曲率芯 ×2':'')+'，最多带回 '+cargoLimit+' 份。航程按三维 AU 距离估算。</p>':''}
    <div class="stock">${list}</div>`;
}
