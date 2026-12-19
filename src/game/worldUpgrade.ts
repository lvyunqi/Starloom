import {MAP_W} from './data';
import {initRings,pitch} from './rings';
import type {GameState} from './types';

const oldWidth=320;
function widenSurvey(s:GameState,view?:{bx?:number}) {
  // Insert new columns in a free strip. This keeps routes across 319 -> 0
  // intact instead of stretching their endpoints 64 intersections apart.
  const used=new Set(Object.values(s.tiles).map(t=>t.x));
  let cut=oldWidth;
  if(used.has(0) && used.has(oldWidth-1)) {
    for(let x=oldWidth-4;x>4;x--) {
      if([-3,-2,-1,0,1,2].every(i=>!used.has(x+i))) {cut=x;break;}
    }
  }
  const move=(x:number)=>x>=cut?x+MAP_W-oldWidth:x;
  const g=s.geology;
  if(g) {
    const remap=<T>(v:Record<number,T>)=>Object.fromEntries(Object.entries(v).map(([key,n])=>
      [Math.floor(+key/oldWidth)*MAP_W+move(+key%oldWidth),n]));
    g.spent=remap(g.spent);
    if(g.retained) g.retained=remap(g.retained);
    g.legacySurvey=true;g.surveyCut=cut;
  }
  if(view?.bx!=null) view.bx=move(view.bx);
  const keys=new Map<string,string>();
  for(const [key,t] of Object.entries(s.tiles)) {
    t.x=move(t.x);
    keys.set(key,t.x+','+t.y);
    const layers=t.type==='belt'?[t,...t.decks??[],...t.bridge?[t.bridge]:[]]:[t];
    if(g?.rings && t.x%pitch(t.y,g.rings)) g.rings.north=Math.min(g.rings.north,t.y);
    for(const layer of layers) {
      layer.x=t.x;
      layer.pitch=pitch(t.y,g?.rings);
    }
  }
  const shifted=(key:string)=>keys.get(key)??key;
  s.tiles=Object.fromEntries(Object.entries(s.tiles).map(([key,t])=>[shifted(key),t]));
  for(const f of [...s.sorters??[],...s.freight??[]]) {
    f.from=shifted(f.from);f.to=shifted(f.to);
  }
  for(const f of [...s.freight??[],s.scouting,s.deploying]) if(f) f.owner=shifted(f.owner);
  s.gridWidth=MAP_W;
  delete s._map;
}

// Move the original landing region to temperate latitudes once, retaining compact legacy buildings.
export const LAT_SHIFT=48;
export function expandWorld(s:GameState,view?:{bx?:number;by?:number},fresh=false) {
  if(s.gridWidth===MAP_W) return;
  if(s.gridWidth===oldWidth) return widenSurvey(s,view);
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
    tiles[t.x+','+t.y]=t;
    remap.set(old,t.x+','+t.y);
  }
  s.tiles=tiles;
  for(const f of s.sorters??[]) { f.from=remap.get(f.from)!; f.to=remap.get(f.to)!; }
  if(view?.by!=null) view.by+=LAT_SHIFT;
  delete s._map;
  s.gridWidth=MAP_W;
  if(fresh) initRings(s);
}
