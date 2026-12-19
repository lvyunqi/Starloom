import { validParcels } from './orbit';
// Deterministic simulation logic. This module has no browser or rendering dependencies.
import {
  BELT_GAP,
  BELT_SPEED,
  INDUSTRY_RATE, upgradeTech,
  INDUSTRY_RECIPE_TIER,
  INDUSTRY_UPGRADE_COST,
  BUILDINGS,
  DIRS,
  EJECTOR_CAP,
  HAND_RECIPES,
  ITEMS,
  MACHINE_OUT_CAP,
  MAP_H,
  MAP_W,
  RECIPES,
  SAIL_GOAL,
  START_BUILDINGS,
  START_INV,
  START_RECIPES,
  TECHS,
  TECH_REQUIRES,
} from './data.js';
import {MINER_TIME,EJECTOR_TIME,PAD_TIME,SORTER_TIME,PAYLOAD,machinePower,capacityMJ} from './rates';
import {advanceFreight,isTower,bayFor,busy,specs,newTower,towerStock} from './freight';
import { advanceRockets,flightSeconds,goal,reserved } from './expedition';
import {pitch,initRings,gridNeighbor,type Rings} from './rings';
import {onShore} from './coast';
import { validGeology } from './deposits';
import { harvest, extract } from './mining';
import { detachSorter, accepts, acceptsAt, connections, invalidateLinks, lane } from './logistics.js';
import { coversDeposit } from './clearance';
import { span } from './layout';
import { beltRun,downstream,paths,remainingLanes,sorterTile } from './logistics';
import { BAG,bag,bins,canReturn,fits,receiving,work } from './inventory';
import { machineStatus, record, startWindow } from './production.js';
import { migrateGeology, generateMap } from './mapgen.js';
import { generateGalaxy, upgradeGalaxy, type WorldSettings } from './galaxy.js';
import { solarEfficiency, windEfficiency } from './astronomy.js';
export { generateMap } from './mapgen.js';
import type {
  BeltTile,
  BufferTile,
  GeneratorTile,
  BuildingId,
  Direction,
  GameEvent,
  GameState,
  GeneratedMap,
  Inventory,
  ItemId,
  MachineTile,
  MachineType,
  OperationResult,
  RecipeId,
  Sorter,
  Tech,
  TechId,
  Tile,
} from './types.js';

export const START_X = 24;
export const START_Y = 18;
export {MINER_TIME,EJECTOR_TIME};

export interface Neighbor { x: number; y: number }
export interface PlaceOptions { wide?:boolean; dir?: Direction; recipe?: RecipeId }
export interface PowerStats { supply: number; demand: number; eff: number }
export interface ResearchResult extends OperationResult {}
export interface PlacementResult extends OperationResult { tile?: Tile }
export interface RemovalResult extends OperationResult { refund?: Inventory }
export interface CollectionResult extends OperationResult { collected: number }
export interface LoadResult extends OperationResult { state?: GameState }

export const key = (x: number, y: number): string => `${x},${y}`;

export function inBounds(x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;
}

/** Returns the adjacent grid coordinate, wrapping longitude and clipping latitude. */
export function neighbor(x: number, y: number, dir: number,rings?:Rings): Neighbor | null {
  if (!Number.isInteger(dir) || dir < 0 || dir > 3) return null;
  return gridNeighbor(x,y,dir,rings);
}

export function getMap(state: GameState): GeneratedMap {
  if (!state._map) {
    migrateResearch(state);
    const settings=state.world;
    const factor=Math.min(3,Math.max(.25,settings?.resourceMultiplier??1));
    const galaxy=generateGalaxy(state.seed, settings);
    if(!state.galaxy?.systems?.[0]?.planets?.[0]) state.galaxy=galaxy;
    else state.galaxy=upgradeGalaxy(state.galaxy, galaxy);
    if(!state.geology) {
      state.geology=migrateGeology(state);
      // Old saves contain indicative survey figures only. Keep star positions.
      for(const [i,system] of state.galaxy.systems.entries())
        system.planets.forEach((p,j)=>{const next=galaxy.systems[i]?.planets[j]; if(next?.type===p.type) p.resources=next.resources;});
    }
    initRings(state);
    state._map=generateMap(state.seed,state.expandedAt,factor,state.geology,state.gridWidth===MAP_W);
    state._map.ecology=settings?.ecology;
    for(const system of state.galaxy.systems) for(const p of system.planets) delete p.resources.water;
    state.galaxy.systems[0].planets[0].resources=state._map.resourceTotals!;
  }
  return state._map;
}

export function newGame(seed = 20261216, world: Partial<WorldSettings> = {}): GameState {
  const settings: WorldSettings = {
    galaxySize: world.galaxySize ?? 'standard',
    resourceMultiplier: world.resourceMultiplier ?? 1,
    ecology: world.ecology ?? 'varied',
  };
  const state: GameState = {
    version: 1,
    geology:{spent:{},veins:true}, charge:60,
    chambers:Array.from({length:6},()=>null),
    seed,
    world: settings,
    galaxy: generateGalaxy(seed, settings),
    time: 0,
    inv: { ...START_INV },
    tiles: {},
    researchVersion: 2,
    done: [],
    active: null,
    dyson: { sails: 0 },
    flags: { victory: false, victoryAt: null, tutorial: true },
    stats: { placed: 0, removed: 0, delivered: 0, launched: 0 },
    milestones: {},
    events: [],
    hand: null,
  };
  state.tiles[key(START_X, START_Y)] = {
    type:'storage',x:START_X,y:START_Y,slots:{},capacity:24,stacked:0,pulse:0,
  };
  return state;
}

// 1.20 bundled whole recipe families into a single research payment.
const legacyUnlocks:Partial<Record<TechId,TechId[]>>={
  chemistry:['carbon_materials','battery_engineering'],
  precision:['electronics','processor_design','photonics','propulsion'],
  fusion:['fusion_reactor','magnetic_confinement','fusion_propulsion'],
  curvature:['gravity_optics','phase_navigation','warp_engineering','spacetime_matrix'],
  orbital:['orbital_frame','orbital_nodes','solar_collection','launch_vehicle'],
  industrial_2:['logistics_2'], industrial_3:['logistics_3']
};
function migrateResearch(s:GameState) {
  if(s.researchVersion===2)return;
  const known=new Set(s.done);
  for(const id of s.done)for(const child of legacyUnlocks[id]??[])known.add(child);
  if(s.active && legacyUnlocks[s.active.id])s.active.legacyBundle=true;
  s.done=[...known];
  s.researchVersion=2;
}

// Unlocks and research
export function unlocked(state: GameState): { buildings: Set<BuildingId>; recipes: Set<RecipeId> } {
  const buildings = new Set<BuildingId>(START_BUILDINGS);
  const recipes = new Set<RecipeId>(START_RECIPES);
  for (const tech of TECHS) {
    if (!state.done.includes(tech.id)) continue;
    for (const building of tech.unlocks.buildings ?? []) buildings.add(building);
    for (const recipe of tech.unlocks.recipes ?? []) recipes.add(recipe);
  }
  return { buildings, recipes };
}

export function techById(id: string): Tech | null {
  return TECHS.find((tech) => tech.id === id) ?? null;
}

export function canResearch(state: GameState, id: string): ResearchResult {
  const tech = techById(id);
  if (!tech) return { ok: false, reason: '没有这项科技' };
  if (state.done.includes(tech.id)) return { ok: false, reason: '已经完成' };
  if (state.active) {
    return { ok: false, reason: state.active.id === tech.id ? '正在研究中' : '另一项研究正在进行' };
  }
  for (const prerequisite of TECH_REQUIRES[tech.id] ?? []) {
    if (!state.done.includes(prerequisite)) {
      return { ok: false, reason: `需要先完成：${techById(prerequisite)?.name ?? prerequisite}` };
    }
  }
  for (const item of Object.keys(tech.cost) as ItemId[]) {
    const amount = tech.cost[item] ?? 0;
    const owned = state.inv[item] ?? 0;
    if (owned < amount) return { ok: false, reason: `缺少：${ITEMS[item].name} ×${amount - owned}` };
  }
  return { ok: true };
}

export function startResearch(state: GameState, id: string): ResearchResult {
  const check = canResearch(state, id);
  if (!check.ok) return check;
  const tech = techById(id);
  if (!tech) return { ok: false, reason: '没有这项科技' };
  for (const item of Object.keys(tech.cost) as ItemId[]) state.inv[item] = (state.inv[item] ?? 0) - (tech.cost[item] ?? 0);
  state.active = { id: tech.id, remaining: tech.time, total: tech.time };
  return { ok: true };
}

function completeResearch(state: GameState): void {
  const active = state.active;
  if (!active) return;
  state.done.push(active.id);
  if(active.legacyBundle)for(const id of legacyUnlocks[active.id]??[]){
    if(!state.done.includes(id))state.done.push(id);
  }
  state.active = null;
  state.events.push({ kind: 'tech', id: active.id });
}

// Power
export function powerStats(state:GameState):PowerStats {
  return grid(state,0);
}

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

function isGenerator(tile:Tile):tile is GeneratorTile{
  return tile.type==='thermal'||tile.type==='nuclear'||tile.type==='fusionPlant';
}

function generatorKW(state:GameState,tile:BufferTile,dt:number){
  const rated=-BUILDINGS[tile.type].power;
  if(dt===0){tile.outputKW=tile.fire?rated:0;return tile.outputKW;}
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
  const output=dt>0?Math.min(rated,tile.fire.mj*1000/dt):rated;
  if(dt>0){
    tile.fire.mj=Math.max(0,tile.fire.mj-output*dt/1000);
    if(tile.fire.mj<=1e-9)delete tile.fire;
  }
  tile.outputKW=output;
  return output;
}

function grid(state:GameState,dt:number):PowerStats {
  let supply = 0;
  let demand = 0;
  const charging:{tower:import('./types').TowerTile;kw:number}[]=[];
  let towerKW=0;
  const sources:MachineTile[]=[];
  for (const tile of Object.values(state.tiles)) {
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
  return { supply, demand, eff: demand <= 0 ? 1 : Math.min(1, supply / demand) };
}

// Placement and inventory
export function canPlace(state: GameState, type: BuildingId, x: number, y: number, facing: Direction = 1): OperationResult {
  const building = BUILDINGS[type];
  if (!building) return { ok: false, reason: '未知建筑' };
  if (!inBounds(x, y)) return { ok: false, reason: '超出星球边界' };
  if(x%pitch(y,state.geology?.rings)) return {ok:false,reason:'未对齐当前纬圈'};
  if (state.tiles[key(x, y)]) return { ok: false, reason: '这里已经有建筑了' };
  if(state.gridWidth && coversDeposit(getMap(state),type,x,y,span(type))) return {ok:false,reason:'矿点占用'};
  const available = unlocked(state);
  if (!available.buildings.has(type)) return { ok: false, reason: `尚未解锁：${building.name}` };
  if(type==='pump' && !onShore(getMap(state),x,y,facing)) return {ok:false,reason:'机身放在岸上，旋转使背面吸水管朝水'};
  if(type==='well'&&!harvest(getMap(state),{type,x,y}).ore)return {ok:false,reason:'无可采原油'};
  if (type === 'miner' && !harvest(getMap(state),{x,y,facing}).ore) {
    return { ok: false, reason: '采集扇区内无矿脉，旋转或移近矿区' };
  }
  if(state.kits) return (state.kits[type]??0)>0?{ok:true}:{ok:false,reason:building.short+'库存不足'};
  for (const item of Object.keys(building.cost) as ItemId[]) {
    const amount = building.cost[item] ?? 0;
    const owned = state.inv[item] ?? 0;
    if (owned < amount) return { ok: false, reason: `材料不足：${ITEMS[item].name} ×${amount - owned}` };
  }
  return { ok: true };
}

export function newMachine(type: MachineType, x: number, y: number, recipe: RecipeId | null = null): MachineTile {
  return { type, x, y, tier:1, recipe, inbuf: {}, outbuf: {}, progress: 0, working: false };
}

export function upgradeIndustry(state: GameState, tile: Tile, sorterIndex?: number): OperationResult {
  const logisticsTarget=sorterIndex!==undefined||tile.type==='belt';
  let target: BeltTile | MachineTile | Sorter;
  if (sorterIndex !== undefined) {
    const sorter = state.sorters?.[sorterIndex];
    if (!sorter) return { ok: false, reason: '分拣器不存在' };
    target = sorter;
  } else if (tile.type === 'belt' || 'recipe' in tile) {
    target = tile as BeltTile | MachineTile;
  } else {
    return { ok: false, reason: '该设备不能升级' };
  }

  const tier = target.tier ?? 1;
  if (tier >= 3) return { ok: false, reason: '已达到 III 级' };
  const next = (tier + 1) as 2 | 3;
  const tech=upgradeTech(logisticsTarget,next);
  if (!state.done.includes(tech)) {
    const techName = TECHS.find(entry => entry.id === tech)?.name ?? tech;
    return { ok: false, reason: `需先研究「${techName}」` };
  }

  const cost = INDUSTRY_UPGRADE_COST[next];
  for (const id of Object.keys(cost) as ItemId[]) {
    const required = cost[id] ?? 0;
    const available = state.inv[id] ?? 0;
    if (available < required) return { ok: false, reason: `材料不足：${ITEMS[id].name} ×${required - available}` };
  }
  for (const id of Object.keys(cost) as ItemId[]) state.inv[id] = (state.inv[id] ?? 0) - (cost[id] ?? 0);
  target.tier = next;
  return { ok: true };
}

export function place(state: GameState, type: BuildingId, x: number, y: number, options: PlaceOptions = {}): PlacementResult {
  const check = canPlace(state, type, x, y, options.dir);
  if (!check.ok) return check;

  let recipe = options.recipe ?? null;
  if (recipe) {
    const recipeDef = RECIPES[recipe];
    if (INDUSTRY_RECIPE_TIER[recipe] || !recipeDef || recipeDef.building !== type || !unlocked(state).recipes.has(recipe)) recipe = null;
  }
  const cost = BUILDINGS[type].cost;
  if(state.kits) state.kits[type]!--;
  else for (const item of Object.keys(cost) as ItemId[]) state.inv[item] = (state.inv[item] ?? 0) - (cost[item] ?? 0);

  let tile: Tile;
  if (type === 'belt') {
    const dir = options.dir ?? 1;
    tile = { type: 'belt', x, y, tier: 1, dir, items: [] };
  } else if(type==='tower'||type==='relay'){
    tile=newTower(type,x,y);
  } else if (type === 'storage') {
    tile = { type: 'storage', x, y, slots: {}, capacity: 24, stacked: 0, pulse: 0 };
  } else if (type === 'wind' || type === 'solar') {
    tile = { type, x, y };
  } else if(type==='thermal'||type==='nuclear'||type==='fusionPlant'){
    tile={type,x,y,stock:{},inbuf:{},outbuf:{}};
  } else if(type==='tank'){
    tile={type,x,y,stock:{},inbuf:{},outbuf:{}};
  } else {
    tile = newMachine(type, x, y, type === 'miner' ? null : recipe);
  }
  const step=pitch(y,state.geology?.rings);
  if(step>1) tile.pitch=step;
  if(options.wide) tile.wide=true;
  if(tile.type!=='belt') tile.facing=options.dir ?? 1;
  state.tiles[key(x, y)] = tile;
  state.stats.placed += 1;
  if (BUILDINGS[type].power > 0 && powerStats(state).eff < 1) state.events.push({ kind: 'power' });
  return { ok: true, tile };
}

function refundItems(state: GameState, items: Inventory): void {
  for (const item of Object.keys(items) as ItemId[]) {
    const amount = items[item] ?? 0;
    if (amount > 0) state.inv[item] = (state.inv[item] ?? 0) + amount;
  }
}

function beltReturns(belts:BeltTile[]) {
  const load:Record<string,number>={belt:belts.length};
  for(const b of belts) for(const it of b.items) load[it.id]=(load[it.id]??0)+1;
  return load;
}
export function canRemove(s:GameState,tiles:Tile[]) {
  if(tiles.some(t=>isTower(t)&&busy(s,key(t.x,t.y))))return false;
  if(!s.kits) return true;
  const chosen=new Set(tiles);
  const arms=s.sorters?.filter(f=>chosen.has(sorterTile(s,f.from,f.fromStorey)!)||chosen.has(sorterTile(s,f.to,f.toStorey)!))??[];
  const load:Record<string,number>={sorter:arms.length};
  function add(items:Inventory|Record<string,number>) {
    for(const [id,n] of Object.entries(items)) load[id]=(load[id]??0)+(n??0);
  }
  for(const f of arms) if(f.cargo) add({[f.cargo.id]:1});
  for(const t of tiles) {
    if(t.type==='belt') {add(beltReturns([t]));continue;}
    load[t.type]=(load[t.type]??0)+(t.type==='storage'?bins(t).length:1);
    if(t.type==='storage') bins(t).forEach(add);
    if(isTower(t))add(towerStock(t));
    if(t.type==='tank')add(t.stock);
    if('inbuf' in t) {add(t.inbuf);add(t.outbuf);if('recipe' in t&&t.recipe==='discharge'&&t.progress>0)add({battery_pack:1});}
    if(isGenerator(t)&&t.fire)add({[t.fire.id]:1});
  }
  return canReturn(s,load);
}

export function remove(state: GameState, x: number, y: number): RemovalResult {
  const tileKey = key(x, y);
  const tile = state.tiles[tileKey];
  if (!tile) return { ok: false, reason: '这里没有建筑' };
  return removeSelection(state,[tile]);
}

export function removeSelection(state:GameState,tiles:Tile[]):RemovalResult {
  const chosen=new Set(tiles);
  const cells=new Set<Tile>();
  for(const t of chosen) {
    const cell=state.tiles[key(t.x,t.y)];
    if(!cell || (cell!==t && !(cell.type==='belt' && t.type==='belt' && paths(cell).includes(t))))
      return {ok:false,reason:'选区已变化'};
    cells.add(cell);
  }
  if(tiles.some(t=>isTower(t)&&busy(state,key(t.x,t.y))))return {ok:false,reason:'物流塔仍有在途航班'};
  if(!chosen.size || !canRemove(state,[...chosen])) return {ok:false,reason:'背包空间不足，无法回收'};
  const refund: Inventory = {};
  const add = (item: ItemId, amount: number): void => {
    if (amount > 0) refund[item] = (refund[item] ?? 0) + amount;
  };
  for(const tile of chosen) {
  if(state.kits) state.kits[tile.type]=(state.kits[tile.type]??0)+(tile.type==='storage'?bins(tile).length:1);
  else for (const item of Object.keys(BUILDINGS[tile.type].cost) as ItemId[]) add(item, BUILDINGS[tile.type].cost[item] ?? 0);
  if (tile.type === 'belt') {
    for (const item of tile.items) add(item.id, 1);
  } else if(isTower(tile))refundItems(state,towerStock(tile));
  else if(tile.type==='tank'){
    refundItems(state,tile.stock);refundItems(state,tile.inbuf);refundItems(state,tile.outbuf);
  }
  else if(tile.type==='storage') {
    for(const bin of bins(tile)) refundItems(state,bin);
  } else if ('inbuf' in tile) {
    if('recipe' in tile&&tile.recipe==='discharge'&&tile.progress>0)add('battery_pack',1);
    for (const item of Object.keys(tile.inbuf) as ItemId[]) add(item, tile.inbuf[item] ?? 0);
    for (const item of Object.keys(tile.outbuf) as ItemId[]) add(item, tile.outbuf[item] ?? 0);
    if(isGenerator(tile)&&tile.fire)add(tile.fire.id,1);
  }
  }
  refundItems(state, refund);
  for(let i=(state.sorters?.length ?? 0)-1;i>=0;i--) {
    const f=state.sorters![i];
    if(chosen.has(sorterTile(state,f.from,f.fromStorey)!)||chosen.has(sorterTile(state,f.to,f.toStorey)!)) detachSorter(state,i);
  }
  for(const cell of cells) {
    const k=key(cell.x,cell.y);
    const remaining=cell.type==='belt' && remainingLanes(cell,chosen);
    if(remaining) state.tiles[k]=remaining;
    else delete state.tiles[k];
  }
  state.stats.removed += chosen.size;
  return { ok: true, refund };
}

export function setRecipe(state: GameState, x: number, y: number, recipeId: RecipeId): OperationResult {
  const tile = state.tiles[key(x, y)];
  if (!tile || !('recipe' in tile)) return { ok: false, reason: '这里没有可设置配方的机器' };
  if(tile.recipe==='discharge'&&tile.progress>0)return {ok:false,reason:'电池放电中'};
  const recipe = RECIPES[recipeId];
  if (!recipe || recipe.building !== tile.type) return { ok: false, reason: '该建筑不能生产这个配方' };
  if (!unlocked(state).recipes.has(recipeId)) return { ok: false, reason: '配方尚未解锁' };
  const minimum=INDUSTRY_RECIPE_TIER[recipeId]??1;
  if((tile.tier??1)<minimum) return {ok:false,reason:`该配方需要 ${minimum===2?'II':'III'} 级设备`};
  // Divert incompatible loads already on the way when changing recipes.
  const diverted=(state.sorters??[]).filter(f=>f.to===key(x,y) && f.cargo && !recipe.in[f.cargo.id]);
  const loads:Inventory={};
  for(const f of diverted) {
    const id=f.cargo!.id;
    loads[id]=(loads[id]??0)+1;
  }
  if(!canReturn(state,tile.inbuf,tile.outbuf,loads)) return {ok:false,reason:'背包空间不足'};
  for(const f of diverted) delete f.cargo;
  refundItems(state,loads);
  refundItems(state, tile.inbuf);
  refundItems(state, tile.outbuf);
  tile.inbuf = {};
  tile.outbuf = {};
  tile.progress = 0;
  tile.recipe = recipeId;
  invalidateLinks(state);
  tile.working = false;
  return { ok: true };
}

export function collectOutputs(state: GameState, x: number, y: number): CollectionResult {
  const tile = state.tiles[key(x, y)];
  if (!tile || !('outbuf' in tile)) return { ok: false, collected: 0 };
  let collected = 0;
  for (const item of Object.keys(tile.outbuf) as ItemId[]) {
    const amount = tile.outbuf[item] ?? 0;
    if (amount > 0) {
      if(state.kits && !fits(bag(state),item,amount,BAG)) continue;
      state.inv[item] = (state.inv[item] ?? 0) + amount;
      delete tile.outbuf[item];
      collected += amount;
    }
  }
  return { ok: true, collected };
}

export function setBeltDir(state: GameState, x: number, y: number, dir: number): OperationResult {
  const tile = state.tiles[key(x, y)];
  if (!tile || tile.type !== 'belt') return { ok: false, reason: '这里没有传送带' };
  if (tile.bridge && dir % 2 !== tile.dir % 2) return { ok: false, reason: '先拆除上层' };
  if (!Number.isInteger(dir) || dir < 0 || dir > 3) return { ok: false, reason: '传送带方向无效' };
  tile.dir = dir as Direction;
  invalidateLinks(state);
  return { ok: true };
}

export function rotateBelt(state: GameState, x: number, y: number): OperationResult {
  const tile = state.tiles[key(x, y)];
  if (!tile || tile.type !== 'belt') return { ok: false, reason: '这里没有传送带' };
  return setBeltDir(state, x, y, (tile.dir + (tile.bridge ? 2 : 1)) % 4);
}

export function changeBridge(s: GameState, t: BeltTile, action: 'add' | 'reverse' | 'remove'): OperationResult {
  if (s.tiles[key(t.x,t.y)] !== t) return {ok:false};
  const cost = BUILDINGS.belt.cost;
  if (action === 'add' && !t.bridge) {
    if(t.level || t.rise || t.decks?.length) return {ok:false,reason:'仅独立地面带可架桥'};
    const ids = Object.keys(cost) as ItemId[];
    if(s.kits) {
      if(!s.kits.belt) return {ok:false,reason:'传送带库存不足'};
      s.kits.belt--;
    } else if (ids.some(id => (s.inv[id] ?? 0) < cost[id]!)) return {ok:false,reason:'传送带材料不足'};
    if(!s.kits) for (const id of ids) s.inv[id] = s.inv[id]! - cost[id]!;
    t.bridge = { type:'belt', elevated:true, pitch:t.pitch, x:t.x, y:t.y, dir:(t.dir + 1) % 4 as Direction, items:[] };
  } else if (action === 'reverse' && t.bridge) {
    t.bridge.dir = (t.bridge.dir + 2) % 4 as Direction;
  } else if (action === 'remove' && t.bridge) {
    if(!canReturn(s,beltReturns([t.bridge]))) return {ok:false,reason:'背包空间不足'};
    if(s.kits) s.kits.belt=(s.kits.belt??0)+1; else refundItems(s,cost);
    for (const it of t.bridge.items) addItem(s,it.id);
    delete t.bridge;
  } else return {ok:false};
  invalidateLinks(s);
  return {ok:true};
}

function inbufCount(tile: MachineTile): number {
  let count = 0;
  for (const item of Object.keys(tile.inbuf) as ItemId[]) count += tile.inbuf[item] ?? 0;
  return count;
}

function outbufCount(tile: MachineTile): number {
  let count = 0;
  for (const item of Object.keys(tile.outbuf) as ItemId[]) count += tile.outbuf[item] ?? 0;
  return count;
}

/** Accept one item into a tile from a belt or another machine. */
function acceptItem(state: GameState, tile: Tile, id: ItemId,storey=0): boolean {
  if (!acceptsAt(tile, id,storey)) return false;
  if(isTower(tile)){
    const bay=bayFor(tile,id);
    if(bay)bay.stock++;
    else tile.dock[id]=(tile.dock[id]??0)+1;
    state.stats.delivered++;
    record(state,'stored',id);
    return true;
  }
  if (tile.type === 'storage') {
    const bin=storey>0?bins(tile)[storey]:receiving(tile,id);
    if(!bin) return false;
    bin[id]=(bin[id]??0)+1; tile.pulse=1; state.stats.delivered++; record(state,'stored',id); return true;
  }
  if(tile.type==='tank'){
    tile.stock[id]=(tile.stock[id]??0)+1;
    state.stats.delivered++;record(state,'stored',id);return true;
  }
  if (!('inbuf' in tile)) return false;
  tile.inbuf[id] = (tile.inbuf[id] ?? 0) + 1;
  return true;
}

function updateSorters(state:GameState,dt:number) {
  for(const arm of state.sorters??[]) {
    const cargo=arm.cargo;
    if(!cargo) continue;
    const dest=sorterTile(state,arm.to,arm.toStorey);
    if(!dest) continue;
    const next=Math.min(1,cargo.progress+dt/SORTER_TIME*INDUSTRY_RATE[arm.tier??1]);
    if(next<.77) { cargo.progress=next; continue; }
    const run=dest.type==='belt'?beltRun(state,dest):null;
    const p=run?(.5-run.start)/run.length:0;
    const blocked=dest.type==='belt'
      ? dest.items.some(it=>Math.abs(it.p-p)*run!.length<BELT_GAP)
      : !acceptsAt(dest,cargo.id,arm.toStorey??0);
    // Hold the load above the delivery shoe until there is space below.
    cargo.progress=blocked?.77:next;
    if(cargo.progress<1) continue;
    if(dest.type==='belt') {
      dest.items.push({id:cargo.id,p});
      dest.items.sort((a,b)=>b.p-a.p);
    } else if(!acceptItem(state,dest,cargo.id,arm.toStorey??0)) continue;
    delete arm.cargo;
  }
}

function updateBelts(state: GameState, dt: number): void {
  const belts = Object.values(state.tiles).filter((tile): tile is BeltTile => tile.type === 'belt');
  for(const t of belts.slice()) belts.push(...paths(t).slice(1));
  for (const belt of belts) {
    for(const link of connections(state).outgoing.get(belt) ?? []) {
      if(link.sorter?.cargo) continue;
      const run=beltRun(state,belt);
      const pick=belt.items.findIndex(it=>(link.sorter ? run.start+it.p*run.length>=.5 : it.p>=1) && acceptsAt(link.target,it.id,link.targetStorey??0));
      if(pick<0) continue;
      const {id,p,from}=belt.items[pick];
      if(link.sorter) link.sorter.cargo={id,progress:0,pickup:p,from};
      else if(!acceptItem(state,link.target,id,link.targetStorey??0)) continue;
      belt.items.splice(pick,1);
    }
    // Hand off items that reached the end of the belt.
    while (belt.items.length > 0) {
      let frontIndex = 0;
      for (let i = 1; i < belt.items.length; i += 1) {
        if (belt.items[i].p > belt.items[frontIndex].p) frontIndex = i;
      }
      const front = belt.items[frontIndex];
      if (front.p < 1 - 1e-9) break;
      const nextPosition = neighbor(belt.x, belt.y, belt.dir,state.geology?.rings);
      let accepted = false;
      if (nextPosition) {
        const cell = state.tiles[key(nextPosition.x, nextPosition.y)];
        const next = cell?.type === 'belt' ? downstream(belt,cell) : cell;
        if (next?.type === 'belt') {
          // A side feed joins at the grid edge, skipping any run inside a crate.
          const run=beltRun(state,next);
          const p=-run.start/run.length;
          if (next.dir !== (belt.dir + 2) % 4 && !next.items.some(item => Math.abs(item.p-p)*run.length < BELT_GAP)) {
            next.items.push({ id: front.id, p, from: (belt.dir + 2) % 4 as Direction });
            accepted = true;
          }
        }
      }
      if (!accepted) break;
      belt.items.splice(frontIndex, 1);
    }
  }
  // Move every item exactly once, regardless of the order belts were built.
  for (const belt of belts) {
    const {length}=beltRun(state,belt);
    for (const item of belt.items) item.p = Math.min(1, item.p + BELT_SPEED * INDUSTRY_RATE[belt.tier??1] * dt/length);
    belt.items.sort((a, b) => b.p - a.p);
    for (let i = 1; i < belt.items.length; i += 1) {
      const maximum = belt.items[i - 1].p - BELT_GAP/length;
      if (belt.items[i].p > maximum) belt.items[i].p = Math.max(0, maximum);
    }
  }
}

const outputCursor = new WeakMap<object, number>();

function pushStorage(state: GameState, tile: import('./types').StorageTile): void {
  const links=connections(state).outgoing.get(tile); if(!links) return;
  const offset=outputCursor.get(tile)??0;
  const layers=bins(tile);
  for(let i=0;i<links.length;i++) {
    const index=(offset+i)%links.length;
    const {target,entry,sorter,sourceStorey=0,targetStorey=0}=links[index];
    if(sorter?.cargo) continue;
    if(!sorter&&target.type!=='belt') continue;
    if(target.type==='belt'&&!sorter) {
      const {length}=beltRun(state,target);
      if(target.items.some(it=>it.p*length<BELT_GAP)) continue;
    }
    // Keep the legacy bottom outlet's overflow drain, but never drain a
    // floor with its own dedicated output through a competing ground belt.
    const bin=sourceStorey>0?layers[sourceStorey]:layers.find((layer,i)=>
      Object.values(layer).some(n=>n) && (!i || !links.some(l=>l.sourceStorey===i)));
    if(!bin) continue;
    const id=(Object.keys(bin) as ItemId[]).find(k=>bin[k]&&
      (!sorter||target.type==='belt'||acceptsAt(target,k,targetStorey)));
    if(!id) continue;
    if(sorter) sorter.cargo={id,progress:0};
    else (target as BeltTile).items.push({id,p:0,from:entry});
    bin[id]!--;
    outputCursor.set(tile,index+1);
  }
}

function pushTower(s:GameState,t:import('./types').TowerTile){
  for(const link of connections(s).outgoing.get(t)??[]){
    const arm=link.sorter;
    if(!arm||arm.cargo)continue;
    const bay=t.bays.find(b=>b.id===arm.filter&&b.stock>0);
    if(!bay||link.target.type!=='belt'&&!acceptsAt(link.target,bay.id,link.targetStorey??0))continue;
    bay.stock--;
    arm.cargo={id:bay.id,progress:0};
  }
}

function pushGenerator(state:GameState,tile:BufferTile){
  for(const item of Object.keys(tile.outbuf) as ItemId[]){
    if(!tile.outbuf[item])continue;
    for(const link of connections(state).outgoing.get(tile)??[]){
      const arm=link.sorter;
      if(arm){
        if(arm.cargo||link.target.type!=='belt'&&!acceptsAt(link.target,item,link.targetStorey??0))continue;
        arm.cargo={id:item,progress:0};
      }else if(link.target.type==='belt'){
        const run=beltRun(state,link.target),p=-run.start/run.length;
        if(link.target.items.some(it=>Math.abs(it.p-p)*run.length<BELT_GAP))continue;
        link.target.items.push({id:item,p,from:link.entry});
      }else if(!acceptItem(state,link.target,item,link.targetStorey??0))continue;
      tile.outbuf[item]!--;
      break;
    }
  }
}

function pushTank(state:GameState,tile:BufferTile){
  for(const item of Object.keys(tile.stock) as ItemId[]){
    if(!tile.stock[item])continue;
    for(const link of connections(state).outgoing.get(tile)??[]){
      const arm=link.sorter;
      if(arm){
        if(arm.cargo||link.target.type!=='belt'&&!acceptsAt(link.target,item,link.targetStorey??0))continue;
        arm.cargo={id:item,progress:0};
      }else if(link.target.type==='belt'){
        const run=beltRun(state,link.target),p=-run.start/run.length;
        if(link.target.items.some(it=>Math.abs(it.p-p)*run.length<BELT_GAP))continue;
        link.target.items.push({id:item,p,from:link.entry});
      }else if(!acceptItem(state,link.target,item,link.targetStorey??0))continue;
      tile.stock[item]!--;
      if(!tile.stock[item])delete tile.stock[item];
      break;
    }
  }
}

function pushOutputs(state: GameState, tile: MachineTile): void {
  for (const item of Object.keys(tile.outbuf) as ItemId[]) {
    if (!tile.outbuf[item]) continue;
    const links = connections(state).outgoing.get(tile);
    if (!links) continue;
    const ports=tile.type==='refinery'&&tile.recipe?Object.keys(RECIPES[tile.recipe].out):[];
    const offset = outputCursor.get(tile) ?? 0;
    for (let i = 0; i < links.length; i++) {
      const index = (offset + i) % links.length;
      const { target, entry, sorter } = links[index];
      // Keep co-products on dedicated sorters even when one belt backs up.
      if(ports.length===2&&ports[((sorter?.outlet??index)+Number(!!tile.swapOutputs))%2]!==item)continue;
      if(sorter) {
        if(sorter.cargo || (target.type!=='belt' && !acceptsAt(target,item,sorter.toStorey??0))) continue;
        sorter.cargo={id:item,progress:0};
      } else if (target.type === 'belt') {
        const run=beltRun(state,target);
        const p=-run.start/run.length;
        if (target.items.some(it => Math.abs(it.p-p)*run.length<BELT_GAP)) continue;
        target.items.push({ id: item, p, from: entry });
        target.items.sort((a,b)=>b.p-a.p);
      } else if (!acceptItem(state, target, item,links[index].targetStorey)) continue;
      tile.outbuf[item]!--;
      outputCursor.set(tile, index + 1);
      break;
    }
  }
}

function tickMachine(state: GameState, tile: MachineTile, dt: number, eff: number, map: GeneratedMap): void {
  if(tile.type==='exchange'&&tile.recipe==='discharge'){
    pushOutputs(state,tile);
    return;
  }
  const status = machineStatus(tile, map, eff);
  tile.working = status === 'running' || status === 'slow';
  if (!tile.working) {
    if (tile.type !== 'ejector') pushOutputs(state, tile);
    return;
  }
  if(tile.type==='launchpad'){
    if(state.dyson.sails<SAIL_GOAL||reserved(state)>=goal.rockets){tile.working=false;return;}
    tile.progress+=dt*eff*INDUSTRY_RATE[tile.tier??1]/PAD_TIME;
    while(tile.progress>=1-1e-9&&(tile.inbuf.rocket??0)>0&&(tile.inbuf.panel??0)>=PAYLOAD.panel&&reserved(state)<goal.rockets){
      tile.progress=Math.max(0,tile.progress-1);
      tile.inbuf.rocket!--;tile.inbuf.panel!-=PAYLOAD.panel;
      record(state,'used','rocket');record(state,'used','panel',PAYLOAD.panel);
      (state.rocketsInFlight??=[]).push(flightSeconds(state));
    }
    tile.progress%=1;
    return;
  }
  if(tile.type==='pump') {
    tile.progress+=dt*eff*INDUSTRY_RATE[tile.tier??1];
    while(tile.progress>=1-1e-9 && outbufCount(tile)<MACHINE_OUT_CAP) {
      tile.progress=Math.max(0,tile.progress-1);
      tile.outbuf.water=(tile.outbuf.water??0)+1;
      record(state,'made','water');
    }
    tile.progress%=1;
    pushOutputs(state,tile);
    return;
  }
  if (tile.type === 'miner'||tile.type==='well') {
    const head=harvest(map,tile);
    const ore=head.ore!;
    if (eff > 0) {
      tile.progress += dt * eff * head.rate * INDUSTRY_RATE[tile.tier??1] / (tile.type==='well'?1:MINER_TIME);
      while (tile.progress >= 1-1e-9) {
        tile.progress = Math.max(0,tile.progress-1);
        if(outbufCount(tile)>=MACHINE_OUT_CAP || !extract(state,map,tile,ore)) { tile.progress=0; break; }
        tile.outbuf[ore] = (tile.outbuf[ore] ?? 0) + 1;
        record(state, 'made', ore);
      }
    }
    pushOutputs(state, tile);
    return;
  }

  if (tile.type !== 'ejector') {
    const recipe = tile.recipe ? RECIPES[tile.recipe] : null;
    if (!recipe) { tile.working = false; return; }
    const outputAdded = Object.values(recipe.out).reduce((sum, n) => sum + n, 0);
    if (eff > 0) {
      tile.progress += dt * eff * INDUSTRY_RATE[tile.tier ?? 1] / recipe.time;
      while (tile.progress >= 1-1e-9) {
        tile.progress = Math.max(0,tile.progress-1);
        let canRunNow = true;
        for (const item of Object.keys(recipe.in) as ItemId[]) {
          if ((tile.inbuf[item] ?? 0) < (recipe.in[item] ?? 0)) { canRunNow = false; break; }
        }
        if (!canRunNow || outbufCount(tile) + outputAdded > MACHINE_OUT_CAP) break;
        for (const item of Object.keys(recipe.in) as ItemId[]) {
          tile.inbuf[item] = (tile.inbuf[item] ?? 0) - (recipe.in[item] ?? 0);
          record(state, 'used', item, recipe.in[item]);
        }
        for (const item of Object.keys(recipe.out) as ItemId[]) {
          tile.outbuf[item] = (tile.outbuf[item] ?? 0) + (recipe.out[item] ?? 0);
          record(state, 'made', item, recipe.out[item]);
        }
      }
    }
    pushOutputs(state, tile);
    return;
  }

  if (tile.type === 'ejector') {
    if ((tile.inbuf.solar_sail ?? 0) <= 0) { tile.working = false; return; }
    tile.working = eff > 0;
    if (eff > 0) {
      const speed = state.done.includes('sail_boost') ? 2 : 1;
      tile.progress += dt * eff * speed * INDUSTRY_RATE[tile.tier??1] / EJECTOR_TIME;
      while (tile.progress >= 1-1e-9) {
        tile.progress = Math.max(0,tile.progress-1);
        if ((tile.inbuf.solar_sail ?? 0) <= 0) break;
        tile.inbuf.solar_sail = (tile.inbuf.solar_sail ?? 0) - 1;
        state.dyson.sails += 1;
        state.stats.launched += 1;
        record(state, 'used', 'solar_sail');
        state.events.push({ kind: 'launch', x: tile.x, y: tile.y });
        if (state.dyson.sails >= SAIL_GOAL && !state.flags.victory) {
          state.flags.victory = true;
          state.flags.victoryAt = state.time;
          state.events.push({ kind: 'victory' });
        }
      }
    }
  }
}

/** Manually load up to `count` solar sails from the backpack into a nearby ejector (adjacent cardinal tile). */
export function loadEjector(state: GameState, x: number, y: number, count = 1): { ok: boolean; loaded: number; reason?: string } {
  const tile = state.tiles[key(x, y)];
  if (!tile || tile.type !== 'ejector') return { ok: false, loaded: 0, reason: '这里没有弹射器' };
  const have = state.inv.solar_sail ?? 0;
  if (have <= 0) return { ok: false, loaded: 0, reason: '背包缺少太阳帆' };
  const space = EJECTOR_CAP - (tile.inbuf.solar_sail ?? 0);
  if (space <= 0) return { ok: false, loaded: 0, reason: '弹射器已满 40/40' };
  const n = Math.max(0, Math.min(count, have, space));
  state.inv.solar_sail = have - n;
  tile.inbuf.solar_sail = (tile.inbuf.solar_sail ?? 0) + n;
  return { ok: true, loaded: n };
}

export function tick(state: GameState, dt: number): void {
  if (!Array.isArray(state.events)) state.events = [];
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  startWindow(state);
  state.time += dt;
  work(state,dt);

  advanceRockets(state,dt);
  const map = getMap(state);
  const eff = grid(state,dt).eff;
  advanceFreight(state,dt);
  updateSorters(state,dt);
  for(const tile of Object.values(state.tiles)){
    if(isGenerator(tile))pushGenerator(state,tile);
    else if(tile.type==='tank')pushTank(state,tile);
  }
  updateBelts(state, dt);
  for (const tile of Object.values(state.tiles)) {
    if(isTower(tile))pushTower(state,tile);
    else if (tile.type === 'storage') {
      if (tile.pulse > 0) tile.pulse = Math.max(0, tile.pulse - dt * 3.5);
      pushStorage(state,tile);
    } else if ('recipe' in tile) {
      tickMachine(state, tile, dt, eff, map);
    }
  }
  if (state.active) {
    state.active.remaining -= dt;
    if (state.active.remaining <= 1e-9) completeResearch(state);
  }
  if (state.hand) {
    const h = state.hand;
    h.remaining -= dt;
    if (h.remaining <= 0) {
      // finish one unit → add to inventory; start next queued unit if any
      addItem(state, h.recipe);
      state.events.push({ kind: 'craft', id: h.recipe });
      if (h.queue > 0) {
        // queue units were pre-paid; just start the next one
        h.queue -= 1; h.remaining = h.total;
      } else state.hand = null;
    }
  }
}

function addItem(state: GameState, id: ItemId): void {
  state.inv[id] = (state.inv[id] ?? 0) + 1;
}

/** Can the player handcraft the given item right now? Returns whether the recipe is unlocked, affordable and its per-unit cost. */
export function handcraftInfo(state: GameState, id: ItemId): { unlocked: boolean; have: boolean; time: number; in: Partial<Record<ItemId, number>>; need: TechId[] } | null {
  const rec = HAND_RECIPES.find((r) => r.id === id);
  if (!rec) return null;
  const need = rec.need ?? [];
  const okHech = !Object.hasOwn(INDUSTRY_RECIPE_TIER,id) && need.every((n) => state.done.includes(n));
  const have = Object.entries(rec.in).every(([k, n]) => (state.inv[k as ItemId] ?? 0) >= (n as number));
  return { unlocked: okHech, have, time: rec.time, in: rec.in, need };
}

/** Start (or queue another unit of) handcrafting in the backpack. Ingredients are consumed immediately. */
export function handcraft(state: GameState, id: ItemId): { ok: boolean; reason?: string } {
  const info = handcraftInfo(state, id);
  if (!info) return { ok: false, reason: '没有这个配方' };
  if (!info.unlocked) return { ok: false, reason: '前置科技未解锁' };
  if (!info.have) return { ok: false, reason: '材料不足' };
  if (state.hand && state.hand.recipe !== id) return { ok: false, reason: '背包正在合成其他物品' };
  for (const [k, n] of Object.entries(info.in)) state.inv[k as ItemId] = (state.inv[k as ItemId] ?? 0) - (n as number);
  if (state.hand) state.hand.queue += 1;
  else state.hand = { recipe: id, remaining: info.time, total: info.time, queue: 0 };
  return { ok: true };
}

/** Handcraft a batch of units; ingredients for every unit must be available. */
export function handcraftMany(state: GameState, id: ItemId, units: number): { ok: boolean; made: number; reason?: string } {
  let made = 0;
  for (let i = 0; i < units; i++) {
    const r = handcraft(state, id);
    if (!r.ok) return { ok: false, made, reason: r.reason };
    made++;
  }
  return { ok: true, made };
}

export function cancelHandcraft(state: GameState): void {
  if (!state.hand) return;
  const rec = HAND_RECIPES.find((r) => r.id === state.hand!.recipe);
  const pending = state.hand.queue + 1; // current + queued
  if (rec) for (const [k, n] of Object.entries(rec.in)) state.inv[k as ItemId] = (state.inv[k as ItemId] ?? 0) + (n as number) * pending;
  state.hand = null;
}

/** Fast-forward helper used by offline progress and tests. */
export function advance(state: GameState, seconds: number, step = 0.1): void {
  if (!Number.isFinite(seconds) || !Number.isFinite(step) || step <= 0) return;
  let remaining = seconds;
  while (remaining > 1e-9) {
    const dt = Math.min(step, remaining);
    tick(state, dt);
    remaining -= dt;
  }
}

export function drainEvents(state: GameState): GameEvent[] {
  const drained = state.events;
  state.events = [];
  return drained;
}

export function serialize(state: GameState): string {
  return JSON.stringify(state, (property: string, value: unknown) =>
    property === 'events' || property.startsWith('_') ? undefined : value,
  ) ?? '{}';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function loadFromJSON(text: string): LoadResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    return { ok: false, reason: '存档不是有效的 JSON' };
  }
  if (!isRecord(raw) || raw.version !== 1) return { ok: false, reason: '存档版本不兼容' };
  if (!isRecord(raw.tiles) || !isRecord(raw.inv) || !Array.isArray(raw.done)) {
    return { ok: false, reason: '存档内容不完整' };
  }
  if(!validGeology(raw.geology)) return {ok:false,reason:'矿点储量无效'};
  const state = raw as unknown as GameState;
  delete state._map;
  state.dyson = isRecord(raw.dyson) && typeof raw.dyson.sails === 'number' ? { sails: raw.dyson.sails } : { sails: 0 };
  state.flags = isRecord(raw.flags)
    ? {
      victory: raw.flags.victory === true,
      victoryAt: typeof raw.flags.victoryAt === 'number' ? raw.flags.victoryAt : null,
      tutorial: raw.flags.tutorial === true,
    }
    : { victory: false, victoryAt: null, tutorial: false };
  state.stats = isRecord(raw.stats)
    ? {
      placed: typeof raw.stats.placed === 'number' ? raw.stats.placed : 0,
      removed: typeof raw.stats.removed === 'number' ? raw.stats.removed : 0,
      delivered: typeof raw.stats.delivered === 'number' ? raw.stats.delivered : 0,
      launched: typeof raw.stats.launched === 'number' ? raw.stats.launched : 0,
    }
    : { placed: 0, removed: 0, delivered: 0, launched: 0 };
  state.events = [];
  state.chambers=Array.from({length:6},(_,index)=>{
    const slot=Array.isArray(raw.chambers)?raw.chambers[index]:null;
    if(!isRecord(slot)||typeof slot.id!=='string'||!ITEMS[slot.id as ItemId]?.fuel)return null;
    const count=typeof slot.count==='number'?Math.max(1,Math.min(99,Math.floor(slot.count))):0;
    return count?{id:slot.id as ItemId,count}:null;
  });
  state.core=isRecord(raw.core)&&typeof raw.core.id==='string'&&ITEMS[raw.core.id as ItemId]?.fuel&&typeof raw.core.mj==='number'&&raw.core.mj>0
    ?{id:raw.core.id as ItemId,mj:Math.min(ITEMS[raw.core.id as ItemId].fuel!.mj,raw.core.mj)}:undefined;
  state.burstCell=typeof raw.burstCell==='string'&&ITEMS[raw.burstCell as ItemId]?.boost?raw.burstCell as ItemId:undefined;
  state.burstCount=typeof raw.burstCount==='number'?Math.max(0,Math.min(50,Math.floor(raw.burstCount))):0;
  state.parcels=validParcels(raw.parcels)?raw.parcels:[];
  state.boostLeft=typeof raw.boostLeft==='number'?Math.min(15,Math.max(0,raw.boostLeft)):0;
  if (typeof raw.seed !== 'number' || !raw.seed) state.seed = 20261216;
  state.world = isRecord(raw.world)
    ? {
      galaxySize: raw.world.galaxySize === 'compact' || raw.world.galaxySize === 'vast' ? raw.world.galaxySize : 'standard',
      resourceMultiplier: typeof raw.world.resourceMultiplier === 'number' && Number.isFinite(raw.world.resourceMultiplier) ? raw.world.resourceMultiplier : 1,
      ecology: raw.world.ecology === 'frontier' || raw.world.ecology === 'abundant' ? raw.world.ecology : 'varied',
    }
    : { galaxySize: 'standard', resourceMultiplier: 1, ecology: 'varied' };
  if (!isRecord(raw.galaxy) || !Array.isArray(raw.galaxy.systems)) state.galaxy = generateGalaxy(state.seed, state.world);
  for (const [tileKey, value] of Object.entries(raw.tiles)) {
    if (!isRecord(value) || typeof value.type !== 'string') return { ok: false, reason: '存档建筑数据无效' };
    if (value.x === undefined || value.y === undefined) {
      const [xText, yText] = tileKey.split(',');
      const x = Number(xText);
      const y = Number(yText);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, reason: '存档建筑坐标无效' };
      value.x = x;
      value.y = y;
    }
    const tile=state.tiles[tileKey];
    const step=pitch(tile.y,state.geology?.rings);
    if(state.gridWidth!==320 && tile.x%step) return {ok:false,reason:'存档建筑未对齐纬圈'};
    const layers=tile.type==='belt'?[tile,...tile.bridge?[tile.bridge]:[],...Array.isArray(tile.decks)?tile.decks:[]]:[tile];
    for(const layer of layers) {
      if(!isRecord(layer)) return {ok:false,reason:'存档建筑数据无效'};
      if(step>1) layer.pitch=step;
      else delete layer.pitch;
    }
  }
  return { ok: true, state };
}
