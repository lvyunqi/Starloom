import {DIRS,MAP_H,MAP_W} from './data';
import type {GameState} from './types';

type Cell={x:number;y:number};
export type Rings={north:number;south:number};
const widths=[96,32,16,16,16,8,8,8,8,8];
export const polarRows=40;

// Sparse columns keep the original save addresses. Each coarser meridian
// joins the next band, so north/south links are reversible on common columns.
export function pitch(y:number,rings?:Rings) {
  y=Math.round(y);
  if(!rings) return 1;
  const north=y<MAP_H/2;
  const row=north?y:MAP_H-1-y;
  if(row<0 || row>=(north?rings.north:rings.south)) return 1;
  return widths[row]??(row<19?4:2);
}
export function initRings(s:GameState) {
  if(!s.geology || s.gridWidth!==MAP_W || s.geology.rings) return;
  const rings={north:polarRows,south:polarRows};
  // Keep occupied legacy rows and a buffer for mining fans and sockets.
  for(const t of Object.values(s.tiles)) {
    rings.north=Math.min(rings.north,Math.max(0,t.y-4));
    rings.south=Math.min(rings.south,Math.max(0,MAP_H-1-t.y-4));
  }
  s.geology.rings=rings;
}
export const wrapColumn=(x:number)=>((x%MAP_W)+MAP_W)%MAP_W;
export function snapColumn(x:number,y:number,rings?:Rings) {
  const step=pitch(y,rings);
  return wrapColumn(Math.round(x/step)*step);
}
export function gridNeighbor(x:number,y:number,d:number,rings?:Rings) {
  const [dx,dy]=DIRS[d];
  const row=y+dy;
  if(row<0||row>=MAP_H||x%pitch(row,rings)) return null;
  return {x:wrapColumn(x+dx*pitch(y,rings)),y:row};
}

// Distribute the original deposits over the available columns, keeping each
// balance keyed to its source site, even when an older save mined it already.
export function spreadSites<T extends Cell>(sites:Map<number,T>,rings:Rings) {
  // A dense legacy survey can exceed the new ring capacity. Keep those rows
  // intact before assigning any columns so no deposit overwrites another.
  const counts=new Uint16Array(MAP_H);
  for(const {y} of sites.values()) {
    if(++counts[y]<=MAP_W/pitch(y,rings)) continue;
    if(y<MAP_H/2) rings.north=y;
    else rings.south=MAP_H-1-y;
  }
  const used=new Set<number>();
  const result=new Map<number,number>();
  for(const [key,{x,y}] of sites) {
    const step=pitch(y,rings);
    if(step===1) {used.add(key);result.set(key,key);continue;}
    const cx=snapColumn(x,y,rings);
    for(let i=0;i<MAP_W/step;i++) {
      const nx=wrapColumn(cx+(i%2?1:-1)*Math.ceil(i/2)*step);
      const dest=y*MAP_W+nx;
      if(used.has(dest)) continue;
      used.add(dest);
      result.set(key,dest);
      break;
    }
  }
  return result;
}
