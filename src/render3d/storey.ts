import {SPHERE_RADIUS} from '../geo/sphere';
import {STOREY_HEIGHT,BELT_HEIGHT,offset,wrap,type Point} from '../game/layout';

// Visual height is independent of the one-floor logistics reach used by
// existing saves. Labs have a full-height reaction chamber above the ports.
export const LAB_HEIGHT=31;
export function floorAltitude(t:{type?:string},storey=0){
  return storey*(t.type==='lab'?LAB_HEIGHT:t.type==='belt'?BELT_HEIGHT:STOREY_HEIGHT);
}

// The projected grid expands with altitude. A rigid tower does not.
// Pull auxiliary endpoints back towards the tower axis on upper floors.
export function floorPort(t:Point & {type?:string},p:Point,storey=0) {
  if(t.type!=='lab'||!storey)return p;
  const k=SPHERE_RADIUS/(SPHERE_RADIUS+floorAltitude(t,storey));
  return {x:wrap(t.x+offset(t.x,p.x)*k),y:t.y+(p.y-t.y)*k};
}
