import {fineEntry} from './beltGrid';
import {extendFine} from './fineStroke';
import {coversDeposit} from './clearance';
import {pitch,snapColumn} from './rings';
import { beltOwner,owner,blocked,offset,wrap } from './layout';
import { MAP_W } from './data';
import { neighbor } from './sim';
import type { Direction, GameState } from './types';

export type Cell = { x:number; y:number };
export type Draft = Cell & { dir:Direction; fine?:boolean; level?:number; rise?:number; feed?:Direction; reroute?:boolean };
const delta = (a:number,b:number) => ((b-a+MAP_W*1.5)%MAP_W)-MAP_W/2;
const equal = (a:Cell,b:Cell) => a.x===b.x && a.y===b.y;

// A fast reverse swipe can skip several samples, even a whole corner.
// Reuse the original cells (including their levels and outlet binding).
export function retraceBelt(path:Draft[],target:Cell) {
  const index=path.findIndex(c=>equal(c,target));
  if(index<0 || index===path.length-1)return;
  path.length=index+1;
  const tip=path[index];
  tip.dir=path[index-1]?.dir??tip.feed??tip.dir;
  return tip;
}

export function extendStroke(path:Draft[], target:Cell, belt:boolean, facing:Direction, state:GameState,height=0) {
  const last=path[path.length-1];
  if(!last || equal(last,target)) return '';
  if(belt&&retraceBelt(path,target))return '';
  if(belt&&last.fine)return extendFine(path,target,state,height);
  // Walk cell boundaries in crossing order, preferring the current axis at a tie.
  const dx=delta(last.x,target.x), dy=target.y-last.y;
  const rings=state.geology?.rings;
  if(target.x%pitch(target.y,rings)) return '未对齐当前纬圈';
  const w=Math.abs(dx)/pitch(last.y,rings), h=Math.abs(dy);
  let x=0,y=0;
  for(let guard=0;guard<384;guard++) {
    const tail=path[path.length-1];
    const diff=(2*x+1)*h-(2*y+1)*w;
    const remaining=delta(tail.x,target.x);
    if(!remaining && tail.y===target.y) break;
    const step=pitch(tail.y,rings);
    const vertical=target.y>tail.y?2:0;
    let dir:Direction=remaining>0?1:3;
    if(tail.y!==target.y && (Math.abs(remaining)<step || diff>0 || (diff===0 && tail.dir%2===0))) {
      const nextY=tail.y+(vertical===2?1:-1);
      if(tail.x%pitch(nextY,rings)) {
        const align=delta(tail.x,snapColumn(tail.x,nextY,rings));
        dir=(remaining||align)>0?1:3;
      } else dir=vertical;
    }
    if(dir%2) x++; else y++;
    const next=neighbor(tail.x,tail.y,dir,rings);
    if(!next) break;
    if(path.length>1 && equal(next,path[path.length-2])) {
      path.pop();
      height=path.at(-1)?.rise??path.at(-1)?.level??0;
      if(belt && path.length>1) path[path.length-1].dir=path[path.length-2].dir;
      continue;
    }
    const small=belt&&fineEntry(state,tail,dir,height);
    if(small){
      const lane=[small,...small.decks??[]].find(b=>(b.level??0)===height);
      if(lane?.dir===(dir+2)%4)return '前方逆向';
      tail.dir=dir;
      return '已接入';
    }
    if(belt && coversDeposit(state._map,'belt',next.x,next.y,1)) return '矿点占用';
    if(path.some(c=>equal(c,next))) return '已有蓝图';
    const existing=(belt?beltOwner:owner)(state,next);
    if(belt&&existing?.type==='belt'&&existing.fine)return '请切换精铺接入';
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
  const spacing=size;
  while(path.length<128) {
    const tail=path[path.length-1],dx=offset(tail.x,t.x)/pitch(tail.y,s.geology?.rings),dy=t.y-tail.y;
    if(Math.max(Math.abs(dx),Math.abs(dy))<spacing) return '';
    const horizontal=Math.abs(dx)>=Math.abs(dy);
    const next={x:wrap(tail.x+(horizontal?spacing*pitch(tail.y,s.geology?.rings)*Math.sign(dx):0)),y:tail.y+(horizontal?0:spacing*Math.sign(dy))};
    next.x=snapColumn(next.x,next.y,s.geology?.rings);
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
