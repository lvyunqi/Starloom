import { footprint,owner,address,radius } from './layout';
import { installSorter } from './logistics';
import { BUILDINGS, MAP_H, ITEMS, RECIPES } from './data';
import { canPlace, neighbor, place, unlocked } from './sim';
import type { BuildingId, Direction, GameState, ItemId, RecipeId } from './types';

export type BuildMode = 'precise' | 'batch';
export interface Plan {
  type: BuildingId;
  origin: { x: number; y: number };
  dir: Direction;
  count: number;
  recipe?: RecipeId;
  links?:{from:string;to:string}[];
  path?: {x:number;y:number;dir:Direction}[];
}

export function preview(s: GameState, plan: Plan) {
  const { type, origin, dir, count, recipe } = plan;
  const cells = [{...origin,dir}];
  const reserved=new Set<string>();
  const r=s.gridWidth?radius(type):0;
  let reason = '';
  if (!Number.isInteger(count) || count < 1 || count > (plan.path ? 128 : 12)) return { cells, reason: '数量应为 1 至 12' };
  if (recipe && RECIPES[recipe]?.building !== type) reason = '建筑与配方不匹配';
  else if (recipe && !unlocked(s).recipes.has(recipe)) reason = '配方尚未解锁';
  for (let i = 0; i < count; i++) {
    if(plan.path) cells[i]=plan.path[i];
    const t = cells[i];
    for(const p of footprint(t,r)) {
      if(!reason && (reserved.has(address(p)) || owner(s,p) || p.y<0 || p.y>=MAP_H)) reason='占地冲突 · '+address(p);
      reserved.add(address(p));
    }
    const check = canPlace(s, type, t.x, t.y,t.dir);
    if (!check.ok && !reason) reason = check.reason + ' · ' + t.x + ',' + t.y;
    if (!plan.path && i < count - 1) {
      const next = neighbor(t.x, t.y, dir);
      if (!next) return { cells, reason: '超出极区边界' };
      cells.push({...next,dir});
    }
  }
  const cost = BUILDINGS[type].cost;
  for (const id of Object.keys(cost) as ItemId[]) {
    const missing = cost[id]! * count - (s.inv[id] ?? 0);
    if (missing > 0) return { cells, reason: '还缺' + ITEMS[id].name + ' ×' + missing };
  }
  if(!reason && plan.links?.length && type==='belt') {
    const temp={...s,tiles:{...s.tiles},inv:{...s.inv},sorters:[...s.sorters??[]]};
    for(const c of cells) temp.tiles[address(c)]={...c,type:'belt',items:[]};
    for(const id of Object.keys(cost) as ItemId[]) temp.inv[id]=(s.inv[id]??0)-cost[id]!*count;
    for(const f of plan.links) {
      const check=installSorter(temp,f.from,f.to);
      if(!check.ok) { reason=check.reason!; break; }
    }
  }
  return { cells, reason };
}

export function buildLine(s: GameState, plan: Plan) {
  const result = preview(s, plan);
  if (!result.reason) for (const t of result.cells) {
    place(s, plan.type, t.x, t.y, { dir: t.dir, recipe: plan.recipe,wide:!!s.gridWidth && !!radius(plan.type) });
  }
  if(!result.reason && plan.type==='belt') for(const f of plan.links??[]) installSorter(s,f.from,f.to);
  return result;
}
