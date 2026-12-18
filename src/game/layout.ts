import {initRings,pitch,snapColumn,type Rings} from './rings';
import { MAP_H, MAP_W } from './data';
import type { BuildingId, GameState, Tile } from './types';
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
  if(t?.type==='smelter' && t.wide && address(t)!==address(p)) return;
  return t;
}

export function blocked(s:GameState,p:Point,size:number,type?:BuildingId) {
  const r=Math.floor(size/2);
  if(p.y-r<0||p.y+r>=MAP_H) return true;
  const rings=s.geology?.rings;
  if(p.x%pitch(p.y,rings)) return true;
  for(let j=-3;j<=3;j++) for(let i=-3;i<=3;i++) {
    const step=pitch(p.y+j,s.geology?.rings);
    const t=s.tiles[wrap(snapColumn(p.x,p.y+j,s.geology?.rings)+i*step)+','+(p.y+j)];
    if((i||j) && ((type==='belt' && t?.type==='smelter' && t.wide) ||
      (type==='smelter' && t?.type==='belt'))) continue;
    if(t && overlaps(p,size,t,t.size??(t.wide?(t.type==='assembler'?3:span(t.type)):1),rings)) return true;
  }
  return false;
}

// The outward normal chooses the edge, and the nearest transverse lane chooses its socket.
export function socket(a:Point & {wide?:boolean;size?:number;type?:string;pitch?:number},b:Point) {
  const step=a.pitch??1;
  const dx=offset(a.x,b.x)/step,dy=b.y-a.y;
  const east=Math.abs(dx)>=Math.abs(dy);
  const side=east?(dx>0?1:3):(dy>0?2:0);
  const slot=a.wide && a.type!=='storage' && a.type!=='smelter'?Math.max(-1,Math.min(1,east?dy:dx)):0;
  const edge=a.size===4?2:a.wide?1:0;
  return {x:wrap(a.x+step*(east?Math.sign(dx)*edge:slot)),y:a.y+(east?slot:Math.sign(dy)*edge),
    side,slot,id:side+'_'+slot};
}
export function mounting(a:Point & {wide?:boolean;type?:string},b:Point) {
  const p=socket(a,b);
  if(!a.wide) return p;
  const w=(a.type==='smelter'||a.type==='storage')?.79:1;
  return {x:wrap(a.x+offset(a.x,p.x)*w),y:a.y+(p.y-a.y)*w};
}
export function portName(a:Point & {wide?:boolean},b:Point) {
  const p=socket(a,b);
  return ['北','东','南','西'][p.side]+(a.wide?String(p.slot+2):'')+'口';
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
