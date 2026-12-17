import { DIRS, MAP_W, MAP_H } from './data';
import type { Direction, GeneratedMap, ItemId } from './types';

type Head = {x:number; y:number; facing?:Direction};
const cache = new WeakMap<GeneratedMap, Map<number, ReturnType<typeof scan>>>();
function scan(map:GeneratedMap, t:Head) {
  const [dx,dy] = DIRS[t.facing ?? 1];
  const cells: { x:number; y:number }[] = [];
  let ore: ItemId | null = null;
  for (let depth=0;depth<=3;depth++) {
    for (const side of [0,-1,1,-2,2]) {
      if (Math.abs(side)>depth) continue;
      const x=(t.x-dx*depth-dy*side+MAP_W)%MAP_W;
      const y=t.y-dy*depth+dx*side;
      if (y<0 || y>=MAP_H) continue;
      const id=map.res[y*MAP_W+x];
      if (!id || (ore && ore!==id)) continue;
      ore=id;
      cells.push({x,y});
    }
  }
  return {ore,cells,rate:Math.min(4,cells.length)};
}
export function harvest(map:GeneratedMap,t:Head) {
  let rows=cache.get(map);
  if(!rows) { rows=new Map(); cache.set(map,rows); }
  const key=(t.x+t.y*MAP_W)*4+(t.facing ?? 1);
  if(!rows.has(key)) rows.set(key,scan(map,t));
  return rows.get(key)!;
}
