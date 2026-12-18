import {BUILDINGS,ITEMS} from './game/data';
import {fleetRate,localSeconds,planetRoute,isTower,bayFor,configure,flightBlock,resourceAt,running,specs,station,supplies,transferTower,type Supply} from './game/freight';
import type {GameState,ItemId,Range} from './game/types';
import {itemIcon} from './iconKit';

const scopes={local:'行星内',system:'本星系',inter:'跨星系'};
const modes={store:'储存',supply:'发货',demand:'收货'};
const options=(values:Record<string,string>,current:string)=>Object.entries(values).map(([k,v])=>
  `<option value="${k}" ${current===k?'selected':''}>${v}</option>`).join('');

export function bindTower(root:HTMLElement,s:GameState,key:string,notify:(msg:string)=>void,changed:()=>void){
  const t=station(s,key);
  if(!t)return;
  const remote=key.startsWith('@'),spec=specs[t.type];
  const ranges:Range[]=remote?[t.x?'inter':'system']:t.type==='relay'?['local','system','inter']:['local','system'];
  const choices=Object.fromEntries(Object.entries(ITEMS).map(([id,item])=>[id,item.name]));
  const links=(s.sorters??[]).filter(f=>f.from===key);
  const redraw=()=>{
    const top=root.querySelector('.sheet-body')?.scrollTop??0;
    root.innerHTML=`<div class="sheet survey traffic"><div class="sheet-head"><h2>${BUILDINGS[t.type].name} · ${remote?'外站 '+key.slice(1):key}</h2><button class="x" data-action="close-panel" aria-label="关闭">×</button></div>
      <div class="sheet-body">
      ${remote?'<p>由母星舰队往返接驳。原产资源可勾选随船采集，按实际装船量扣除储量。</p>':`<div class="energy-readout"><strong data-charge></strong><span>${BUILDINGS[t.type].power/1000} MW 余电充能上限</span></div>
      <div class="bar"><i data-energy></i></div>
      <details class="rate-sheet" open><summary>机库与燃料 · 点＋装入，点−取回</summary>
      <div class="hangar">${supplies.filter(id=>spec[id]).map(id=>`<div>${itemIcon(id)}<span>${ITEMS[id].name}<small data-supply="${id}"></small></span><button data-dock="${id}" data-put>＋</button><button data-dock="${id}">−</button></div>`).join('')}</div>
      <p>运输机 50 件 · 2 MJ。火箭 600 件 · 聚变棒 ×1，本星系 60 MJ，跨星系 180 MJ 并消耗 2 枚曲率芯。载具返航后复用。</p></details>`}
      <p class="flight-info" data-flights></p>
      ${remote?'':'<details class="rate-sheet"><summary>航线测算 · 往返时间与持续运量</summary><div data-routes></div></details>'}
      <h3>货仓　${t.bays.length} / ${spec.slots}</h3>
      <p>同类物料一端发货、另一端收货。储存只关闭对应航线。按发货仓设定的最低装载率派船，收方余量不足一船时按剩余容量计算。</p>
      ${t.bays.map((b,i)=>`<section class="bay" data-bay="${i}">
        <div class="bay-head">${itemIcon(b.id)}<strong>${ITEMS[b.id].name}</strong><span data-stock></span>
        ${remote?'':`<button data-put data-move="${b.id}">存入</button><button data-move="${b.id}">取百件</button>`}<button data-clear="${i}" aria-label="移除空仓">×</button></div>
        <div class="bay-edit"><label>上限<input type="number" inputmode="numeric" min="1" max="${spec.capacity}" value="${b.cap}" data-cap></label>
        ${ranges.map(r=>`<label>${scopes[r]}<select data-scope="${r}">${options(modes,b[r])}</select></label>`).join('')}</div>
        <label class="port-filter">最低发货量<select data-min>${options({'100':'满载','50':'半载','10':'10%','0':'有货即发'},String(b.minimum??100))}</select></label>
        ${remote&&resourceAt(s,t,b.id)?`<label class="mining"><input type="checkbox" data-mine ${b.mine?'checked':''}> 随船采集 · ${ITEMS[b.id].name}</label>`:''}
      </section>`).join('')}
      ${t.bays.length<spec.slots?`<select data-add aria-label="新增物料仓"><option value="">＋ 选择物料，新增货仓</option>${options(Object.fromEntries(Object.entries(choices).filter(([k])=>!bayFor(t,k as ItemId)).sort(([a],[b])=>remote?Number(!!resourceAt(s,t,b as ItemId))-Number(!!resourceAt(s,t,a as ItemId)):0)),'')}</select>`:''}
      ${links.map((f,i)=>`<label class="port-filter">出口 → ${f.to}<select data-filter="${i}"><option value="">暂停</option>${options(Object.fromEntries(t.bays.map(b=>[b.id,ITEMS[b.id].name])),f.filter??'')}</select></label>`).join('')}
      ${remote?'':'<p>分拣器按物料入仓，未设置专仓的燃料和载具直接进入机库。每个出口可独立指定物料。</p>'}
      </div></div>`;
    const pane=root.querySelector<HTMLElement>('.sheet-body')!;
    const routes=pane.querySelector<HTMLElement>('[data-routes]');
    if(routes)routes.parentElement!.ontoggle=()=>{
      const rows:string[]=[];
      for(const [k,other] of [...Object.entries(s.tiles),...Object.entries(s.outposts??{})]){
        if(k===key||!isTower(other))continue;
        const range=k.startsWith('@')?other.x?'inter':'system':'local';
        if(range==='inter'&&t.type!=='relay')continue;
        const route=range==='local'?null:planetRoute(s,other.x,other.y);
        const seconds=route?.seconds??localSeconds(t,other);
        const v=fleetRate(t.type,range,seconds);
        const docked=t.dock[range==='local'?'drone':'freighter']??0;
        const current=fleetRate(t.type,range,seconds,docked);
        rows.push(`<tr><th>${scopes[range]} ${k}${route?'<br>'+route.distance.toFixed(2)+' AU':''}</th><td>${seconds} s</td><td>${current.rate.toFixed(1)}</td><td>${v.rate.toFixed(1)}</td></tr>`);
      }
      routes.innerHTML=`<p>运输机 12 格/秒 · 火箭 0.25 AU/秒 · 曲率 10,000 AU/秒。以当前距离、满载和充电上限估算单线每分钟件数，未扣其他航线、进出料和缺电损失。</p>`+
        (rows.length?'<table><tr><th>对端</th><th>往返</th><th>已装机</th><th>满编</th></tr>'+rows.join('')+'</table>':'<p>再建一座地表塔，或从星图部署外站。</p>');
    };
    pane.onchange=e=>{
      const el=e.target as HTMLSelectElement|HTMLInputElement;
      const i=Number(el.closest<HTMLElement>('[data-bay]')?.dataset.bay);
      const b=t.bays[i],d=el.dataset;
      if('add' in d)configure(t,t.bays.length,el.value as ItemId,spec.capacity);
      else if('cap' in d&&!configure(t,i,b.id,Number(el.value)))notify('容量不能低于现货与在途之和，也不能超出 '+spec.capacity);
      else if(d.scope)b[d.scope as Range]=el.value as typeof b.local;
      else if('min' in d)b.minimum=Number(el.value);
      else if('mine' in d)b.mine=(el as HTMLInputElement).checked;
      else if(d.filter!==undefined)links[+d.filter].filter=el.value as ItemId||undefined;
      changed();
      if(!d.scope&&d.filter===undefined&&d.min===undefined)redraw();
    };
    pane.onclick=e=>{
      const button=(e.target as HTMLElement).closest('button');
      if(!button)return;
      const d=button.dataset;
      if(d.clear!==undefined){
        const id=t.bays[+d.clear].id;
        if(s.sorters?.some(f=>f.to===key&&f.cargo?.id===id)||!configure(t,+d.clear,undefined,0))return notify('先清空现货和在途货物');
        for(const link of links)if(link.filter===id)delete link.filter;
        redraw();
      }else if(d.dock||d.move){
        const count=transferTower(s,key,(d.dock??d.move) as ItemId,'put' in d,!!d.dock);
        if(!count)return notify('请检查库存、可用容量和空闲载具');
        notify(('put' in d?'已装入 ':'已取回 ')+count+' 件');
      }
      changed();patchTower(root,s,key);
    };
    patchTower(root,s,key);
    pane.scrollTop=top;
  };
  redraw();
}

export function patchTower(root:HTMLElement,s:GameState,key:string){
  const t=station(s,key);
  if(!t)return;
  const spec=specs[t.type];
  const text=(el:Element|null,msg:string)=>{if(el&&el.textContent!==msg)el.textContent=msg;};
  text(root.querySelector('[data-charge]'),t.energy.toFixed(1)+' / '+spec.mj+' MJ');
  const bar=root.querySelector<HTMLElement>('[data-energy]');
  if(bar)bar.style.width=t.energy/spec.mj*100+'%';
  root.querySelectorAll<HTMLElement>('[data-supply]').forEach(el=>{
    const id=el.dataset.supply as Supply;
    const n=id==='drone'||id==='freighter'?running(s,key,id==='drone'):0;
    text(el,(t.dock[id]??0)+' / '+spec[id]+(n?' · 在途 '+n:'')+' · 包 '+(s.inv[id]??0));
  });
  root.querySelectorAll('[data-stock]').forEach((el,i)=>{
    const b=t.bays[i];
    text(el,b.stock+' / '+b.cap+(b.incoming?'　+'+b.incoming+' 在途':''));
  });
  const flights=(s.freight??[]).filter(f=>f.from===key||f.to===key);
  const groups=new Map<string,number>();
  for(const f of flights){
    const title=(f.to===key?'收':'发')+' · '+ITEMS[f.id].name+' · '+Math.ceil(f.left)+' 秒';
    groups.set(title,(groups.get(title)??0)+f.amount);
  }
  const messages=Array.from(groups).slice(0,3).map(([title,n])=>title+' · '+n+' 件');
  if(flights.length>3)messages.push('共 '+flights.length+' 架在途');
  for(const task of [s.scouting,s.deploying])if(task?.owner===key)messages.push(('system' in task?'勘探':'部署')+' · '+Math.ceil(task.left)+' 秒');
  if(!key.startsWith('@')&&!messages.length)for(const r of Object.keys(scopes) as Range[]){
    if(!t.bays.some(b=>b[r]!=='store'))continue;
    const block=flightBlock(s,key,r);
    messages.push(scopes[r]+' · '+(r==='local'&&block?'等待对端派机或本塔就绪':block||'等待匹配货仓或货量'));
  }
  text(root.querySelector('[data-flights]'),messages.join('　')||'暂无在途货物');
}
