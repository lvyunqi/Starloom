import type {GeneratedMap,ItemId} from './types';
import {gridNeighbor} from './rings';

export interface MineralField {type:ItemId;x:number;y:number;cells:number[]}
/** Connected seams are grouped only when terrain changes, never every render frame. */
export function mineralFields(map:GeneratedMap):MineralField[]{
  const seen=new Set<number>(),result:MineralField[]=[];
  for(let first=0;first<map.res.length;first++){
    const type=map.res[first];if(!type||seen.has(first))continue;
    const cells=[first];seen.add(first);
    for(let i=0;i<cells.length;i++){
      const k=cells[i],x=k%map.W,y=Math.floor(k/map.W);
      for(let d=0;d<4;d++){
        const p=gridNeighbor(x,y,d,map.rings);if(!p)continue;
        const key=p.y*map.W+p.x;
        if(seen.has(key)||map.res[key]!==type)continue;
        seen.add(key);cells.push(key);
      }
    }
    // Use an existing cell nearest the centroid. Unwrap the longitude seam.
    const origin=first%map.W,dx=(x:number)=>((x-origin+map.W*1.5)%map.W)-map.W/2;
    const cx=cells.reduce((n,k)=>n+dx(k%map.W),0)/cells.length;
    const cy=cells.reduce((n,k)=>n+Math.floor(k/map.W),0)/cells.length;
    const center=cells.reduce((a,b)=>Math.hypot(dx(a%map.W)-cx,Math.floor(a/map.W)-cy)<Math.hypot(dx(b%map.W)-cx,Math.floor(b/map.W)-cy)?a:b);
    result.push({type,cells,x:center%map.W,y:Math.floor(center/map.W)});
  }
  return result;
}
export function remaining(map:GeneratedMap,field:MineralField){
  return field.cells.reduce((n,k)=>n+(map.amounts?.[k]??0),0);
}
