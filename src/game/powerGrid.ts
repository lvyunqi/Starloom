import {BUILDINGS,ITEMS,MACHINE_OUT_CAP,MAP_W,MAP_H,WIND_FIELD_DIAMETER} from './data';
import {capacityMJ,machinePower,sorterPower,STEP} from './rates';
import {flightProfile} from './expedition';
import {isTower,specs} from './freight';
import {solarEfficiency,windEfficiency} from './astronomy';
import {record} from './production';
import {footprint,offset,radius,span,type Point} from './layout';
import {pitch} from './rings';
import type {BufferTile,BuildingId,GameState,GeneratorTile,ItemId,MachineTile,Sorter,Tile} from './types';

export interface PowerStats {supply:number; demand:number; eff:number}
export interface Region extends PowerStats {
  nodes:Tile[];
  tiles:Tile[];
  sorters:Sorter[];
}
export type Site=Point & {type:BuildingId};
export const isPole=(type:BuildingId)=>type==='pole'||type==='pylon'||type==='spaceRelay';
export const portless=(type:BuildingId)=>isPole(type)||type==='wind'||type==='solar';
export const gridNode=(t:Site & {recipe?:string|null})=>isPole(t.type)||BUILDINGS[t.type].power<0||
  (t.type==='exchange'&&t.recipe==='discharge');
// Ordinary poles and the space relay bridge fifteen cells. The taller
// electromagnetic pylon reaches twice as far. Coverage is a separate,
// smaller field used for supplying nearby buildings.
export const reach=(type:BuildingId)=>type==='pylon'?30:type==='spaceRelay'||type==='pole'?15:5;
// The one-cell fringe on large generators begins at the outermost occupied cell.
export function field(type:BuildingId){
  if(type==='wind')return WIND_FIELD_DIAMETER/2;
  if(type==='spaceRelay')return 15;
  return isPole(type)?3:radius(type)+1;
}
export function distance(s:GameState,a:Point,b:Point){
  const rings=s.geology?.rings;
  return Math.hypot(offset(a.x,b.x)/Math.max(pitch(Math.round(a.y),rings),pitch(Math.round(b.y),rings)),a.y-b.y);
}
export const linked=(s:GameState,a:Site,b:Site)=>distance(s,a,b)<=Math.max(reach(a.type),reach(b.type));
export const loadRatio=(r:PowerStats)=>r.demand===0?0:r.demand/r.supply;

function topology(s:GameState,tiles:Tile[],arms:Sorter[]){
  const nodes=tiles.filter(gridNode);
  const edges:[Tile,Tile][]=[];
  const rows=new Map<number,Tile[]>();
  const parent=new Map<Tile,Tile>();
  function root(t:Tile):Tile{
    const p=parent.get(t)!;
    if(p===t)return t;
    const r=root(p);parent.set(t,r);return r;
  }
  for(const n of nodes){
    parent.set(n,n);
    for(let y=n.y-30;y<=n.y+30;y++){
      const row=rows.get(y);
      if(row)for(const m of row)if(linked(s,n,m)){
        edges.push([n,m]);
        parent.set(root(m),root(n));
      }
    }
    if(!rows.has(n.y))rows.set(n.y,[]);
    rows.get(n.y)!.push(n);
  }
  const byTile=new Map<Tile,Region>(),bySorter=new Map<Sorter,Region>();
  const groups=new Map<Tile,Region>();
  const empty=():Region=>({tiles:[],nodes:[],sorters:[],supply:0,demand:0,eff:0});
  for(const n of nodes){
    const id=root(n);
    if(!groups.has(id))groups.set(id,empty());
    const group=groups.get(id)!;
    group.nodes.push(n);group.tiles.push(n);byTile.set(n,group);
  }
  const regions=[...groups.values()];
  const live=new Set(regions.filter(r=>r.nodes.some(n=>!isPole(n.type))));
  const offline=empty();
  // A load can use one circuit only. A disconnected pole cannot steal an
  // overlapping load from a circuit that contains a generator.
  function covering(points:Point[],area?:Tile){
    let best=Infinity,result=offline;
    for(const point of points){
      // A load occupies an area. Treat each occupied grid cell as a small
      // square so touching any part of a service field powers the building.
      // The previous centre-only test left large machines dark at field edges.
      const cells=area?footprint(area,span(area.type)):[point];
      const range=area?18:15;
      for(let y=Math.ceil(point.y-range);y<=point.y+range;y++){
        const row=rows.get(y);
        if(row)for(const n of row){
          let d=Infinity;
          for(const cell of cells){
            if(!area){d=Math.min(d,distance(s,n,point));break;}
            const pitchAtCell=Math.max(pitch(Math.round(cell.y),s.geology?.rings),1);
            const dx=Math.max(0,Math.abs(offset(n.x,cell.x)/pitchAtCell)-.5);
            const dy=Math.max(0,Math.abs(n.y-cell.y)-.5);
            d=Math.min(d,Math.hypot(dx,dy));
          }
          if(d>field(n.type))continue;
          const group=byTile.get(n)!;
          const score=d+(live.has(group)?0:100);
          if(score<best){best=score;result=group;}
        }
      }
    }
    return result;
  }
  for(const t of tiles){
    if(byTile.has(t)||BUILDINGS[t.type].power<=0)continue;
    const group=covering([t],t);
    group.tiles.push(t);byTile.set(t,group);
    if(t.type==='lab'&&t.floors)for(const layer of t.floors)byTile.set(layer,group);
  }
  for(const arm of arms){
    const group=covering([s.tiles[arm.from],s.tiles[arm.to]].filter(Boolean));
    group.sorters.push(arm);bySorter.set(arm,group);
  }
  const types=tiles.map(t=>t.type),stamps=tiles.map(stamp),ends=arms.map(endpoints);
  return {tiles,arms:[...arms],types,stamps,ends,regions,offline,byTile,bySorter,nodes,edges,covering,rings:s.geology?.rings};
}
const stamp=(t:Tile)=>(t.y*MAP_W+t.x)*16+(t.type==='lab'?t.floors?.length??0:Number(t.type==='exchange'&&t.recipe==='discharge'));
const endpoints=(a:Sorter)=>a.from+'>'+a.to;
const cache=new WeakMap<GameState,ReturnType<typeof topology>>();
function network(s:GameState){
  const c=cache.get(s),tiles=Object.values(s.tiles),arms=s.sorters??[];
  if(c&&c.rings===s.geology?.rings&&c.tiles.length===tiles.length&&c.arms.length===arms.length&&
    tiles.every((t,i)=>c.tiles[i]===t&&c.types[i]===t.type&&c.stamps[i]===stamp(t))&&
    arms.every((a,i)=>c.arms[i]===a&&c.ends[i]===endpoints(a)))return c;
  const fresh=topology(s,tiles,arms);
  cache.set(s,fresh);
  return fresh;
}

// The moving load follows the pilot's view position without changing the
// saved factory or invalidating the static network on every step.
const receivers=new WeakMap<GameState,Point>();
export const MECH_GRID_KW=600;
export const MECH_GRID_HEIGHT=5;
export function setMechPosition(s:GameState,x:number,y:number,alt:number){
  if(alt<=MECH_GRID_HEIGHT)receivers.set(s,{x,y});
  else receivers.delete(s);
}

// Only simulation ticks pass a positive dt. Read-only probes never burn fuel.
export function powerReport(s:GameState,dt=0){
  const {tiles,regions,offline,byTile,bySorter,nodes,edges,covering}=network(s);
  const pilot=receivers.get(s);
  const charge=s.charge??60,capacity=flightProfile(s).capacity;
  const local=pilot&&charge<capacity?covering([pilot]):undefined;
  settle(s,offline,dt);
  let supply=0,demand=offline.demand,served=0,mechKW=0;
  for(const r of regions){
    settle(s,r,dt);
    // Take surplus after machines and freight. Never trigger battery
    // discharge or turn the pilot into a cause of brownouts.
    if(r===local&&r.supply>r.demand){
      mechKW=Math.min(MECH_GRID_KW,r.supply-r.demand,(capacity-charge)*1000/(dt||STEP));
      r.demand=Math.min(r.supply,r.demand+mechKW);
      if(dt>0)s.charge=Math.min(capacity,charge+mechKW*dt/1000);
    }
    supply+=r.supply;demand+=r.demand;served+=Math.min(r.supply,r.demand);
  }
  const total={supply,demand,eff:demand?served/demand:1};
  return {tiles,regions,offline,byTile,bySorter,nodes,edges,total,mechKW};
}
export type GridReport=ReturnType<typeof powerReport>;
export const powerStats=(s:GameState)=>powerReport(s).total;

function homePlanet(state:GameState){
  return state.galaxy?.systems.find(system=>system.id===state.galaxy?.homeSystemId)?.planets[0];
}

/** Current generated output of a renewable generator at a surface tile. */
export function renewableOutputKW(state:GameState,tile:import('./types').PowerTile){
  const rated=-BUILDINGS[tile.type].power;
  const planet=homePlanet(state);
  if(tile.type==='wind') return rated*windEfficiency(planet);
  // Match the tile-centre normal used by geo/sphere.ts and the mirrored
  // longitude used by the 3D surface. This keeps the power simulation aligned
  // with the visible day/night terminator.
  const longitude=((MAP_W-.5-tile.x)/MAP_W)*Math.PI*2;
  const latitude=Math.PI*.5-((tile.y+.5)/MAP_H)*Math.PI;
  return rated*solarEfficiency(planet,state.time,longitude,latitude,
    state.galaxy?.systems.find(system=>system.id===state.galaxy?.homeSystemId));
}

export function planetWindPercent(state:GameState){
  return Math.round(windEfficiency(homePlanet(state))*100);
}

export function isGenerator(tile:Tile):tile is GeneratorTile{
  return tile.type==='thermal'||tile.type==='nuclear'||tile.type==='fusionPlant';
}

function generatorKW(state:GameState,tile:BufferTile,dt:number){
  const rated=(id:ItemId)=>-BUILDINGS[tile.type].power*(ITEMS[id].fuel?.powerFactor??1);
  if(dt===0)return tile.fire?rated(tile.fire.id):0;
  if(!tile.fire){
    const id=(Object.keys(tile.inbuf) as ItemId[]).find(item=>ITEMS[item]?.fuel?.plant===tile.type&&(tile.inbuf[item]??0)>0);
    if(id){
      tile.inbuf[id]!--;
      tile.fire={id,mj:ITEMS[id].fuel!.mj};
      record(state,'used',id);
    }
  }
  if(!tile.fire){tile.outputKW=0;return 0;}
  let queued=Object.values(tile.outbuf).reduce((sum,n)=>sum+(n??0),0);
  for(const id of Object.keys(tile.inbuf) as ItemId[]){
    if(ITEMS[id]?.fuel?.plant!==tile.type||!tile.inbuf[id]||queued>=MACHINE_OUT_CAP)continue;
    const moved=Math.min(tile.inbuf[id]!,MACHINE_OUT_CAP-queued);
    tile.inbuf[id]!-=moved;tile.outbuf[id]=(tile.outbuf[id]??0)+moved;queued+=moved;
  }
  const output=Math.min(rated(tile.fire.id),tile.fire.mj*1000/dt);
  if(dt>0){
    tile.fire.mj=Math.max(0,tile.fire.mj-output*dt/1000);
    if(tile.fire.mj<=1e-9)delete tile.fire;
  }
  tile.outputKW=output;
  return output;
}

function settle(state:GameState,region:Region,dt:number) {
  let supply = 0;
  let demand = region.sorters.reduce((sum,arm)=>sum+sorterPower(arm.tier??1),0);
  const charging:{tower:import('./types').TowerTile;kw:number}[]=[];
  let towerKW=0;
  const sources:MachineTile[]=[];
  for (const tile of region.tiles) {
    const building = BUILDINGS[tile.type];
    if (!building) continue;
    if(isTower(tile)){
      const gap=specs[tile.type].mj-tile.energy;
      if(gap>1e-9){
        const kw=Math.min(building.power,dt?gap*1000/dt:Infinity);
        charging.push({tower:tile,kw});towerKW+=kw;
      }
      continue;
    }
    if(tile.type==='exchange'){
      if(tile.recipe==='discharge'){
        if(dt>0)tile.working=false;
        if((tile.progress>0||tile.inbuf.battery_charge)&&outbufCount(tile)<MACHINE_OUT_CAP)sources.push(tile);
        continue;
      }
      if(tile.recipe!=='battery_charge'||!tile.inbuf.battery_pack||outbufCount(tile)>=MACHINE_OUT_CAP)continue;
    }
    if(isGenerator(tile)) supply+=generatorKW(state,tile,dt);
    else if(tile.type==='wind'||tile.type==='solar') supply += renewableOutputKW(state,tile);
    else if (building.power < 0) supply += -building.power;
    else if(tile.type==='lab'){
      demand+=machinePower('lab',tile.tier??1);
      if(tile.floors)for(const lab of tile.floors)demand+=machinePower('lab',lab.tier??1);
    }
    else if (building.power > 0) demand += machinePower(tile.type,'tier' in tile?tile.tier??1:1);
  }
  for(const source of sources){
    const rate=machinePower('exchange',source.tier??1);
    const remaining=(1-source.progress)*capacityMJ*1000;
    const kw=Math.min(rate,Math.max(0,demand-supply),dt?remaining/dt:Infinity);
    supply+=kw;
    if(dt>0){
      source.working=kw>0;
      if(!kw)continue;
      if(!source.progress){
        source.inbuf.battery_charge!--;
        record(state,'used','battery_charge');
      }
      source.progress+=dt*kw/(capacityMJ*1000);
      if(source.progress>=1-1e-9){
        source.progress=0;
        source.outbuf.battery_pack=(source.outbuf.battery_pack??0)+1;
        record(state,'made','battery_pack');
      }
    }
  }
  // Towers share surplus proportionally. Their capacitors never drain grid batteries.
  const draw=Math.min(towerKW,Math.max(0,supply-demand));
  if(dt&&draw>0)for(const {tower,kw} of charging)
    tower.energy=Math.min(specs[tower.type].mj,tower.energy+dt*kw*draw/towerKW/1000);
  demand+=draw;
  region.supply=supply; region.demand=demand;
  region.eff=demand>0?Math.min(1,supply/demand):1;
}

function outbufCount(tile: MachineTile): number {
  let count = 0;
  for (const item of Object.keys(tile.outbuf) as ItemId[]) count += tile.outbuf[item] ?? 0;
  return count;
}

// Prefer the closest ring edge so adjacent circuits can be inspected separately.
export function fieldAt(s:GameState,p:Point,visible:readonly Tile[]){
  let hit:Tile|undefined,nearest=.68;
  for(const n of visible){
    const gap=Math.abs(distance(s,p,n)-field(n.type));
    if(gap<nearest){nearest=gap;hit=n;}
  }
  return hit;
}
