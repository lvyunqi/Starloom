import {fineStep,lengthOf} from '../game/beltGrid';
import {address,offset} from '../game/layout';
import {pitch,snapColumn} from '../game/rings';
import type {Cell,Draft} from '../game/stroke';
import type {GameState} from '../game/types';

// Resolve intent before the stroke can mutate a turn or claim a junction.
// Measure the original unrounded pointer, not the already snapped cell.
export class BeltSteering {
  private last:Cell={x:0,y:0};
  private across=0;
  private axis=-1;
  begin(p:Cell){this.last=p;this.across=0;this.axis=-1;}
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
