import type { GameState, Sorter } from './game/types';
import type { GridReport } from './game/powerGrid';
import { BUILDINGS, ITEMS } from './game/data';
import { logisticsRates, sorterPower } from './game/rates';
import { portName } from './game/layout';
import { glyph } from './cargoIcon';

function endpoint(state:GameState,arm:Sorter,out:boolean) {
  const tile=state.tiles[out?arm.from:arm.to];
  const other=state.tiles[out?arm.to:arm.from];
  const layer=(out?arm.fromStorey:arm.toStorey)??0;
  if(!tile||!other)return '连接已断开';
  if(tile.type==='belt')return layer?'高架传送带 '+layer:'地面传送带';
  const floor=tile.type==='storage'&&tile.stacked?' '+(layer+1)+' 层':'';
  return BUILDINGS[tile.type].short+floor+' '+portName(tile,other,out?arm.fromPort:arm.toPort);
}

export function sorterCard(state:GameState,arm:Sorter,index:number,details:boolean,upgrade:string) {
  const tier=arm.tier??1;
  const name='<span class="ins-ic">'+glyph('sorter')+'</span><span class="ins-name">分拣器 '+['I','II','III'][tier-1]+' 级</span>';
  const close='<button class="btn ghost ins-close" data-action="close-inspector" aria-label="取消选择">✕</button>';
  const recycle='<button class="btn danger" data-action="detach" data-id="'+index+'">回收</button>';
  if(!details)return '<div class="ins-card selection-strip"><div class="ins-head">'+name+'</div><div class="ins-quick">'+
    '<button class="btn primary" data-action="inspect-details">详情</button>'+recycle+close+'</div></div>';
  return '<div class="ins-card machine-hud sorter-hud"><div class="ins-head">'+name+close+'</div>'+
    '<div class="ins-row">'+endpoint(state,arm,true)+' → '+endpoint(state,arm,false)+'</div>'+
    '<div class="ins-row">额定 '+Math.round(logisticsRates(tier).sorter)+' 件/分 · '+Number(sorterPower(tier).toFixed(1))+' kW</div>'+
    '<div class="diagnosis" data-sorter-status></div><div class="ins-actions">'+upgrade+recycle+'</div></div>';
}

export function patchSorter(root:HTMLElement,arm:Sorter,grid:GridReport) {
  const group=grid.bySorter.get(arm);
  const eff=group?.eff??0;
  const power=group===grid.offline?'未接入电网':!eff?'停电':eff<1?'供电 '+Math.floor(eff*100)+'%':'供电正常';
  const status=power+' · '+(arm.cargo?'在途 '+ITEMS[arm.cargo.id].name:'空载');
  const label=root.querySelector('[data-sorter-status]')!;
  if(label.textContent!==status)label.textContent=status;
}
