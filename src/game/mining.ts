import {pitch,snapColumn} from './rings';
import { DIRS, MAP_W, MAP_H } from './data';
import type { Direction, GameState, GeneratedMap, ItemId } from './types';

type Head = {x:number; y:number; facing?:Direction;type?:string};
const cache = new WeakMap<GeneratedMap, Map<number, ReturnType<typeof scan>>>();
function scan(map:GeneratedMap, t:Head) {
  if(t.type==='well'){
    const i=t.y*MAP_W+t.x,oil=map.res[i]==='oil';
    const depleted=oil&&map.amounts?.[i]===0;
    const ore:ItemId|null=oil&&!depleted?'oil':null;
    return {ore,cells:ore?[{x:t.x,y:t.y}]:[],depleted,rate:ore?1:0};
  }
  const [dx,dy] = DIRS[t.facing ?? 1];
  const cells: { x:number; y:number }[] = [];
  let depleted=false;
  let ore: ItemId | null = null;
  for (let depth=0;depth<=2;depth++) {
    for (const side of [0,-1,1]) {
      if (Math.abs(side)>depth) continue;
      const x=snapColumn(t.x-(dx*depth+dy*side)*pitch(t.y,map.rings),t.y-dy*depth+dx*side,map.rings);
      if(cells.some(c=>c.x===x && c.y===t.y-dy*depth+dx*side)) continue;
      const y=t.y-dy*depth+dx*side;
      if (y<0 || y>=MAP_H) continue;
      const id=map.res[y*MAP_W+x];
      if (!id || id==='oil' || (ore && ore!==id)) continue;
      if(map.amounts?.[y*MAP_W+x]===0) {depleted=true;continue;}
      ore=id;
      cells.push({x,y});
    }
  }
  return {ore,cells,depleted,rate:Math.min(4,cells.length)};
}
export function harvest(map:GeneratedMap,t:Head) {
  let rows=cache.get(map);
  if(!rows) { rows=new Map(); cache.set(map,rows); }
  const key=(t.x+t.y*MAP_W)*5+(t.type==='well'?4:t.facing ?? 1);
  if(!rows.has(key)) rows.set(key,scan(map,t));
  return rows.get(key)!;
}

export function extract(s:GameState,map:GeneratedMap,t:Head,id:ItemId) {
  const h=harvest(map,t);
  if(h.ore!==id || !h.cells.length) return false;
  const {x,y}=h.cells[0];
  return extractAt(s,map,x,y,id);
}

export function extractAt(s:GameState,map:GeneratedMap,x:number,y:number,id:ItemId) {
  const i=y*MAP_W+x;
  if(map.res[i]!==id)return false;
  if(!map.amounts || map.amounts[i]===undefined) return true;
  if(map.amounts[i]<=0) return false;
  const spent=s.geology!.spent;
  const key=map.sourceSites?.[i]??i;
  spent[key]=(spent[key]??0)+1;
  map.resourceTotals![id]!--;
  if(--map.amounts[i]===0) {
    map.depleted=(map.depleted??0)+1;
    cache.delete(map);
  }
  return true;
}
