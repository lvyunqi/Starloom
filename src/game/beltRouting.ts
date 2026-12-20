import {address,blocked,offset,type Point} from './layout';
import {gridNeighbor,pitch} from './rings';
import {coversDeposit} from './clearance';
import type {Direction,GameState} from './types';
import {extendStroke,type Draft} from './stroke';

// Never commit a partial approach to an unreachable pad. For a fine lane
// try both L shapes, keeping the original run and all earlier bends intact.
export function dockRoute(s:GameState,path:Draft[],target:Point,exit:Direction,level:number) {
  const tail=path.at(-1)!;
  if(!tail.fine&&!path.some(c=>c!==tail&&c.x===target.x&&c.y===target.y)&&
      shortApproach(s,path,target,exit,level))return true;
  const approaches:Point[][]=[[target]];
  if(tail.fine&&tail.x!==target.x&&tail.y!==target.y){
    const w=Math.abs(offset(tail.x,target.x))/pitch(tail.y,s.geology?.rings);
    const h=Math.abs(tail.y-target.y);
    const xFirst=w===h?tail.dir%2===1:w>h;
    approaches.push([xFirst?{x:tail.x,y:target.y}:{x:target.x,y:tail.y},target]);
  }
  for(const approach of approaches) {
    const candidate=path.map(c=>({...c}));
    if(approach.some(p=>extendStroke(candidate,p,true,exit,s,level)))continue;
    const last=candidate.at(-1)!;
    if(address(last)!==address(target)||(last.rise??last.level??0)!==level||
      (candidate.at(-2)?.dir??last.feed)===(exit+2)%4)continue;
    last.dir=exit;
    path.splice(0,path.length,...candidate);
    return true;
  }
  return false;
}

function available(s:GameState,p:Point,level:number,dir:Direction) {
  if(coversDeposit(s._map,'belt',p.x,p.y,1)) return false;
  const cell=s.tiles[address(p)];
  if(cell?.type==='belt') return !cell.bridge && [cell,...cell.decks??[]].every(b=>
    (b.level??0)!==level && (b.rise??b.level??0)!==level);
  return !blocked(s,p,1,'belt',{dir,level});
}

// Route only the short approach. Lock earlier strokes and ramps. A breadth
// first pass minimises length, ties prefer fewer bends, then the current axis.
function shortApproach(s:GameState,path:Draft[],target:Point,exit:Direction,level:number) {
  const rings=s.geology?.rings;
  const distance=(p:Point)=>Math.abs(offset(p.x,target.x))/pitch(p.y,rings)+Math.abs(p.y-target.y);
  const head=path[0];
  const short=path.length<=7 && distance(head)<=6 && path.every(p=>p.rise===undefined);
  const first=short?head:path.at(-1)!;
  if(distance(first)>8) return false;
  const fixed=new Set((short?[]:path.slice(0,-1)).map(address));
  const feed=short?first.feed:path.at(-2)?.dir;
  type Node={p:Point;inlet?:Direction;steps:Direction[];turns:number};
  let layer:Node[]=[{p:first,inlet:feed,steps:[],turns:0}];
  const seen=new Map<string,number>();
  for(let depth=0;depth<=Math.min(12,distance(first)+4);depth++) {
    let winner:Node|undefined,best=Infinity;
    const next:Node[]=[];
    for(const node of layer) {
      const {p,inlet,steps,turns}=node;
      if(address(p)===address(target)) {
        if(inlet===(exit+2)%4) continue;
        const score=turns+Number(inlet!==undefined && inlet!==exit);
        if(score<best) {winner=node;best=score;}
        continue;
      }
      if(winner) continue;
      for(let i=0;i<4;i++) {
        const d=((inlet??first.dir)+i)%4 as Direction;
        if(inlet===(d+2)%4) continue;
        const q=gridNeighbor(p.x,p.y,d,rings);
        if(!q || fixed.has(address(q)) || address(q)===address(first) || depth+distance(q)>distance(first)+3) continue;
        const cost=turns+Number(inlet!==undefined && d!==inlet);
        const k=address(q)+'/'+d;
        if((seen.get(k)??Infinity)<=cost || !available(s,q,level,address(q)===address(target)?exit:d)) continue;
        seen.set(k,cost);
        next.push({p:q,inlet:d,turns:cost,steps:[...steps,d]});
      }
    }
    if(winner) {
      if(fixed.size+winner.steps.length+1>128) return false;
      const route=[{...first}];
      for(const d of winner.steps) {
        const prev=route.at(-1)!;
        prev.dir=d;
        const p=gridNeighbor(prev.x,prev.y,d,rings)!;
        if(route.some(c=>address(c)===address(p))) return false;
        route.push({...p,level,dir:d});
      }
      route.at(-1)!.dir=exit;
      path.splice(short?0:path.length-1,path.length,...route);
      return true;
    }
    layer=next;
  }
  return false;
}
