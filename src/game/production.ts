import {goal,reserved} from './expedition';
import {PAYLOAD} from './rates';
import {onShore} from './coast';
import { harvest } from './mining';
import { SAIL_GOAL, INDUSTRY_RECIPE_TIER, ITEMS, MACHINE_OUT_CAP, MAP_W, RECIPES } from './data';
import type { GameState, GeneratedMap, Inventory, ItemId, MachineTile } from './types';

type Flow = 'made' | 'used' | 'stored';
interface Bucket { second: number; made: Inventory; used: Inventory; stored: Inventory }
interface WindowData { start: number; buckets: Bucket[] }
const windows = new WeakMap<GameState, WindowData>();

export function startWindow(state: GameState) {
  if (!windows.has(state)) windows.set(state, { start: state.time, buckets: [] });
}

export function record(state: GameState, flow: Flow, id: ItemId, amount = 1) {
  const second = Math.floor(state.time);
  startWindow(state);
  const { buckets } = windows.get(state)!;
  const slot = second % 60;
  if (buckets[slot]?.second !== second) buckets[slot] = { second, made: {}, used: {}, stored: {} };
  const counts = buckets[slot][flow];
  counts[id] = (counts[id] ?? 0) + amount;
  if (id !== 'iron_ingot' && id !== 'circuit') return;
  if (!state.milestones && state.done.includes('matrix_lab')) return;
  const m = state.milestones ??= {};
  if (flow === 'made' && id === 'iron_ingot') m.iron = true;
  if (flow === 'made' && id === 'circuit') m.circuit = true;
  if (flow === 'stored' && id === 'iron_ingot') m.ironStored = true;
  if (flow === 'stored' && id === 'circuit') m.circuitStored = true;
}

export function production(state: GameState) {
  const data = windows.get(state);
  const seconds = Math.min(60, state.time - (data?.start ?? state.time));
  const counts = { made: {} as Inventory, used: {} as Inventory, stored: {} as Inventory };
  data?.buckets.forEach(bucket => {
    if (bucket.second <= Math.floor(state.time) - 60) return;
    for (const flow of ['made', 'used', 'stored'] as const) {
      for (const id of Object.keys(bucket[flow]) as ItemId[]) {
        counts[flow][id] = (counts[flow][id] ?? 0) + bucket[flow][id]!;
      }
    }
  });
  const rows = (Object.keys(ITEMS) as ItemId[]).map(id => {
    const rate = (flow: Flow) => (counts[flow][id] ?? 0) * 60 / Math.max(1, seconds);
    return { id, made: rate('made'), used: rate('used'), stored: rate('stored') };
  }).filter(r => r.made || r.used || r.stored);
  return { seconds, rows };
}

export function machineStatus(t: MachineTile, map: GeneratedMap, eff: number) {
  const r = t.recipe && RECIPES[t.recipe];
  if(t.type==='launchpad'){
    if(eff<=0)return 'power';
    if(!t.inbuf.rocket||(t.inbuf.panel??0)<PAYLOAD.panel)return 'missing';
    return eff<1?'slow':'running';
  }
  if(t.type==='pump') {
    if(!onShore(map,t.x,t.y,t.facing)) return 'dry';
  } else if (t.type === 'miner'||t.type==='well') {
    const h=harvest(map,t);
    if(!h.ore) return h.depleted?'depleted':'noOre';
  } else if (t.type !== 'ejector' && !r) return 'noRecipe';
  if (t.type !== 'ejector') {
    let size = t.type === 'pump'||t.type === 'miner'||t.type==='well' ? 1 : 0;
    for (const id in t.outbuf) size += t.outbuf[id as ItemId] ?? 0;
    if (r) for (const id in r.out) size += r.out[id as ItemId] ?? 0;
    if (size > MACHINE_OUT_CAP) return 'full';
  }
  if(r&&r.building!==t.type)return 'noRecipe';
  if (t.recipe && (t.tier??1)<(INDUSTRY_RECIPE_TIER[t.recipe]??1)) return 'tier';
  if(t.recipe==='discharge'&&(t.progress>0||t.inbuf.battery_charge))return t.working?'running':'standby';
  if (eff <= 0) return 'power';
  if (t.type === 'ejector' && !t.inbuf.solar_sail) return 'missing';
  if (r) for (const key in r.in) {
    const id = key as ItemId;
    if ((t.inbuf[id] ?? 0) < r.in[id]!) return 'missing';
  }
  return eff < 1 ? 'slow' : 'running';
}

export function diagnose(t: MachineTile, map: GeneratedMap, eff: number,state?:GameState) {
  if(state&&t.type==='launchpad'){
    if(state.dyson.sails<SAIL_GOAL)return {code:'waiting',label:'等待首层完成',hint:'先弹射 '+SAIL_GOAL+' 枚太阳帆'};
    if(reserved(state)>=goal.rockets)return {code:'complete',label:'发射完成',hint:'已发射所有工程载荷'};
  }
  const code = machineStatus(t, map, eff);
  switch (code) {
    case 'standby':return {code,label:'放电待机',hint:'电网有余量，电池不消耗'};
    case 'tier': return {code,label:'设备等级不足',hint:'升级设备后恢复生产'};
    case 'dry': return {code,label:'取水口离岸',hint:'将吸水管转向相邻水域'};
    case 'depleted': return {code,label:'矿脉已耗尽',hint:'查看星图，迁移采矿机至新矿点'};
    case 'noOre': return { code, label: '没有矿脉', hint: '旋转采矿机使扇区覆盖矿脉' };
    case 'noRecipe': return { code, label: '未选配方', hint: '选择生产配方' };
    case 'full': {
      const products=t.recipe?Object.keys(RECIPES[t.recipe].out) as ItemId[]:[];
      if(products.length>1){
        const excess=products.reduce((a,b)=>(t.outbuf[a]??0)>=(t.outbuf[b]??0)?a:b);
        return {code,label:ITEMS[excess].name+'积压',hint:'检查对应分拣器和下游，或收取联产物'};
      }
      return { code, label: '出料仓已满', hint: '收取产物，或检查下游传送带与仓储' };
    }
    case 'power': return { code, label: '断电', hint: '建造风机恢复供电' };
    case 'missing': {
      const input: Inventory = t.type==='launchpad'?PAYLOAD:t.recipe ? RECIPES[t.recipe].in : { solar_sail: 1 };
      const need = (Object.keys(input) as ItemId[]).map(id => {
        const n = input[id]! - (t.inbuf[id] ?? 0);
        return n > 0 ? ITEMS[id].name + ' ×' + n : '';
      }).filter(Boolean).join('、');
      return { code, label: '缺料', hint: '还缺' + need + (t.type === 'ejector' ? '，可从背包装填' : '，检查上游供料') };
    }
    case 'slow': return { code, label: '供电不足', hint: '以 ' + Math.floor(eff * 100) + '% 速度运行，增建发电设施' };
    case 'running': return { code, label: t.type==='launchpad'?'发射准备':t.type==='well'?'采油中':t.type==='pump'?'抽水中':t.type === 'miner' ? '开采中' : t.type === 'ejector' ? '弹射中' : '生产中', hint: '' };
  }
}
