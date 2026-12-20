import {lengthOf} from './beltGrid';
import {DIRS} from './data';
import type {BeltTile,Direction} from './types';

interface Door {side:number; shift:number; short:boolean; height:number}
export interface BeltRun {start:number;length:number;input?:Door;output?:Door}
// From the grid edge to just inside the door. Short docks omit one cell.
export const DOOR_RUN=.85;
export const normalRun:BeltRun={start:0,length:1};
// Deck and cargo use the same centreline. Blend sideways only on the
// approach to the door, leaving turns and side feeds on their original grid.
export function doorTrack(b:BeltTile,from:Direction,p:number,run:BeltRun) {
  const input=p<.5,door=input?run.input:run.output;
  const base=junction(b,from,p);
  if(!door || input && (door.side+2)%4!==from) return base;
  const distance=input?1-p:p;
  const begin=door.short ? .5 : 1;
  const span=door.short ? DOOR_RUN-.5 : DOOR_RUN;
  const u=Math.min(1,Math.max(0,(distance-begin)/span));
  const shift=door.shift*u*u*(3-2*u);
  const slope=door.shift*6*u*(1-u)/span*(input?-1:1);
  if(door.side%2) {base.y+=shift;base.dy+=slope;}
  else {base.x+=shift*(b.pitch??1);base.dx+=slope;}
  const length=Math.hypot(base.dx,base.dy);
  base.dx/=length;base.dy/=length;
  return base;
}

export function junction(b:BeltTile,from:Direction,p:number) {
  const [ax,ay]=DIRS[from], [bx,by]=DIRS[b.dir];
  const t=(p-0.5)*lengthOf(b);
  return {x:b.x+(b.pitch??1)*(t<0 ? -ax*t : bx*t),y:b.y+(t<0 ? -ay*t : by*t),dx:t<0?-ax:bx,dy:t<0?-ay:by};
}

// Grid-space path between shared edge midpoints. Quarter turns meet the straight sections tangentially.
export function track(b: BeltTile, from: Direction, p: number) {
  const [ax, ay] = DIRS[from], [bx, by] = DIRS[b.dir];
  if(p<0 || p>1) return junction(b,from,p);
  const straight = (from + 2) % 4 === b.dir;
  const angle = p * Math.PI / 2;
  const u = straight ? 1 - p : 1 - Math.sin(angle);
  const v = straight ? p : 1 - Math.cos(angle);
  const dx = straight ? bx : -ax * Math.cos(angle) + bx * Math.sin(angle);
  const dy = straight ? by : -ay * Math.cos(angle) + by * Math.sin(angle);
  const half=lengthOf(b)/2;
  return { x: b.x + (b.pitch??1)*(ax * u + bx * v)*half, y: b.y + (ay * u + by * v)*half, dx, dy };
}

// The shortened end of a lane may also be its only bend. Blend both
// halves together so neither the rail nor a moving item jumps at p=.5.
export function lanePoint(b:BeltTile,from:Direction,p:number,run:BeltRun,clipped=false) {
  if(p<0 || p>1) return doorTrack(b,from,p,run);
  const lo=Math.max(0,run.start),hi=Math.min(1,run.start+run.length);
  if(!lo && hi===1) return clipped?junction(b,from,p):track(b,from,p);
  if(clipped || (from+2)%4===b.dir) return doorTrack(b,from,p,run);
  const a=doorTrack(b,from,lo,run),z=doorTrack(b,from,hi,run);
  const t=(p-lo)/(hi-lo),u=1-t;
  const mx=a.dx?z.x:a.x,my=a.dy?z.y:a.y;
  const dx=((mx-a.x)*u+(z.x-mx)*t)/(b.pitch??1),dy=(my-a.y)*u+(z.y-my)*t;
  const norm=Math.hypot(dx,dy)||1;
  return {x:a.x*u*u+2*mx*t*u+z.x*t*t,y:a.y*u*u+2*my*t*u+z.y*t*t,dx:dx/norm,dy:dy/norm};
}
