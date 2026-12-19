import {pitch,snapColumn} from './rings';
import {MAP_H} from './data';
import {offset,wrap,type Point} from './layout';
import type {GameState,Tile} from './types';

const foot = .23;
const halfWidth = (t:Tile) => t.type==='miner' ? .46 :
  t.size===4 ? 1.67 : t.wide ? (t.type==='storage'||t.type==='smelter' ? .74 : .99) : .42;

// Resolve a circular foot against the nearby bases. The picking area includes
// empty grid edges and is intentionally independent of this test.
function contact(s:GameState,p:Point) {
  const x=Math.round(p.x), y=Math.round(p.y);
  for(let j=-2;j<=2;j++) for(let i=-2;i<=2;i++) {
    const step=pitch(y+j,s.geology?.rings);
    const t=s.tiles[wrap(snapColumn(x,y+j,s.geology?.rings)+i*step)+','+(y+j)];
    if(!t || t.type==='belt') continue;
    const h=halfWidth(t),dx=offset(t.x,p.x)/step,dy=p.y-t.y;
    const u=dx-Math.max(-h,Math.min(h,dx)), v=dy-Math.max(-h,Math.min(h,dy));
    const distance=Math.hypot(u,v);
    if(distance<foot-1e-7) return {u:u*step,v,distance};
  }
}

export const obstructed=(s:GameState,p:Point)=>!!contact(s,p);
const onMap=(p:Point)=>p.y>=.5 && p.y<=MAP_H-1.5;

export function slide(s:GameState,from:Point,to:Point) {
  const dx=offset(from.x,to.x),dy=to.y-from.y;
  const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/.15));
  let p=from;
  for(let i=0;i<steps;i++) {
    const q={x:wrap(p.x+dx/steps),y:p.y+dy/steps};
    for(let pass=0;pass<4;pass++) {
      const hit=contact(s,q);
      if(!hit) {if(onMap(q)) p=q;break;}
      if(!hit.distance) break;
      const correction=(foot-hit.distance)/hit.distance;
      q.x=wrap(q.x+hit.u*correction);
      q.y+=hit.v*correction;
    }
  }
  return p;
}

// Only called after the layout changes or on load. Search close to the
// original position first, then expand to full tile rings for large batches.
export function escapeBase(s:GameState,origin:Point) {
  if(!obstructed(s,origin)) return origin;
  for(let step=1;step<=32;step++) for(let i=0;i<32;i++) {
    const angle=i*Math.PI/16;
    const p={x:wrap(origin.x+step/8*Math.cos(angle)*pitch(Math.round(origin.y),s.geology?.rings)),y:origin.y+step/8*Math.sin(angle)};
    if(onMap(p)&&!obstructed(s,p)) return p;
  }
  for(let r=4;r<=MAP_H;r++) for(let d=-r;d<=r;d++) for(const side of [-r,r]) {
    for(const [i,j] of [[side,d],[d,side]]) {
      const p={x:wrap(Math.round(origin.x)+i),y:Math.round(origin.y)+j};
      if(onMap(p)&&!obstructed(s,p)) return p;
    }
  }
  return origin;
}
