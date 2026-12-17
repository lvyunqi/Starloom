import { beltOwner,owner,blocked,offset,wrap } from './layout';
import { MAP_W } from './data';
import { neighbor } from './sim';
import type { Direction, GameState } from './types';

export type Cell = { x:number; y:number };
export type Draft = Cell & { dir:Direction; level?:number; rise?:number; feed?:Direction; reroute?:boolean };
const delta = (a:number,b:number) => ((b-a+MAP_W*1.5)%MAP_W)-MAP_W/2;
const equal = (a:Cell,b:Cell) => a.x===b.x && a.y===b.y;

export function extendStroke(path:Draft[], target:Cell, belt:boolean, facing:Direction, state:GameState,height=0) {
  const last=path[path.length-1];
  if(!last || equal(last,target)) return '';
  // Walk cell boundaries in crossing order, preferring the current axis at a tie.
  const dx=delta(last.x,target.x), dy=target.y-last.y;
  const w=Math.abs(dx), h=Math.abs(dy);
  let x=0,y=0;
  while(x<w || y<h) {
    const tail=path[path.length-1];
    const diff=(2*x+1)*h-(2*y+1)*w;
    const horizontal=diff<0 || (diff===0 && tail.dir%2===1);
    const dir:Direction=horizontal ? dx>0?1:3 : dy>0?2:0;
    if(horizontal) x++; else y++;
    const next=neighbor(tail.x,tail.y,dir);
    if(!next) break;
    if(path.length>1 && equal(next,path[path.length-2])) {
      path.pop();
      height=path.at(-1)?.rise??path.at(-1)?.level??0;
      if(belt && path.length>1) path[path.length-1].dir=path[path.length-2].dir;
      continue;
    }
    if(path.some(c=>equal(c,next))) return '已有蓝图';
    const existing=(belt?beltOwner:owner)(state,next);
    if(existing && !(belt && existing.type==='belt' && !existing.bridge &&
      ![existing,...existing.decks??[]].some(t=>(t.level??0)===height || (t.rise??t.level??0)===height))) {
      if(belt && existing.type==='belt' && [existing,...existing.decks??[],...existing.bridge?[existing.bridge]:[]]
        .some(b=>(b.level??0)===height && b.dir!==(dir+2)%4)) {
        tail.dir=dir;
        return '已接入';
      }
      return '前方占用';
    }
    if(path.length>=128) return '已达 128 格';
    if(belt) tail.dir=dir;
    path.push({...next,dir:belt?dir:facing,...belt?{level:height}: {}});
  }
  return '';
}

export function extendRow(path:Draft[],t:Cell,facing:Direction,s:GameState,size:number) {
  const pitch=size+(size%2===0?2:1);
  while(path.length<128) {
    const tail=path[path.length-1],dx=offset(tail.x,t.x),dy=t.y-tail.y;
    if(Math.max(Math.abs(dx),Math.abs(dy))<pitch) return '';
    const horizontal=Math.abs(dx)>=Math.abs(dy);
    const next={x:wrap(tail.x+(horizontal?pitch*Math.sign(dx):0)),y:tail.y+(horizontal?0:pitch*Math.sign(dy))};
    if(path.length>1 && equal(next,path[path.length-2])) {path.pop();continue;}
    if(path.some(c=>equal(c,next))||blocked(s,next,size)) return '前方占用';
    path.push({...next,dir:facing});
  }
  return '已达 128 格';
}

export function orient(path:Draft[], index:number|null, facing:Direction) {
  if(index===null) for(const cell of path) cell.dir=facing;
  else if(path[index]) path[index].dir=facing;
}
