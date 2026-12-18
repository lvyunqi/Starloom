import {onShore} from './coast';
import { harvest } from './mining';
import { INDUSTRY_RECIPE_TIER, ITEMS, MACHINE_OUT_CAP, MAP_W, RECIPES } from './data';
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
  if(t.type==='pump') {
    if(!onShore(map,t.x,t.y,t.facing)) return 'dry';
  } else if (t.type === 'miner') {
    const h=harvest(map,t);
    if(!h.ore) return h.depleted?'depleted':'noOre';
  } else if (t.type !== 'ejector' && !r) return 'noRecipe';
  if (t.type !== 'ejector') {
    let size = t.type === 'pump'||t.type === 'miner' ? 1 : 0;
    for (const id in t.outbuf) size += t.outbuf[id as ItemId] ?? 0;
    if (r) for (const id in r.out) size += r.out[id as ItemId] ?? 0;
    if (size > MACHINE_OUT_CAP) return 'full';
  }
  if (t.recipe && (t.tier??1)<(INDUSTRY_RECIPE_TIER[t.recipe]??1)) return 'tier';
  if (eff <= 0) return 'power';
  if (t.type === 'ejector' && !t.inbuf.solar_sail) return 'missing';
  if (r) for (const key in r.in) {
    const id = key as ItemId;
    if ((t.inbuf[id] ?? 0) < r.in[id]!) return 'missing';
  }
  return eff < 1 ? 'slow' : 'running';
}

export function diagnose(t: MachineTile, map: GeneratedMap, eff: number) {
  const code = machineStatus(t, map, eff);
  switch (code) {
    case 'tier': return {code,label:'设备等级不足',hint:'升级设备后恢复生产'};
    case 'dry': return {code,label:'取水口离岸',hint:'将吸水管转向相邻水域'};
    case 'depleted': return {code,label:'矿脉已耗尽',hint:'查看星图，迁移采矿机至新矿点'};
    case 'noOre': return { code, label: '没有矿脉', hint: '旋转采矿机使扇区覆盖矿脉' };
    case 'noRecipe': return { code, label: '未选配方', hint: '选择生产配方' };
    case 'full': return { code, label: '出料仓已满', hint: '收取产物，或检查下游传送带与货栈' };
    case 'power': return { code, label: '断电', hint: '建造风机恢复供电' };
    case 'missing': {
      const input: Inventory = t.recipe ? RECIPES[t.recipe].in : { solar_sail: 1 };
      const need = (Object.keys(input) as ItemId[]).map(id => {
        const n = input[id]! - (t.inbuf[id] ?? 0);
        return n > 0 ? ITEMS[id].name + ' ×' + n : '';
      }).filter(Boolean).join('、');
      return { code, label: '缺料', hint: '还缺' + need + (t.type === 'ejector' ? '，可从背包装填' : '，检查上游供料') };
    }
    case 'slow': return { code, label: '供电不足', hint: '以 ' + Math.floor(eff * 100) + '% 速度运行，增建发电设施' };
    case 'running': return { code, label: t.type==='pump'?'抽水中':t.type === 'miner' ? '开采中' : t.type === 'ejector' ? '弹射中' : '生产中', hint: '' };
  }
}
