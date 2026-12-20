import {terrain} from './coast';
import {MAP_W} from './data';
import {randomAt} from './deposits';
import {radius,wrap,type Point} from './layout';
import {snapColumn} from './rings';
import type {GeneratedMap,Tile} from './types';

export type Plant=Point & {k:number;scale:number;spin:number};
const cache=new WeakMap<GeneratedMap,ReturnType<typeof grow>>();
export const cell=(m:GeneratedMap,p:Point)=>Math.round(p.y)*MAP_W+snapColumn(p.x,Math.round(p.y),m.rings);

export function plants(map:GeneratedMap,type:number) {
  const rng=(i:number)=>randomAt(map.seed+17,i),altitude=terrain(map);
  const count=type===2?7400:map.ecology==='abundant'?3800:map.ecology==='frontier'?1150:2250;
  const points:Plant[]=[];
  for(let i=0;i<count;i++){
    const k=100000*type+i*6,local=i<(type===2?2600:240);
    const x=local?24+40*(rng(k)-.5):rng(k)*MAP_W;
    const y=local?67+36*(rng(k+1)-.5):20+rng(k+1)*120;
    if(altitude(x,y)<.032||map.res[cell(map,{x,y})]||Math.hypot(x-24,y-68)<3.7)continue;
    if(type!==2&&rng(k+3)>(.43+.36*Math.sin(x*1.1+y*.75)+.25*Math.sin(y*.7)))continue;
    points.push({x,y,k,scale:(type===2 ? .4 : .57)+rng(k+2)*.73,spin:rng(k+4)*Math.PI*2});
  }
  return points;
}
function grow(m:GeneratedMap) {
  const trees=[plants(m,0),plants(m,1)],byCell=new Map<number,Plant[]>(),byId=new Map<number,Plant>();
  for(const set of trees)for(const p of set){
    const key=cell(m,p);
    if(!byCell.has(key))byCell.set(key,[]);
    byCell.get(key)!.push(p);
    byId.set(p.k,p);
  }
  return {trees,byCell,byId};
}
export function forest(m:GeneratedMap) {
  if(!cache.has(m))cache.set(m,grow(m));
  return cache.get(m)!;
}
export function footprint(t:Tile,visit:(x:number,y:number)=>void) {
  if(t.type==='belt'&&t.fine){visit(wrap(Math.round(t.x)),Math.round(t.y));return;}
  const r=radius(t.type);
  for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++)visit(wrap(t.x+i*(t.pitch??1)),t.y+j);
}
export function validFelled(v:unknown):v is Record<number,true> {
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.entries(v).every(([key,value])=>
    value===true&&/^\d{1,6}$/.test(key)&&+key<=122800&&(+key%100000)%6===0);
}
