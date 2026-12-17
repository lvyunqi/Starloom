import { BUILDINGS, ITEMS, RECIPES } from './data';
import { canPlace, neighbor, place, unlocked } from './sim';
import type { BuildingId, Direction, GameState, ItemId, RecipeId } from './types';

export type BuildMode = 'direct' | 'precise' | 'batch';
export interface Plan {
  type: BuildingId;
  origin: { x: number; y: number };
  dir: Direction;
  count: number;
  recipe?: RecipeId;
}

export function preview(s: GameState, plan: Plan) {
  const { type, origin, dir, count, recipe } = plan;
  const cells = [origin];
  let reason = '';
  if (!Number.isInteger(count) || count < 1 || count > 12) return { cells, reason: '数量应为 1 至 12' };
  if (recipe && RECIPES[recipe]?.building !== type) reason = '建筑与配方不匹配';
  else if (recipe && !unlocked(s).recipes.has(recipe)) reason = '配方尚未解锁';
  for (let i = 0; i < count; i++) {
    const t = cells[i];
    const check = canPlace(s, type, t.x, t.y);
    if (!check.ok && !reason) reason = check.reason + ' · ' + t.x + ',' + t.y;
    if (i < count - 1) {
      const next = neighbor(t.x, t.y, dir);
      if (!next) return { cells, reason: '超出极区边界' };
      cells.push(next);
    }
  }
  const cost = BUILDINGS[type].cost;
  for (const id of Object.keys(cost) as ItemId[]) {
    const missing = cost[id]! * count - (s.inv[id] ?? 0);
    if (missing > 0) return { cells, reason: '还缺' + ITEMS[id].name + ' ×' + missing };
  }
  return { cells, reason };
}

export function buildLine(s: GameState, plan: Plan) {
  const result = preview(s, plan);
  if (!result.reason) for (const t of result.cells) {
    place(s, plan.type, t.x, t.y, { dir: plan.dir, recipe: plan.recipe });
  }
  return result;
}
