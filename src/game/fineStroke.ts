import {coversDeposit} from './clearance';
import {DIVISIONS,UNIT,fineAligned,fineBlocked,fineStep,joinLegacy} from './beltGrid';
import {offset,address} from './layout';
import {pitch,wrapColumn} from './rings';
import type {GameState,Direction} from './types';
import type {Draft,Cell} from './stroke';

// Choose the grid axis most closely aligned to the swipe in the current view.
export function nudgeAxis(o:Cell,east:Cell,south:Cell,axis:'x'|'y'){
  const alignment=(p:Cell)=>(p[axis]-o[axis])/(Math.hypot(p.x-o.x,p.y-o.y)||1);
  const x=alignment(east),y=alignment(south);
  return Math.abs(x)>Math.abs(y)?{x:Math.sign(x),y:0}:{x:0,y:Math.sign(y)};
}

// Resample ordinary blueprints at the fine pitch on the first detent. Work
// from the untouched stroke on every event to avoid cumulative rounding.
export function shiftBelt(path:Draft[],axis:Cell,steps:number,s:GameState):Draft[]|null{
  if(!steps)return path;
  const rings=s.geology?.rings,result:Draft[]=[];
  for(const [i,c] of path.entries()){
    const parts=c.fine||i===path.length-1?1:DIVISIONS;
    if(result.length+parts>128)return null;
    let p:Cell=c;
    for(let j=0;j<parts;j++){
      const y=p.y+axis.y*steps*UNIT;
      const x=wrapColumn(p.x+axis.x*steps*UNIT*pitch(y,rings));
      if(!fineAligned({x,y},rings))return null;
      const t:Draft={x,y,dir:c.dir,level:c.level,fine:true};
      if(j===parts-1)t.rise=c.rise;
      result.push(t);
      if(j<parts-1){
        const next=fineStep(p,c.dir,rings);
        if(!next)return null;
        p=next;
      }
    }
  }
  return result;
}

// Keep a straight run locked through small finger drift. Undo only when crossing
// the preceding point. End a side feed at the existing deck, never overwrite it.
export function extendFine(path:Draft[],target:Cell,s:GameState,height:number) {
  const rings=s.geology?.rings;
  if(!fineAligned(target,rings))return '未对齐当前纬圈';
  const first=path.at(-1)!;
  const horizontal=Math.abs(offset(first.x,target.x))/pitch(first.y,rings);
  const vertical=Math.abs(target.y-first.y);
  const preferX=horizontal===vertical?first.dir%2===1:horizontal>vertical;
  for(let i=0;i<128;i++){
    const tail=path.at(-1)!;
    const x=offset(tail.x,target.x),y=target.y-tail.y;
    if(!x&&!y)return '';
    if(x&&!y&&Math.abs(x)<UNIT*pitch(tail.y,rings))return '未对齐当前纬圈';
    let d:Direction=x&&(!y||preferX)?(x>0?1:3):y>0?2:0;
    let q=fineStep(tail,d,rings);
    if(!q&&x&&y){
      d=d%2?(y>0?2:0):(x>0?1:3);
      q=fineStep(tail,d,rings);
    }
    if(!q)return '未对齐当前纬圈';
    if(path.length>1&&address(q)===address(path.at(-2)!)){
      path.pop();
      const end=path.at(-1)!;
      height=end.rise??end.level??0;
      end.dir=path.at(-2)?.dir??end.feed??end.dir;
      continue;
    }
    if(path.length>=128)return '已达 128 小格';
    if(path.some(c=>address(c)===address(q)))return '已有蓝图';
    const other=s.tiles[address(q)];
    if(other?.type==='belt'){
      const lane=[other,...other.decks??[]].find(b=>(b.level??0)===height);
      if(lane){
        if(!lane.fine||lane.dir===(d+2)%4)return '前方占用';
        tail.dir=d;
        return '已接入';
      }
    }
    const merge=joinLegacy(s,tail,d,height);
    if(merge){
      const lane=[merge,...merge.decks??[]].find(b=>(b.level??0)===height);
      if(lane?.dir===(d+2)%4)return '前方逆向';
      tail.dir=d;
      return '已接入';
    }
    if(fineBlocked(s,q,height))return '前方占用';
    if(coversDeposit(s._map,'belt',q.x,q.y,1))return '矿点占用';
    tail.dir=d;
    path.push({...q,dir:d,fine:true,level:height});
  }
  return '已达 128 小格';
}
