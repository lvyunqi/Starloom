import { harvest } from './mining';
import {powerReport} from './powerGrid';
import { getMap, canResearch } from './sim';
import type { GameState, ItemId, MachineTile } from './types';

export function factoryGuide(s: GameState): string | null {
  const m = s.milestones;
  if (m?.circuitStored || s.done.includes('matrix_lab') && !m) return null;
  const machines = Object.values(s.tiles).filter((t): t is MachineTile => 'inbuf' in t&&'recipe' in t);
  const hasOre = (id: ItemId) => machines.some(t => t.type === 'miner' && harvest(getMap(s),t).ore === id);
  const hasRecipe = (id: string) => machines.some(t => t.recipe === id);
  if (m?.circuit) return '首块电路板已完成 · 将装配机接到储存箱';
  if(machines.length){
    const grid=powerReport(s);
    if(machines.some(t=>!grid.byTile.get(t)?.supply))return '在设备中心 3 格内建风机，或用电线杆接入电网';
  }
  if (!m?.ironStored && (m || !s.done.includes('assembly'))) {
    if (m?.iron) return '首块铁锭已完成 · 用分拣器从熔炉出料，送入储存箱';
    if (!hasOre('iron_ore')) return '在铁矿边缘建采矿机，扇区向内、出口向外';
    if (!hasRecipe('smelt_iron')) return '从采矿机出口向外铺带，在带旁建铁锭熔炉';
    return '首块铁锭 · 分拣器从铁矿带拖向熔炉';
  }
  if (!s.done.includes('assembly')) {
    if (s.active?.id === 'assembly') return '自动装配研究中 · 开采橙色铜矿，熔炼铜锭';
    return '科技 › 自动装配 · ' + (canResearch(s, 'assembly').reason || '消耗 18 铁锭和 10 铜锭');
  }
  if (!hasOre('iron_ore') || !hasRecipe('smelt_iron')) return '电路板供料 · 铁矿 → 熔炉（铁锭）';
  if (!hasOre('copper_ore')) return '在铜矿边缘建第二台采矿机';
  if (!hasRecipe('smelt_copper')) return '在铜矿机旁建熔炉，切换到铜锭配方';
  if (!hasRecipe('circuit')) return '建装配机，选择电路板配方';
  return '两条产线接入装配机 · 每块电路板需 2 铁锭和 1 铜锭';
}
