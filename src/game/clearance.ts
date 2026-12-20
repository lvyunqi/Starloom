import {MAP_W} from './data';
import {pitch,snapColumn} from './rings';
import type {BuildingId,GeneratedMap} from './types';

// Deposits sit on intersections. Count a point when its visible ore pile
// intersects the base, including the perimeter of an even-sized foundation.
export function coversDeposit(map:GeneratedMap|undefined,type:BuildingId,x:number,y:number,size:number) {
  if(!map) return false;
  if(type==='belt') y=Math.round(y);
  const radius=Math.floor(size/2);
  for(let j=-radius;j<=radius;j++) {
    const step=pitch(y+j,map.rings);
    for(let i=-radius;i<=radius;i++) {
      const column=snapColumn(x+i*step,y+j,map.rings);
      const key=(y+j)*MAP_W+column;
      const ore=map.res[key];
      if(ore && map.amounts?.[key]!==0 && !(type==='well' && ore==='oil')) return true;
    }
  }
  return false;
}
