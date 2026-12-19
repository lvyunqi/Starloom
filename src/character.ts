import {ITEMS,walkSpeed} from './game/data';
import {flightProfile,MECH_SOLAR_RECHARGE_MJ_PER_SECOND} from './game/expedition';
import type {GameState,ItemId} from './game/types';
import {itemIcon} from './iconKit';

function equipment(s:GameState) {
  const slot=(i:number,id?:ItemId,count?:number)=>{
    const boost=i===6,name=boost?'速率舱':'燃料舱 0'+(i+1);
    const action=id?(boost?'fuel-boost-unload':'fuel-unload'):'pick-chamber';
    const label=id?'卸下'+ITEMS[id].name+' × '+count:'装填';
    return `<button class="mech-slot ${id?'occupied':'empty'}" data-action="${action}" data-id="${i}" aria-label="${name} · ${label}" title="${name} · ${label}">
      ${id?itemIcon(id)+'<b>'+count+'</b>':'<span>＋</span>'}</button>`;
  };
  const cells=Array.from({length:6},(_,i)=>slot(i,s.chambers?.[i]?.id,s.chambers?.[i]?.count));
  return `<header>燃料舱<small>${s.chambers?.filter(Boolean).length??0} / 6　单格 99</small></header>
    <div class="mech-slots">${cells.join('')}</div>
    <div class="mech-boost">${slot(6,s.burstCell,s.burstCount)}
      <div>速率舱<small>${s.burstCell?ITEMS[s.burstCell].name:'空闲'}　${s.burstCount??0} / 50</small></div>
    </div>`;
}

export function chamberPicker(s:GameState,index:number) {
  const boost=index===6;
  const options=(Object.keys(s.inv) as ItemId[]).filter(id=>(s.inv[id]??0)>0&&(boost?ITEMS[id]?.boost:ITEMS[id]?.fuel));
  return `<header>${boost?'速率舱':'燃料舱 0'+(index+1)}<button class="x" aria-label="返回机甲" data-action="cancel-chamber">×</button></header>
    <div class="mech-options">${options.map(id=>`<button class="mech-choice" data-action="${boost?'fuel-boost-load':'fuel-load-to'}" data-id="${id}" data-value="${index}">
    ${itemIcon(id)}${ITEMS[id].name}<small>× ${s.inv[id]}</small></button>`).join('')||'<small>背包无可用物品</small>'}</div>`;
}

export function fuelPanel(s:GameState) {
  const {label,cruise,speed,peak}=flightProfile(s);
  const metrics=[['步行速度',walkSpeed(s.done)+' m/s'],['巡航速度',cruise+' m/s'],['最高速度',speed+' m/s'],['峰值功耗',peak+' MW'],['光伏上限',MECH_SOLAR_RECHARGE_MJ_PER_SECOND*1000+' kW']];
  return `<div class="sheet character-sheet"><section class="hud-pane"><div class="sheet-head"><h2>工程机甲</h2></div>
    <div class="mech-layout">
      <div class="mech-portrait" aria-hidden="true"></div>
      <section class="mech-profile">
        <h3>${label}</h3>
        <div class="mech-energy"><header>储能<b data-charge></b></header><div><i></i></div></div>
        <dl>${metrics.map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('')}</dl>
        <small data-grid-charge></small><small data-core></small><small data-burst></small>
      </section>
      </div></section>
    <section class="hud-pane">
      <div class="sheet-head"><h2>动力舱</h2><button class="x" data-action="close-panel" aria-label="关闭">×</button></div>
      <aside class="mech-bays"><section data-equipment>${equipment(s)}</section><section class="mech-picker" hidden></section></aside>
    </section></div>`;
}

export function patchCharacter(root:HTMLElement,s:GameState,mechKW=0) {
  const charge=s.charge??60,{capacity}=flightProfile(s);
  const update=(selector:string,value:string)=>{
    const el=root.querySelector(selector)!;
    if(el.textContent!==value)el.textContent=value;
  };
  update('[data-charge]',+charge.toFixed(1)+' / '+capacity+' MJ');
  update('[data-grid-charge]',mechKW>0?'电网补能 +'+Math.round(mechKW)+' kW':'');
  root.querySelector<HTMLElement>('.mech-energy i')!.style.width=Math.min(100,charge/capacity*100)+'%';
  update('[data-core]',s.core?ITEMS[s.core.id].name+' · '+Math.ceil(s.core.mj)+' MJ':'燃烧室待机');
  update('[data-burst]',s.boostLeft?'速率芯余量 '+Math.ceil(s.boostLeft)+' 秒':'');
  const bays=root.querySelector<HTMLElement>('[data-equipment]')!;
  const key=JSON.stringify([s.chambers,s.burstCell,s.burstCount]);
  if(bays.dataset.key!==key){
    if(bays.dataset.key)bays.innerHTML=equipment(s);
    bays.dataset.key=key;
  }
}
