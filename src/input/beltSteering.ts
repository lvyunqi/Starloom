import {fineStep,lengthOf,UNIT} from '../game/beltGrid';
import {DIRS} from '../game/data';
import {address,offset,portPad} from '../game/layout';
import {pitch,snapColumn} from '../game/rings';
import type {Cell,Draft} from '../game/stroke';
import type {Dock,GameState} from '../game/types';

export function sameDock(a?:Dock,b?:Dock) {
  return !!a&&!!b&&a.t===b.t&&a.storey===b.storey&&a.port.side===b.port.side&&a.port.slot===b.port.slot;
}

// Keep a swipe across a building face on its first free row. At oblique
// camera angles the ray through a raised pad can land several cells behind it.
export function outletSwipe(home:Dock,head:Draft,p:Cell,initial:boolean,pad?:Dock,raised?:Cell|null,pressed?:Dock) {
  const {side,slot}=home.port;
  const [fx,fy]=DIRS[side];
  const stride=home.t.pitch??1;
  const dx=offset(home.t.x,p.x)/stride,dy=p.y-home.t.y;
  // Slots increase with world x on both north/south, world y on east/west.
  const outward=fx*dx+fy*dy,across=fx?dy:dx;
  const other=pad&&pad.t!==home.t;
  const adjacent=other&&pad.t.type==='storage'&&pad.port.side===side&&pad.storey===home.storey&&
    (fx?pad.t.x===home.t.x:pad.t.y===home.t.y);
  // Sliding over a second socket previews a slot change. If the stroke
  // continues sideways past the face, keep the socket where it began.
  const origin=pressed?.t===home.t&&pressed.port.side===side&&pressed.storey===home.storey?pressed:home;
  // Along a bank of doors, measure transverse motion on the raised markers'
  // plane. The hit radius of a perpendicular pad can overlap this row.
  if(raised && home.t.type==='storage' && home.t.wide && (head.fine||initial&&!head.reroute)){
    const lip=portPad(home.t,side,slot);
    const normal=fx?offset(lip.x,raised.x)/stride:raised.y-lip.y;
    const lane=fx?raised.y-home.t.y:offset(home.t.x,raised.x)/stride;
    if(Math.abs(normal)<=UNIT*.6 && Math.abs(lane)<=3 &&
       (head.fine||Math.abs(lane)>.65||adjacent)){
      const point=fx?{x:home.t.x+fx*stride,y:raised.y}:{x:raised.x,y:home.t.y+fy};
      return {turn:head.fine?undefined:origin,point,skipPad:!adjacent};
    }
  }
  const turn=initial&&!head.fine&&!head.reroute&&home.t.type==='storage'&&home.t.wide&&
    (adjacent||!other&&outward>=.91&&outward<1.5&&Math.abs(across-(slot-1)*.5)>=.2);
  const behind=fx*offset(head.x,p.x)+fy*(p.y-head.y)<0;
  const clamp=!other&&(head.fine||!initial)&&behind&&outward>=0&&Math.abs(across)<=(home.t.size??2)/2+.5;
  return {turn:turn?origin:undefined,point:clamp?(fx?{...p,x:head.x}:{...p,y:head.y}):p,skipPad:false};
}

// Resolve intent before the stroke can mutate a turn or claim a junction.
// Measure the original unrounded pointer, not the already snapped cell.
export class BeltSteering {
  private last:Cell={x:0,y:0};
  private across=0;
  private axis=-1;
  begin(p:Cell){this.last=p;this.across=0;this.axis=-1;}
  // On a reverse swipe, tolerate a small sideways miss without starting
  // a second parallel run. Never project past the last bend.
  retreat(s:GameState,path:Draft[],p:Cell,goal:Cell) {
    const prev=path.at(-2);
    if(!prev)return goal;
    const tail=path.at(-1)!,step=pitch(tail.y,s.geology?.rings),unit=lengthOf(tail);
    const [x,y]=DIRS[prev.dir];
    const dx=offset(tail.x,p.x)/step,dy=p.y-tail.y;
    const back=-(x*dx+y*dy),miss=Math.abs(y*dx+x*dy);
    if(back<.5*unit||miss>(tail.fine?1.1:.72)*unit||miss>back)return goal;
    const along=x*offset(this.last.x,p.x)/step+y*(p.y-this.last.y);
    const cross=Math.abs(y*offset(this.last.x,p.x)/step+x*(p.y-this.last.y));
    if(along>=0||cross> -along)return goal;
    for(let i=path.length-2;i>=0&&path[i].dir===prev.dir;i--){
      if(x?path[i].x===goal.x:path[i].y===goal.y)return path[i];
    }
    return goal;
  }
  guide(s:GameState,path:Draft[],p:Cell,goal:Cell,height:number):Cell{
    const tail=path.at(-1)!;
    const prev=path.at(-2),rings=s.geology?.rings;
    const unit=lengthOf(tail),stride=pitch(tail.y,rings);
    const dx=offset(this.last.x,p.x)/stride/unit,dy=(p.y-this.last.y)/unit;
    this.last=p;
    const x=offset(tail.x,p.x)/stride/unit,y=(p.y-tail.y)/unit;
    if(!prev&&!tail.reroute&&Math.max(Math.abs(x),Math.abs(y))<.55)return tail;
    const axis=prev?prev.dir%2:Math.abs(x)>Math.abs(y)?1:0;
    if(axis!==this.axis){this.across=0;this.axis=axis;}
    const lateral=axis?y:x,cross=axis?dy:dx,forward=Math.abs(axis?dx:dy);
    // A glancing swipe costs lateral intent, independent of event frequency.
    const intent=this.across+cross;
    this.across=Math.sign(intent)*Math.max(0,Math.abs(intent)-forward*.68);
    if(Math.abs(lateral)<.28)this.across=0;
    if(Math.abs(lateral)<.5)return goal;
    const straight=axis?{x:goal.x,y:tail.y}:{x:tail.x,y:goal.y};
    if(!tail.fine&&straight.x%pitch(straight.y,rings))straight.x=snapColumn(straight.x,straight.y,rings);
    const side=axis?(lateral>0?2:0):(lateral>0?1:3);
    const candidate=fineStep(straight,side,rings,unit);
    const b=candidate&&s.tiles[address(candidate)];
    const near=b?.type==='belt'&&[b,...b.decks??[]].some(t=>(t.level??0)===height);
    const distance=Math.abs(lateral);
    const turning=this.across*Math.sign(lateral);
    // At a parallel neighbour require a positive turn into its centreline,
    // or an unmistakable swipe across it. Leave ordinary turns responsive.
    if(near) {
      if(distance<.88 || distance<1.34&&turning<.45)return straight;
    } else if(distance<.7||distance<1&&forward>Math.abs(cross))return straight;
    return goal;
  }
}
