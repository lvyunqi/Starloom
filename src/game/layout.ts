import {gridNeighbor,initRings,pitch,snapColumn,type Rings} from './rings';
import { DIRS, MAP_H, MAP_W } from './data';
import type { BuildingId, Direction, GameState, Tile } from './types';
export type Point={x:number;y:number};
export const wrap=(x:number)=>(x+MAP_W)%MAP_W;
export const offset=(a:number,b:number)=>wrap(b-a+MAP_W/2)-MAP_W/2;
export const address=(p:Point)=>p.x+','+p.y;
export const radius=(type:BuildingId)=>type==='assembler'?2:['smelter','refinery','chemical','separator','exchange','launchpad','lab','tower','relay','storage','ejector','thermal','nuclear','fusionPlant','tank'].includes(type)?1:0;

export const span=(type:BuildingId)=>type==='assembler'?4:type==='smelter'||type==='storage'?2:radius(type)?3:1;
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
  if(size===1||!blocked(s,p,size,type)||owner(s,p)) return p;
  for(const [x,y] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    const step=pitch(p.y,s.geology?.rings);
    const q={x:snapColumn(p.x+x*step,p.y+y,s.geology?.rings),y:p.y+y};
    const gap=Math.floor(size/2)+1;
    const b=s.tiles[wrap(q.x-gap*x*step)+','+(q.y-gap*y)];
    if(b?.type==='belt'&&!b.level&&!blocked(s,q,size)) return q;
  }
  return p;
}

// A belt follows grid lines. The perimeter of a 2x2 furnace is available.
export function beltOwner(s:GameState,p:Point,approach?:Point) {
  const t=owner(s,p,approach);
  if(t?.wide && address(t)!==address(p) &&
     (t.type==='smelter'||t.type==='storage' && isShortDock(s,t,p))) return;
  return t;
}

export function blocked(s:GameState,p:Point,size:number,type?:BuildingId,belt?:{dir:number;level?:number;rise?:number}) {
  const r=Math.floor(size/2);
  if(p.y-r<0||p.y+r>=MAP_H) return true;
  const rings=s.geology?.rings;
  if(p.x%pitch(p.y,rings)) return true;
  for(let j=-3;j<=3;j++) for(let i=-3;i<=3;i++) {
    const step=pitch(p.y+j,s.geology?.rings);
    const t=s.tiles[wrap(snapColumn(p.x,p.y+j,s.geology?.rings)+i*step)+','+(p.y+j)];
    if((i||j) && ((type==='belt' && t?.type==='smelter' && t.wide) ||
      (type==='smelter' && t?.type==='belt'))) continue;
    if(type==='belt' && t?.type==='storage' && belt && hasDockLevel(t,belt.level??0) && !belt.rise &&
       isShortDock(s,t,p,belt.dir)) continue;
    if(t && overlaps(p,size,t,t.size??(t.wide?(t.type==='assembler'?3:span(t.type)):1),rings)) return true;
  }
  return false;
}

type PortOwner=Point & {wide?:boolean;size?:number;type?:string;pitch?:number};
export const STORAGE_SLOTS=[0,1] as const;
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
  const transverse=a.type==='storage'?slot-.5:slot;
  return {
    x:wrap(a.x+step*(dx*edge+Math.abs(dy)*transverse)),
    y:a.y+dy*edge+Math.abs(dx)*transverse,
    side,slot,id:side+'_'+slot,
  };
}

// Keep the original centre line and add a parallel lane one grid step away.
// A facing building on the normal landing cell leaves just the threshold free.
export function storageBeltCell(a:PortOwner,side:number,slot:number,s:GameState) {
  const rings=s.geology?.rings;
  const [dx,dy]=DIRS[side],lane=slot-1;
  const edge={x:wrap(a.x+(a.pitch??1)*(dx+Math.abs(dy)*lane)),y:a.y+dy+Math.abs(dx)*lane};
  const outer=gridNeighbor(edge.x,edge.y,side,rings);
  if(a.wide && outer) {
    const installed=s.tiles[address(edge)];
    if(installed?.type==='belt' && !installed.level && !installed.rise && installed.dir%2===side%2) return edge;
    const other=s.tiles[address(outer)];
    if(other?.type==='miner'||other?.type==='well'||other?.type==='pump') {
      if((other.facing??1)===(side+2)%4) return edge;
    } else if(other?.type==='smelter'||other?.type==='storage') return edge;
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
    if(dx*x+dy*y!==1 || (cross!==-1 && cross!==0)) continue;
    const dock=storageBeltCell(a,side,cross+1,s);
    if(dock && address(dock)===address(p)) return true;
  }
  return false;
}

// Choose the face by its normal before resolving the channel, including at the seam.
export function socket(a:PortOwner,b:Point & {dir?:number}) {
  const dx=offset(a.x,b.x)/(a.pitch??1),dy=b.y-a.y;
  const corner=a.type==='storage' && Math.abs(dx)===1 && Math.abs(dy)===1 && b.dir!==undefined;
  const east=corner?b.dir!%2===1:Math.abs(dx)>=Math.abs(dy);
  const side=east?(dx>0?1:3):(dy>0?2:0);
  const cross=east?dy:dx;
  const slot=a.type==='storage'?(cross<0?0:1):
    a.wide&&a.type!=='smelter'?Math.max(-1,Math.min(1,cross)):0;
  return socketAt(a,side,slot);
}
export function storagePad(a:PortOwner,side:number,slot:number) {
  const p=socketAt(a,side,slot),[dx,dy]=DIRS[side];
  return {x:wrap(a.x+offset(a.x,p.x)*.79+dx*.3*(a.pitch??1)),y:a.y+(p.y-a.y)*.79+dy*.3};
}
export function mounting(a:Point & {wide?:boolean;type?:string},b:Point,choice?:{side:number;slot:number}) {
  const p=choice?socketAt(a,choice.side,choice.slot):socket(a,b);
  if(!a.wide) return p;
  const w=(a.type==='smelter'||a.type==='storage')?.79:1;
  return {x:wrap(a.x+offset(a.x,p.x)*w),y:a.y+(p.y-a.y)*w};
}
export function portName(a:Point & {wide?:boolean;type?:string},b:Point) {
  const p=socket(a,b);
  return ['北','东','南','西'][p.side]+(a.type==='storage'?String(p.slot+1):a.wide&&a.type!=='smelter'?String(p.slot+2):'')+'口';
}

export function beltLanding(s:GameState,t:Tile,p:ReturnType<typeof socket>) {
  if(t.type==='storage') return storageBeltCell(t,p.side,p.slot,s);
  if(t.type==='smelter' && t.wide) return {x:p.x,y:p.y};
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
    if(!machine || ['belt','wind','solar','tank'].includes(machine.type)) continue;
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

// Move the original landing region to temperate latitudes once, retaining compact legacy buildings.
export const LAT_SHIFT=48;
export function expandWorld(s:GameState,view?:{bx?:number;by?:number},fresh=false) {
  if(s.gridWidth===MAP_W) return;
  const tiles:GameState['tiles']={};
  const remap=new Map<string,string>();
  const used=new Set(Object.values(s.tiles).map(t=>t.x));
  if(used.has(127) && used.has(0)) {
    for(let x=126;x>0;x--) {
      if(!used.has(x) && !used.has(x-1)) { s.expandedAt=x; break; }
    }
  }
  const moveX=(x:number)=>s.expandedAt && x>=s.expandedAt?x+MAP_W-128:x;
  if(view?.bx!=null) view.bx=moveX(view.bx);
  for(const [old,t] of Object.entries(s.tiles)) {
    t.x=moveX(t.x);
    if(t.type==='belt' && t.bridge) t.bridge.x=t.x;
    t.y+=LAT_SHIFT;
    if(t.type==='belt' && t.bridge) t.bridge.y=t.y;
    if(fresh && t.type==='storage'){t.wide=true;t.size=2;}
    tiles[address(t)]=t;
    remap.set(old,address(t));
  }
  s.tiles=tiles;
  for(const f of s.sorters??[]) { f.from=remap.get(f.from)!; f.to=remap.get(f.to)!; }
  if(view?.by!=null) view.by+=LAT_SHIFT;
  delete s._map;
  s.gridWidth=MAP_W;
  if(fresh) initRings(s);
}
