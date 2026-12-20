import {lengthOf} from './beltGrid';
import {forgetGroundPlan,groundPiles} from './groundDrops';
import {dirToUV,tileBasis,tilePoint,SPHERE_RADIUS} from '../geo/sphere';
import {ITEMS,MAP_H,MAP_W} from './data';
import {isKit,stow,take,type CargoId} from './inventory';
import {BELT_HEIGHT,STOREY_HEIGHT,type Point} from './layout';
import {paths} from './logistics';
import {gravity,orbitalProfile,orbitPoint,stowParcel,releaseParcel,type Orbit} from './orbit';
import type {BeltTile,GameState,Inventory,ItemId} from './types';

export interface Drop extends Point {id:CargoId;count:number;alt:number;vy:number;ready:number}
export const PICKUP_RANGE=16;
export function validDrops(list:unknown):list is Drop[] {
  return Array.isArray(list)&&list.every((d:Drop)=>d&&typeof d.id==='string'&&(isKit(d.id)||Object.hasOwn(ITEMS,d.id))&&
    Number.isSafeInteger(d.count)&&d.count>0&&[d.x,d.y,d.alt,d.vy,d.ready].every(Number.isFinite)&&
    Math.abs(d.x)<=MAP_W+1&&Math.abs(d.y)<=MAP_H+1&&d.alt>=0&&d.vy<=10&&d.ready>=0);
}

export function distance(a:Point,b:Point,alt=0,height=0) {
  const p=tilePoint(MAP_W-1-a.x,a.y,alt),q=tilePoint(MAP_W-1-b.x,b.y,height);
  return Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
}

// Project a tangent displacement back onto the sphere, including pole crossings.
export function offset(p:Point,heading:number,metres:number) {
  const {east,north,up}=tileBasis(MAP_W-1-p.x,p.y);
  const along=metres*Math.cos(heading),across=metres*Math.sin(heading);
  const v=up.map((n,i)=>n*SPHERE_RADIUS+east[i]*across+north[i]*along);
  const uv=dirToUV(v[0],v[1],v[2]);
  return {x:(1-uv.u)*MAP_W-.5,y:uv.v*MAP_H-.5};
}
// Legacy quarter credits used to buy one fine cell each. Preserve that
// number of placements once, even if the player's bag is already full.
export function restoreBeltRemainder(s:GameState,p:Point) {
  const n=s.beltQuarters;
  delete s.beltQuarters;
  if(n)spill(s,'belt',n-stow(s,'belt',n),p);
}

export function spill(s:GameState,id:CargoId,count:number,p:Point,alt=2) {
  if(count<=0)return;
  const list=s.drops??=[];
  // Search only the latest handful of stacks so large belt removals stay linear.
  for(let i=list.length-1;i>=Math.max(0,list.length-24);i--){
    const d=list[i];
    if(d.id===id&&d.x===p.x&&d.y===p.y&&d.alt===alt&&d.ready===s.time+1.2&&Number.isSafeInteger(d.count+count)){
      d.count+=count;
      return;
    }
  }
  list.push({id,count,x:p.x,y:p.y,alt,vy:0,ready:s.time+1.2});
}
export function spillBin(s:GameState,p:Point,bin:Inventory,layer:number) {
  let i=0;
  for(const [id,n] of Object.entries(bin))if(n)
    spill(s,id as ItemId,n,offset(p,i++*2.4,6),layer*STOREY_HEIGHT+3);
}
export function spillBelt(s:GameState,b:BeltTile) {
  const h=b.level??(b.elevated?1:0);
  for(const item of b.items){
    const p=offset(b,-b.dir*Math.PI/2,(item.p-.5)*10*lengthOf(b));
    spill(s,item.id,1,p,2+BELT_HEIGHT*(h+((b.rise??h)-h)*item.p));
  }
}
export function discard(s:GameState,id:CargoId,count:number,p:Point,alt:number,heading:number,orbit?:Orbit|null){
  if(orbit)return releaseParcel(s,orbit,id,count);
  if((!isKit(id)&&!Object.hasOwn(ITEMS,id))||count>100||!take(s,id,count))return false;
  spill(s,id,count,offset(p,heading,29),alt+4);
  return true;
}
export function fall(s:GameState,dt:number) {
  const list=s.drops;
  if(!list?.length)return;
  const piles=groundPiles(list);
  for(const d of list){
    if(!d.alt){piles.add(d);continue;}
    // Accelerate settling near the ground so cargo clears the dismantled deck quickly.
    d.vy-=gravity(d.alt)*(1+44*Math.exp(-d.alt/40))*dt;
    d.alt=Math.max(0,d.alt+d.vy*dt);
    if(!d.alt){d.vy=0;piles.add(d);}
  }
  piles.advance(list,dt,s.time);
}
export function collect(s:GameState,p:Point,alt:number,orbit?:Orbit|null) {
  let total=0;
  const list=s.drops??[];
  for(let i=list.length-1;i>=0;i--){
    const d=list[i];
    if(s.time<d.ready||Math.abs(p.y-d.y)>1.5||Math.abs(d.alt-alt)>PICKUP_RANGE||distance(p,d,alt,d.alt)>PICKUP_RANGE)continue;
    const n=stow(s,d.id,d.count);
    total+=n;
    if(!(d.count-=n)){
      list.splice(i,1);
      forgetGroundPlan(list);
    }
  }
  if(s.parcels?.length){
    const profile=orbitalProfile(s);
    if(!orbit&&Math.abs(alt-profile.altitude)>PICKUP_RANGE)return total;
    const here=orbit?orbitPoint(orbit,s.time,profile):tilePoint(MAP_W-1-p.x,p.y,alt);
    for(let i=s.parcels.length-1;i>=0;i--){
      const pos=orbitPoint(s.parcels[i],s.time,profile);
      if(Math.hypot(pos[0]-here[0],pos[1]-here[1],pos[2]-here[2])<=PICKUP_RANGE)
        total+=stowParcel(s,i);
    }
  }
  return total;
}
export function cargoCounts(s:GameState) {
  const moving:Partial<Record<CargoId,number>>={},loose:typeof moving={};
  for(const tile of Object.values(s.tiles))if(tile.type==='belt')
    for(const b of paths(tile))for(const {id} of b.items)moving[id]=(moving[id]??0)+1;
  for(const a of s.sorters??[])if(a.cargo)moving[a.cargo.id]=(moving[a.cargo.id]??0)+1;
  for(const list of [s.drops,s.parcels])for(const d of list??[])loose[d.id]=(loose[d.id]??0)+(d.count??1);
  return {moving,loose};
}
