import {fineAligned,fineDock,fineStep} from './beltGrid';
import {pitch,gridNeighbor} from './rings';
import { blocked,overlaps,span,address,radius,MAX_BELT_LEVEL,hasDockLevel,storageBeltCell,STORAGE_SLOTS } from './layout';
import { reservedDocks, beltStart, installSorter, invalidateLinks } from './logistics';
import { BUILDINGS, ITEMS, RECIPES } from './data';
import { coversDeposit } from './clearance';
import { canPlace, getMap, neighbor, place, unlocked } from './sim';
import type { BuildingId, Direction, GameState, ItemId, RecipeId } from './types';

export type BuildMode = 'precise' | 'batch';
export interface Plan {
  type: BuildingId;
  origin: { x: number; y: number };
  dir: Direction;
  count: number;
  recipe?: RecipeId;
  reuse?:boolean;
  links?:{from:string;to:string}[];

  path?: import('./stroke').Draft[];
}

export function preview(s: GameState, plan: Plan) {
  const { type, origin, dir, count, recipe } = plan;
  const cells:import('./stroke').Draft[] = [{...origin,dir}];
  const reserved=type==='belt'&&s.sorters?.length?reservedDocks(s):undefined;
  const size=s.gridWidth?span(type):1;
  const fine=type==='belt' && !!plan.path?.[0]?.fine;
  if(fine&&!s.kits)return {cells,reason:'当前背包不支持精铺'};
  let reason = '';
  if (!Number.isInteger(count) || count < 1 || count > (plan.path ? 128 : 12)) return { cells, reason: '数量应为 1 至 12' };
  if (recipe && RECIPES[recipe]?.building !== type) reason = '建筑与配方不匹配';
  else if (recipe && !unlocked(s).recipes.has(recipe)) reason = '配方尚未解锁';
  if(plan.path && plan.path.length!==count) return {cells,reason:'蓝图数量不匹配'};
  for (let i = 0; i < count; i++) {
    if(plan.path) cells[i]=plan.path[i];
    const t = cells[i];
    const where=fine?'第 '+(i+1)+' 小格':address(t);
    if(!!t.fine!==fine)return {cells,reason:'请统一传送带格距'};
    if(fine?!fineAligned(t,s.geology?.rings):t.x%pitch(t.y,s.geology?.rings)) reason='未对齐当前纬圈';
    if(type==='belt') {
      if(s.gridWidth && coversDeposit(getMap(s),type,t.x,t.y,1)) reason='矿点占用 · '+where;
      if(reserved?.(t)) reason='接口已有分拣器';
      if(i) {
        const prev=cells[i-1],next=fine?fineStep(prev,prev.dir,s.geology?.rings):gridNeighbor(prev.x,prev.y,prev.dir,s.geology?.rings);
        if(!reason && (!next||next.x!==t.x||next.y!==t.y)) reason='传送带未接上纬圈';
      }
      const level=t.level??0,exit=t.rise??level,prev=cells[i-1];
      if(![level,exit].every(h=>Number.isInteger(h)&&h>=0&&h<=MAX_BELT_LEVEL)||Math.abs(exit-level)>1 ||
         (prev && (prev.rise??prev.level??0)!==level)) reason='坡道高度不连续';
      if(cells.slice(0,i).some(c=>address(c)===address(t))) reason='传送带蓝图重叠';
    }
    const existing=s.tiles[address(t)];
    if(type==='belt' && existing?.type==='belt' && !!existing.fine!==fine)reason='不同格距带段重叠';
    if(type==='belt' && t.feed!==undefined) {
      if(t.dir===(t.feed+2)%4) reason='出口不能回头';
      if(t.level && !Object.values(s.tiles).some(box=>box.type==='storage' && hasDockLevel(box,t.level!) &&
        STORAGE_SLOTS.some(slot=>{
          const dock=t.fine?fineDock(box,t.feed!,slot):storageBeltCell(box,t.feed!,slot,s);
          return dock && address(dock)===address(t);
        }))) reason='该高度没有储存箱出口';
    }
    if(i===0 && plan.reuse) {
      const head=beltStart(s,t);
      if(type!=='belt'||!head||!plan.path || (head.source ? head.dir : undefined)!==t.feed) reason='起点已变化';
      else if(t.dir===(head.dir+2)%4) reason='不能逆向接回原带';
      else if(t.rise!==undefined && t.rise!==t.level) reason='仅新增带段可调高度';
      else if(count===1 && t.dir===head.b.dir) reason='从起点继续拖动';
      continue;
    }
    if(type==='belt' && existing?.type==='belt' && !existing.bridge) {
      const lo=Math.min(t.level??0,t.rise??t.level??0),hi=Math.max(t.level??0,t.rise??t.level??0);
      if([existing,...existing.decks??[]].some(b=>Math.min(b.level??0,b.rise??b.level??0)<=hi && Math.max(b.level??0,b.rise??b.level??0)>=lo)) reason='该高度已有传送带';
      if(!plan.path && i<count-1) {
        const next=neighbor(t.x,t.y,dir,s.geology?.rings);
        if(!next) return {cells,reason:'超出极区边界'};
        cells.push({...next,dir});
      }
      continue;
    }
    if(!reason && !fine && (type==='belt'&&blocked(s,t,size,type,t)||cells.slice(0,i).some(c=>overlaps(t,size,c,size,s.geology?.rings)))) reason='占地冲突 · '+address(t);
    const check = canPlace(s, type, t.x, t.y,t.dir,fine,t.level);
    if (!check.ok && !reason) reason = check.reason + ' · ' + where;
    if (!plan.path && i < count - 1) {
      const next = neighbor(t.x,t.y,dir,s.geology?.rings);
      if (!next) return { cells, reason: '超出极区边界' };
      cells.push({...next,dir});
    }
  }
  const cost = BUILDINGS[type].cost;
  if(s.kits) {
    const added=count-Number(!!plan.reuse);
    const missing=added-(s.kits[type]??0);
    if(missing>0) reason=type==='belt'?'传送带 ×'+added+' · 还缺 '+missing+' 件':'还缺'+BUILDINGS[type].short+' ×'+missing;
    return {cells,reason};
  }
  for (const id of Object.keys(cost) as ItemId[]) {
    const missing = cost[id]! * (count-Number(!!plan.reuse)) - (s.inv[id] ?? 0);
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
    const existing=s.tiles[address(t)];
    if(plan.reuse && t===result.cells[0] && existing?.type==='belt') {
      const lane=beltStart(s,t)!.b;
      lane.dir=t.dir;
      lane.feed=t.feed;
      invalidateLinks(s);
      continue;
    }
    if(plan.type==='belt' && existing?.type==='belt' && !existing.bridge) {
      const layers=[existing,...existing.decks??[],{...t,pitch:pitch(t.y,s.geology?.rings),type:'belt' as const,items:[]}];
      delete existing.decks;
      layers.sort((a,b)=>(a.level??0)-(b.level??0));
      const base=layers.shift()!;
      s.tiles[address(t)]={...base,decks:layers};
      if(s.kits) s.kits.belt!--;
      else for(const id of Object.keys(BUILDINGS.belt.cost) as ItemId[]) s.inv[id]=(s.inv[id]??0)-BUILDINGS.belt.cost[id]!;
      s.stats.placed++;continue;
    }
    const placed=place(s, plan.type, t.x, t.y, { dir: t.dir, fine:t.fine, level:t.level, recipe: plan.recipe,wide:!!s.gridWidth && !!radius(plan.type) });
    if(placed.tile?.type==='belt') {placed.tile.feed=t.feed;placed.tile.level=t.level;placed.tile.rise=t.rise;}
    if(placed.tile?.wide) placed.tile.size=span(placed.tile.type);
  }
  if(!result.reason && !s.kits && plan.type==='belt') for(const f of plan.links??[]) installSorter(s,f.from,f.to);
  return result;
}
