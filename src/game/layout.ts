import {coversFineLane,crossesFine,fineDock} from './beltGrid';
import {gridNeighbor,pitch,snapColumn,type Rings} from './rings';
import {coversDeposit} from './clearance';
import { DIRS, MAP_H, MAP_W } from './data';
import type { BuildingId, Direction, GameState, PortRef, Tile } from './types';
export type Point={x:number;y:number};
export const wrap=(x:number)=>(x+MAP_W)%MAP_W;
export const offset=(a:number,b:number)=>wrap(b-a+MAP_W/2)-MAP_W/2;
export const address=(p:Point)=>p.x+','+p.y;
export const radius=(type:BuildingId)=>type==='assembler'||type==='lab'?2:['spaceRelay','smelter','refinery','chemical','separator','exchange','launchpad','lab','tower','relay','storage','ejector','thermal','nuclear','fusionPlant','tank'].includes(type)?1:0;

export const span=(type:BuildingId)=>type==='assembler'||type==='lab'?4:type==='smelter'||type==='spaceRelay'||type==='storage'?2:radius(type)?3:1;
export function overlaps(a:Point,size:number,b:Point,other:number,rings?:Rings) {
  const reach=(size+other)/2;
  return Math.abs(offset(a.x,b.x))<reach*Math.max(pitch(a.y,rings),pitch(b.y,rings)) && Math.abs(a.y-b.y)<reach;
}
// Only the centre owns simulation state. Lookup cost stays constant as factories grow.
export function owner(s:GameState,p:Point,approach?:Point):Tile|undefined {
  const exact=s.tiles[address(p)];
  if(exact) return exact;
  let best:Tile|undefined,score=Infinity;
  for(let j=-2;j<=2;j++) for(let i=-2;i<=2;i++) {
    const step=pitch(p.y+j,s.geology?.rings);
    const t=s.tiles[wrap(snapColumn(p.x,p.y+j,s.geology?.rings)+i*step)+','+(p.y+j)];
    if(!t?.wide || Math.max(Math.abs(i),Math.abs(j))>(t.size===4?2:1)) continue;
    const d=i*i+j*j+(approach?.x!=null?Math.hypot(offset(approach.x,t.x),approach.y-t.y)*.01:0);
    if(d<score) {score=d;best=t;}
  }
  return best;
}
// A two-cell furnace centred on a grid intersection covers exactly four squares.
export function footprint(p:Point,size:number) {
  const cells:Point[]=[];
  const start=-Math.floor(size/2);
  for(let j=start;j<start+size;j++) for(let i=start;i<start+size;i++) cells.push({x:wrap(p.x+i),y:p.y+j});
  return cells;
}
export function snap(s:GameState,p:Point,type:BuildingId) {
  const size=span(type);
  if(size===1 || s.tiles[address(p)]) return p;
  const rings=s.geology?.rings;
  const open=(q:Point)=>!blocked(s,q,size,type) && !coversDeposit(s._map,type,q.x,q.y,size);
  // Keep deliberate valid taps. Correct a blocked tap by one grid point,
  // preferring a free position aligned with an existing lane or facing row.
  if(open(p)) return p;
  let best=p,score=-1;
  for(const [x,y] of DIRS) {
    const q={x:snapColumn(p.x+x*pitch(p.y,rings),p.y+y,rings),y:p.y+y};
    if(!open(q)) continue;
    let rank=0;
    for(const [dx,dy] of DIRS) for(let n=Math.floor(size/2);n<=size/2+3;n++) {
      const t=s.tiles[wrap(q.x+dx*n*pitch(q.y,rings))+','+(q.y+dy*n)];
      if(t) rank=Math.max(rank,t.type==='belt'?3:t.wide?2:1);
    }
    if(rank>score) {score=rank;best=q;}
  }
  return best;
}

// A belt follows grid lines. The perimeter of a 2x2 furnace is available.
export function beltOwner(s:GameState,p:Point,approach?:Point) {
  const t=owner(s,p,approach);
  if(t?.wide && address(t)!==address(p) &&
     (t.type==='smelter'||(t.type==='assembler'||t.type==='lab') && onEdge(t,p)||t.type==='storage' && isShortDock(s,t,p))) return;
  return t;
}

export function blocked(s:GameState,p:Point,size:number,type?:BuildingId,belt?:{dir:number;level?:number;rise?:number}) {
  // Wind turbines and grid poles have narrow structural footprints. Their
  // placement clearance follows the model base, so an otherwise empty
  // interstitial cell between factories remains usable for power routing.
  const compactPowerSite=type==='wind'||type==='pole'||type==='pylon'||type==='spaceRelay';
  if(type!=='belt' && coversFineLane(s,p,size)) return true;
  if(type==='belt'&&belt&&crossesFine(s,p,belt))return true;
  const r=Math.floor(size/2);
  if(p.y-r<0||p.y+r>=MAP_H) return true;
  const rings=s.geology?.rings;
  if(p.x%pitch(p.y,rings)) return true;
  for(let j=-3;j<=3;j++) for(let i=-3;i<=3;i++) {
    const step=pitch(p.y+j,s.geology?.rings);
    const t=s.tiles[wrap(snapColumn(p.x,p.y+j,s.geology?.rings)+i*step)+','+(p.y+j)];
    if(t?.type==='belt' && t.fine && (i||j))continue;
    const dx=Math.abs(offset(p.x,t?.x??p.x))/(t?.pitch??1),dy=Math.abs(p.y-(t?.y??p.y));
    if((type==='belt' && t?.type==='smelter' && t.wide && Math.max(dx,dy)===1) ||
       (type==='belt' && (t?.type==='assembler'||t?.type==='lab') && onEdge(t,p)) ||
       (type==='smelter' && t?.type==='belt' && Math.max(dx,dy)===1) ||
       ((type==='assembler'||type==='lab') && t?.type==='belt' && onEdge({...p,pitch:pitch(p.y,rings),size},t))) continue;
    if(type==='belt' && t?.type==='storage' && belt && hasDockLevel(t,belt.level??0) && !belt.rise &&
       isShortDock(s,t,p,belt.dir)) continue;
    if(t && compactPowerSite && t.type!=='belt'){
      const modelSize=t.size??(t.wide?(t.type==='assembler'?3:span(t.type)):1);
      if(overlaps(p,.5,t,Math.max(.5,modelSize-2),rings))return true;
      continue;
    }
    if(t && overlaps(p,size,t,t.size??(t.wide?(t.type==='assembler'?3:span(t.type)):1),rings)) return true;
  }
  return false;
}

type PortOwner=Point & {wide?:boolean;size?:number;type?:string;pitch?:number};
function onEdge(t:PortOwner,p:Point) {
  return Math.max(Math.abs(offset(t.x,p.x))/(t.pitch??1),Math.abs(t.y-p.y))===(t.size??4)/2;
}
export const STORAGE_SLOTS=[0,1,2] as const;
export const MAX_BELT_LEVEL=12;
// Storage floors are 10.3 world units apart, while belt risers are 6 units tall.
// A belt can therefore meet each stacked floor without changing the legacy riser scale.
export const STOREY_HEIGHT=10.3, BELT_HEIGHT=6;
export const storageLevel=(storey:number)=>Math.round(storey*STOREY_HEIGHT/BELT_HEIGHT);
export const hasDockLevel=(box:{stacked?:number},level:number)=>{
  const floor=Math.round(level*BELT_HEIGHT/STOREY_HEIGHT);
  return floor>=0 && floor<=(box.stacked??0) && storageLevel(floor)===level;
};

export function socketAt(a:PortOwner,side:number,slot=0) {
  const step=a.pitch??1;
  const [dx,dy]=DIRS[side];
  const edge=a.type==='storage'?1:a.size===4?2:a.wide?1:0;
  const transverse=a.type==='storage'?slot-1:slot;
  return {
    x:wrap(a.x+step*(dx*edge+Math.abs(dy)*transverse)),
    y:a.y+dy*edge+Math.abs(dx)*transverse,
    side,slot,id:side+'_'+slot,
  };
}

// Three parallel lanes share the centre line and the intersections to either side.
// A facing building on the normal landing cell leaves just the threshold free.
export function storageBeltCell(a:PortOwner,side:number,slot:number,s:GameState) {
  const rings=s.geology?.rings;
  const [dx,dy]=DIRS[side],lane=slot-1;
  const edge={x:wrap(a.x+(a.pitch??1)*(dx+Math.abs(dy)*lane)),y:a.y+dy+Math.abs(dx)*lane};
  const outer=gridNeighbor(edge.x,edge.y,side,rings);
  if(a.wide && outer) {
    const installed=s.tiles[address(edge)];
    if(installed?.type==='belt' && !installed.fine && [installed,...installed.decks??[]].some(b=>b.rise===undefined && b.dir%2===side%2)) return edge;
    const other=s.tiles[address(outer)];
    if(other?.type==='miner'||other?.type==='well'||other?.type==='pump') {
      if((other.facing??1)===(side+2)%4) return edge;
    } else if(other?.type==='smelter'||other?.type==='storage'||other?.type==='assembler') return edge;
    if(!other) {
      const facing=owner(s,outer,edge);
      if(facing && facing!==a && (facing.type==='storage'||facing.type==='assembler'&&!onEdge(facing,outer))) return edge;
    }
  }
  return outer;
}
function isShortDock(s:GameState,a:PortOwner,p:Point,dir?:number) {
  const dx=offset(a.x,p.x)/(a.pitch??1),dy=p.y-a.y;
  if(Math.max(Math.abs(dx),Math.abs(dy))!==1) return false;
  for(const side of [0,1,2,3]) {
    if(dir!==undefined && side%2!==dir%2) continue;
    const [x,y]=DIRS[side];
    const cross=x?dy:dx;
    if(dx*x+dy*y!==1 || (Math.abs(cross)>1)) continue;
    const dock=storageBeltCell(a,side,cross+1,s);
    if(dock && address(dock)===address(p)) return true;
  }
  return false;
}

// Choose the face by its normal before resolving the channel, including at the seam.
export function socket(a:PortOwner,b:Point & {dir?:number;fine?:boolean}) {
  const dx=offset(a.x,b.x)/(a.pitch??1),dy=b.y-a.y;
  const corner=(a.type==='storage'||a.type==='smelter') && Math.abs(dx)===1 && Math.abs(dy)===1 && b.dir!==undefined;
  const east=corner?b.dir!%2===1:Math.abs(dx)>=Math.abs(dy);
  const side=east?(dx>0?1:3):(dy>0?2:0);
  const cross=Math.round((east?dy:dx)*(b.fine&&(a.type==='storage'||a.type==='smelter')?2:1));
  const slot=a.type==='storage'?Math.min(2,Math.max(0,Math.round(cross)+1)):
    a.wide?Math.max(-1,Math.min(1,cross)):0;
  return socketAt(a,side,slot);
}
// Keep an automatically inferred source port fixed once the drag has a target.
export function sorterPortForTarget(a:PortOwner,b:Point,previous?:{side:number;slot:number},locked=false) {
  return locked&&previous?socketAt(a,previous.side,previous.slot):socket(a,b);
}
export function sorterSourceForPointer(a:PortOwner,previous:PortRef|undefined,highlighted:PortRef|undefined) {
  if(!highlighted)return previous;
  if(previous&&previous.side===highlighted.side&&previous.slot===highlighted.slot)return previous;
  return socketAt(a,highlighted.side,highlighted.slot);
}
export const tripleFace=(type?:string)=>type==='storage'||type==='smelter'||type==='assembler'||type==='lab';
export function mounting(a:PortOwner,b:Point,choice?:{side:number;slot:number}) {
  const p=choice?socketAt(a,choice.side,choice.slot):socket(a,b);
  if(!a.wide || !tripleFace(a.type)) return p;
  const [dx,dy]=DIRS[p.side];
  const reach=a.type==='assembler'||a.type==='lab'?1.72:.74;
  const lane=a.type==='assembler'||a.type==='lab'?p.slot:(p.slot-Number(a.type==='storage'))*.5;
  return {x:wrap(a.x+(a.pitch??1)*(dx*reach+Math.abs(dy)*lane)),y:a.y+dy*reach+Math.abs(dx)*lane};
}
export function portPad(a:PortOwner,side:number,slot:number) {
  const p=mounting(a,a,{side,slot}),[dx,dy]=DIRS[side];
  const lip=a.wide?(tripleFace(a.type)?.09:.18):.56;
  return {x:wrap(p.x+dx*lip*(a.pitch??1)),y:p.y+dy*lip};
}
export function portName(a:PortOwner,b:Point,p:{side:number;slot:number}=socket(a,b)) {
  return ['北','东','南','西'][p.side]+(a.type==='storage'?String(p.slot+1):a.wide?String(p.slot+2):'')+'口';
}

export function beltLanding(s:GameState,t:Tile,p:ReturnType<typeof socket>,fine=false) {
  if(fine && t.wide) {
    if(t.type==='storage')return fineDock(t,p.side,p.slot);
    if(t.type==='smelter')return fineDock(t,p.side,p.slot+1);
    if(t.type==='assembler'||t.type==='lab')return {x:p.x,y:p.y};
  }
  if(t.type==='storage') return storageBeltCell(t,p.side,p.slot,s);
  if(t.type==='smelter' && t.wide) return {x:p.x,y:p.y};
  if((t.type==='assembler'||t.type==='lab') && t.wide) {
    const next=gridNeighbor(p.x,p.y,p.side,s.geology?.rings);
    const other=next && owner(s,next,p);
    if(other && other!==t && other.type!=='belt') return {x:p.x,y:p.y};
  }
  return gridNeighbor(p.x,p.y,p.side,s.geology?.rings);
}

// With only one grid point between two buildings, the sorter side and a
// storage outlet compete for it. A fixed extractor wins, then the sorter.
// An explicit gesture starting on the storage model bypasses this inference.
export function beltOrigin(s:GameState,cell:Point) {
  type Origin={machine:Tile;dir:Direction;sorter:boolean};
  let storage:Origin|undefined,sorter:Origin|undefined;
  for(const dir of [0,1,2,3] as const) {
    const prev=gridNeighbor(cell.x,cell.y,(dir+2)%4,s.geology?.rings);
    const machine=prev && owner(s,prev,cell);
    if(!machine || ['belt','wind','solar','pole','pylon','spaceRelay','tank'].includes(machine.type)) continue;
    if(machine.type==='miner'||machine.type==='well'||machine.type==='pump') {
      if((machine.facing??1)===dir) return {machine,dir,sorter:false};
      continue;
    }
    const p=socket(machine,{...cell,dir});
    if(p.side!==dir) continue;
    const landing=beltLanding(s,machine,p);
    if(!landing || address(landing)!==address(cell)) continue;
    if(machine.type==='storage') storage={machine,dir,sorter:false};
    else sorter={machine,dir,sorter:true};
  }
  return sorter??storage;
}

export {expandWorld,LAT_SHIFT} from './worldUpgrade';
