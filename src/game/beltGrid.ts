import {DIRS,MAP_H,MAP_W} from './data';
import {pitch,snapColumn,wrapColumn,type Rings} from './rings';
import type {GameState} from './types';
import type {Cell} from './stroke';

export const DIVISIONS=4;
export const UNIT=1/DIVISIONS;
export const lengthOf=(b:{fine?:boolean})=>b.fine?UNIT:1;
export const beltCost=(s:GameState,count:number)=>Math.ceil((count-(s.beltQuarters??0))/DIVISIONS);
export function spendQuarter(s:GameState) {
  if(!s.beltQuarters) {
    s.kits!.belt!--;
    s.beltQuarters=DIVISIONS;
  }
  s.beltQuarters--;
}
export function refundQuarter(s:GameState) {
  s.beltQuarters=(s.beltQuarters??0)+1;
  if(s.beltQuarters===DIVISIONS) {
    s.kits!.belt=(s.kits!.belt??0)+1;
    s.beltQuarters=0;
  }
}
const dx=(a:number,b:number)=>wrapColumn(b-a+MAP_W/2)-MAP_W/2;
const key=(p:Cell)=>p.x+','+p.y;
export function snapLane(p:Cell,rings?:Rings,fine=false){
  const unit=fine?UNIT:1;
  const y=Math.round(p.y/unit)*unit,k=pitch(y,rings)*unit;
  return {x:wrapColumn(Math.round(p.x/k)*k),y};
}
export function fineAligned(p:Cell,rings?:Rings) {
  return p.x>=0&&p.x<MAP_W&&p.y>=0&&p.y<=MAP_H-1&&
    Number.isInteger(p.x*DIVISIONS/pitch(p.y,rings))&&Number.isInteger(p.y*DIVISIONS);
}
export function fineStep(p:Cell,d:number,rings?:Rings,step=UNIT) {
  const [x,y]=DIRS[d];
  const q={x:wrapColumn(p.x+x*step*pitch(p.y,rings)),y:p.y+y*step};
  return fineAligned(q,rings)?q:null;
}
export function fineDock(box:Cell & {pitch?:number},side:number,slot:number) {
  const [x,y]=DIRS[side],cross=(slot-1)*.5;
  return {x:wrapColumn(box.x+(box.pitch??1)*(x+Math.abs(y)*cross)),y:box.y+y+Math.abs(x)*cross};
}

// Search the nearby integral foundations, keeping the first line outside the casing free.
export function fineBlocked(s:GameState,p:Cell,level=0) {
  const rings=s.geology?.rings;
  if(!fineAligned(p,rings))return true;
  // A half-step may connect a loose end but must not splice a new
  // lane into an existing through connection.
  for(const axis of [0,1]){
    const a=joinLegacy(s,p,axis,level),b=joinLegacy(s,p,axis+2,level);
    if(a&&b&&([a,...a.decks??[]].some(t=>t.dir===axis+2&&(t.rise??t.level??0)===level)||
              [b,...b.decks??[]].some(t=>t.dir===axis&&(t.rise??t.level??0)===level)))return true;
  }
  const row=Math.round(p.y);
  for(let j=-2;j<=2;j++) {
    const y=row+j,k=pitch(y,rings),x=snapColumn(p.x,y,rings);
    for(let i=-2;i<=2;i++){
      const t=s.tiles[wrapColumn(x+i*k)+','+y];
      if(!t)continue;
      const a=Math.abs(dx(t.x,p.x))/k,b=Math.abs(t.y-p.y);
      if(t.type==='belt'){
        if(t.fine||Math.max(a,b)>=.5||!a&&!b)continue;
        if([t,...t.decks??[]].some(l=>(l.level??0)===level&&
          (a===0&&l.dir%2===0||b===0&&l.dir%2===1)))return true;
      }else if(Math.max(a,b)<(t.wide?(t.size??3)/2:.5))return true;
    }
  }
  return false;
}

// Validate the same overlap when the ordinary section is built last.
export function crossesFine(s:GameState,p:Cell,b:{dir:number;level?:number;rise?:number}){
  for(let d=0;d<4;d++){
    const height=(d===b.dir?b.rise:undefined)??b.level??0;
    const q=fineStep(p,d,s.geology?.rings);
    const near=q&&s.tiles[key(q)];
    if(near?.type==='belt'&&near.fine&&d%2===b.dir%2&&
      [near,...near.decks??[]].some(t=>(t.level??0)===height))return true;
    if(!fineEntry(s,p,d,height))continue;
    const far=fineStep(p,d,s.geology?.rings,1),t=far&&s.tiles[key(far)];
    if(t?.type==='belt'&&!t.fine&&[t,...t.decks??[]].some(l=>
      (l.level??0)===height&&(d===b.dir||l.dir===(d+2)%4)))return true;
  }
  return false;
}

// Check the reverse ordering too: a new foundation cannot bury an existing fine lane.
export function coversFineLane(s:GameState,p:Cell,size:number) {
  const r=size/2;
  for(let y=p.y-r+UNIT;y<p.y+r;y+=UNIT){
    const k=pitch(y,s.geology?.rings);
    for(let i=-r+UNIT;i<r;i+=UNIT){
      const t=s.tiles[wrapColumn(p.x+i*k)+','+y];
      if(t?.type==='belt'&&t.fine)return true;
    }
  }
  return false;
}

function transition(s:GameState,p:Cell,d:number,level:number,fine:boolean) {
  const q=fineStep(p,d,s.geology?.rings,.5),t=q&&s.tiles[key(q)];
  if(t?.type==='belt'&&!!t.fine===fine&&((t.level??0)===level||t.decks?.some(b=>(b.level??0)===level)))return t;
}
export function joinLegacy(s:GameState,p:Cell,d:number,level:number) {
  return transition(s,p,d,level,false);
}

export function fineEntry(s:GameState,p:Cell,d:number,level:number) {
  return transition(s,p,d,level,true);
}
