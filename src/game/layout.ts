import { MAP_H, MAP_W } from './data';
import type { BuildingId, GameState, Tile } from './types';
export type Point={x:number;y:number};
export const wrap=(x:number)=>(x+MAP_W)%MAP_W;
export const offset=(a:number,b:number)=>wrap(b-a+MAP_W/2)-MAP_W/2;
export const address=(p:Point)=>p.x+','+p.y;
export const radius=(type:BuildingId)=>['smelter','assembler','lab','depot','ejector'].includes(type)?1:0;

// Only the centre owns simulation state. Lookup cost stays constant as factories grow.
export function owner(s:GameState,p:Point):Tile|undefined {
  const exact=s.tiles[address(p)];
  if(exact) return exact;
  for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++) {
    const t=s.tiles[wrap(p.x+i)+','+(p.y+j)];
    if(t?.wide) return t;
  }
}
export function footprint(p:Point,r:number) {
  const cells:Point[]=[];
  for(let j=-r;j<=r;j++) for(let i=-r;i<=r;i++) cells.push({x:wrap(p.x+i),y:p.y+j});
  return cells;
}
export function blocked(s:GameState,p:Point,r:number) {
  return footprint(p,r).some(c=>c.y<0||c.y>=MAP_H||owner(s,c));
}

// The outward normal chooses the edge, and the nearest transverse lane chooses its socket.
export function socket(a:Point & {wide?:boolean},b:Point) {
  const dx=offset(a.x,b.x),dy=b.y-a.y;
  const east=Math.abs(dx)>=Math.abs(dy);
  const side=east?(dx>0?1:3):(dy>0?2:0);
  const slot=a.wide?Math.max(-1,Math.min(1,east?dy:dx)):0;
  const edge=a.wide?1:0;
  return {x:wrap(a.x+(east?Math.sign(dx)*edge:slot)),y:a.y+(east?slot:Math.sign(dy)*edge),
    side,slot,id:side+'_'+slot};
}
export function portName(a:Point & {wide?:boolean},b:Point) {
  const p=socket(a,b);
  return ['北','东','南','西'][p.side]+(a.wide?String(p.slot+2):'')+'口';
}

// Move the original landing region to temperate latitudes once, retaining compact legacy buildings.
export const LAT_SHIFT=48;
export function expandWorld(s:GameState,view?:{by?:number},fresh=false) {
  if(s.gridWidth===MAP_W) return;
  const tiles:GameState['tiles']={};
  const remap=new Map<string,string>();
  for(const [old,t] of Object.entries(s.tiles)) {
    t.y+=LAT_SHIFT;
    if(t.type==='belt' && t.bridge) t.bridge.y=t.y;
    if(fresh && t.type==='depot') t.wide=true;
    tiles[address(t)]=t;
    remap.set(old,address(t));
  }
  s.tiles=tiles;
  for(const f of s.sorters??[]) { f.from=remap.get(f.from)!; f.to=remap.get(f.to)!; }
  if(view?.by!=null) view.by+=LAT_SHIFT;
  delete s._map;
  s.gridWidth=MAP_W;
}
