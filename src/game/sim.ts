import {bagKey,gradeTech,recovered,replacement,returnDevice,unpack} from './fabrication';
import {floorAt,labReceiver,validFloors} from './labs';
import {DIVISIONS,fineBlocked,fineAligned,lengthOf} from './beltGrid';
import {powerReport,isGenerator,type GridReport} from './powerGrid';
import {clearTrees} from './harvest';
import {validFelled} from './forest';
import {spillBin,spillBelt,fall,validDrops,restoreBeltRemainder} from './drops';
import { validParcels } from './orbit';
import { validJobs,retireMatrixJobs } from './craftPlan';
// Deterministic simulation logic. This module has no browser or rendering dependencies.
import {
  BELT_GAP,
  BELT_SPEED,
  INDUSTRY_RATE,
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
  START_X,
  START_Y,
  START_INV,
  START_RECIPES,
  TECHS,
  TECH_REQUIRES,
} from './data.js';
import {MINER_TIME,EJECTOR_TIME,PAD_TIME,SORTER_TIME,PAYLOAD} from './rates';
import {advanceFreight,isTower,bayFor,busy,newTower,towerStock} from './freight';
import { advanceRockets,flightSeconds,goal,reserved } from './expedition';
import {pitch,initRings,gridNeighbor,type Rings} from './rings';
import {onShore} from './coast';
import { validGeology } from './deposits';
import { harvest, extract } from './mining';
import { detachSorter, accepts, acceptsAt, connections, invalidateLinks, lane } from './logistics.js';
import { coversDeposit } from './clearance';
import { blocked, span } from './layout';
import { storageOutput,adjacent,beltRun,downstream,paths,remainingLanes,sorterTile } from './logistics';
import { BAG,BOX,bag,bins,canReturn,fits,receiving,work } from './inventory';
import { machineStatus, record, startWindow } from './production.js';
import { migrateGeology, generateMap } from './mapgen.js';
import { generateGalaxy, upgradeGalaxy, type WorldSettings } from './galaxy.js';

export { generateMap } from './mapgen.js';
import type {
  BeltTile,
  BufferTile,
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
  StorageTile,
  Tech,
  TechId,
  Tile,
} from './types.js';

export {START_X, START_Y};
export {MINER_TIME,EJECTOR_TIME};

export interface Neighbor { x: number; y: number }
export interface PlaceOptions { level?:number; fine?:boolean; wide?:boolean; dir?: Direction; recipe?: RecipeId }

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

export {powerStats,renewableOutputKW,planetWindPercent,type PowerStats} from './powerGrid';

// Placement and inventory
export function canPlace(state: GameState, type: BuildingId, x: number, y: number, facing: Direction = 1, fine=false,level=0): OperationResult {
  const building = BUILDINGS[type];
  if (!building) return { ok: false, reason: '未知建筑' };
  if (fine?type!=='belt'||!state.kits||!fineAligned({x,y},state.geology?.rings):!inBounds(x, y)) return { ok: false, reason: '超出星球边界' };
  if(!fine&&x%pitch(y,state.geology?.rings)) return {ok:false,reason:'未对齐当前纬圈'};
  if (state.tiles[key(x, y)]) return { ok: false, reason: '这里已经有建筑了' };
  if(fine&&fineBlocked(state,{x,y},level))return {ok:false,reason:'占地冲突'};
  if(type!=='belt' && blocked(state,{x,y},state.gridWidth?span(type):1,type))
    return {ok:false,reason:'占地冲突'};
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

export function upgradeIndustry(state: GameState, tile: Tile, sorterIndex?: number, requested?:number): OperationResult {
  const kind=sorterIndex!==undefined?'sorter':tile.type;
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
  const next=requested??tier+1;
  if((next!==2&&next!==3)||next<=tier)return {ok:false,reason:'目标等级无效'};
  const product=replacement(kind,next);
  if(!product&&next!==tier+1)return {ok:false,reason:'请逐级升级'};
  const tech=gradeTech(kind,next);
  if (!state.done.includes(tech)) {
    const techName = TECHS.find(entry => entry.id === tech)?.name ?? tech;
    return { ok: false, reason: `需先研究「${techName}」` };
  }

  const cost:Inventory=product?{[product]:1}:INDUSTRY_UPGRADE_COST[next];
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
  const check = canPlace(state, type, x, y, options.dir,options.fine,options.level);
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
    tile = { type: 'belt', x, y, tier: 1, dir, items: [],...(options.fine?{fine:true,level:options.level}:{}) };
  } else if(type==='tower'||type==='relay'){
    tile=newTower(type,x,y);
  } else if (type === 'storage') {
    tile = { type: 'storage', x, y, slots: {}, capacity: 24, stacked: 0, pulse: 0 };
  } else if (type === 'wind' || type === 'solar' || type==='pole'||type==='pylon'||type==='spaceRelay') {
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
  if(state.gridWidth)clearTrees(state,getMap(state),tile);
  state.stats.placed += 1;
  if (BUILDINGS[type].power > 0 && powerReport(state).byTile.get(tile)!.eff < 1) state.events.push({ kind: 'power' });
  return { ok: true, tile };
}

function refundItems(state: GameState, items: Inventory): void {
  for (const item of Object.keys(items) as ItemId[]) {
    const amount = items[item] ?? 0;
    if (amount > 0) unpack(state,item,amount);
  }
}

// A sorter can be selected directly and via either endpoint. Resolve the
// union once so capacity checks and refunds cover precisely the same links.
function connectedArms(s:GameState,chosen:Set<Tile>,explicit:readonly Sorter[]) {
  const arms=new Set(explicit);
  for(const f of s.sorters??[]) {
    const from=sorterTile(s,f.from,f.fromStorey),to=sorterTile(s,f.to,f.toStorey);
    if((from&&chosen.has(from))||(to&&chosen.has(to))) arms.add(f);
  }
  return arms;
}

export function canRemove(s:GameState,tiles:Tile[]) {
  return fitsRemoval(s,tiles,connectedArms(s,new Set(tiles),[]));
}

function fitsRemoval(s:GameState,tiles:Tile[],arms:Set<Sorter>) {
  if(tiles.some(t=>isTower(t)&&busy(s,key(t.x,t.y))))return false;
  if(!s.kits) return true;
  const load:Record<string,number>={};
  function add(items:Inventory|Record<string,number>) {
    for(const [id,n] of Object.entries(items)) load[id]=(load[id]??0)+(n??0);
  }
  for(const f of arms) {add({[recovered('sorter',f.tier)]:1});if(f.cargo)add({[f.cargo.id]:1});}
  for(const t of tiles) {
    add({[recovered(t.type,'tier' in t?t.tier:1)]:t.type==='storage'?bins(t).length:1});
    if(t.type==='lab')for(const layer of t.floors??[]){add({lab:1});add(layer.inbuf);add(layer.outbuf);}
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

/** Recycle one bin. Higher bins may settle only if their ports are free. */
export function removeLabFloor(s:GameState,root:MachineTile,index:number):RemovalResult{
  const site=key(root.x,root.y),layers=[root,...root.floors??[]];
  if(s.tiles[site]!==root||root.type!=='lab'||!Number.isInteger(index)||!layers[index])return {ok:false,reason:'所选层已变化'};
  if(layers.length===1)return removeSelection(s,[root]);
  const arms=(s.sorters??[]).filter(f=>f.from===site||f.to===site);
  const floor=(f:Sorter)=>(f.from===site?f.fromStorey:f.toStorey)??0;
  if(arms.some(f=>floor(f)>index))return {ok:false,reason:'上层仍有连接，请从顶层回收'};
  const cut=arms.filter(f=>floor(f)===index),layer=layers[index];
  if(!canReturn(s,{lab:1},layer.inbuf,layer.outbuf,...cut.flatMap(f=>[
    {[recovered('sorter',f.tier)]:1},f.cargo?{[f.cargo.id]:1}:{}
  ])))return {ok:false,reason:'背包空间不足'};
  for(const arm of cut)detachSorter(s,s.sorters!.indexOf(arm));
  returnDevice(s,'lab');
  refundItems(s,layer.inbuf);
  refundItems(s,layer.outbuf);
  layers.splice(index,1);
  if(!index)Object.assign(root,layers[0]);
  root.floors=layers.slice(1);
  s.stats.removed++;
  return {ok:true,refund:{}};
}

export function removeStorageLayer(s:GameState,box:StorageTile,index:number):RemovalResult {
  const site=key(box.x,box.y),layers=bins(box);
  if(s.tiles[site]!==box||!Number.isInteger(index)||!layers[index])return {ok:false,reason:'所选箱层已变化'};
  if(layers.length===1)return removeSelection(s,[box]);
  const net=connections(s);
  if(net.incoming.get(box)?.some(l=>(l.targetStorey??0)>index)||
     net.outgoing.get(box)?.some(l=>(l.sourceStorey??0)>index))
    return {ok:false,reason:'上层仍有物流连接，请先断开或从顶层回收'};

  const arms=(s.sorters??[]).filter(f=>
    (f.from===site&&(f.fromStorey??0)===index)||(f.to===site&&(f.toStorey??0)===index));
  const refund:Inventory={};
  if(!s.kits)for(const [item,n] of Object.entries(BUILDINGS.storage.cost))
    refund[item as ItemId]=(refund[item as ItemId]??0)+n;
  const cargo=arms.flatMap(f=>f.cargo?[{[f.cargo.id]:1}]:[]);
  if(!canReturn(s,refund,{storage:1},...arms.map(a=>({[recovered('sorter',a.tier)]:1})),...cargo))
    return {ok:false,reason:'背包空间不足，无法回收本层'};

  for(const arm of arms)detachSorter(s,s.sorters!.indexOf(arm));
  if(s.kits)s.kits.storage=(s.kits.storage??0)+1;
  refundItems(s,refund);
  spillBin(s,box,layers[index],index);
  layers.splice(index,1);
  [box.slots,...box.upper]=layers;
  box.stacked=layers.length-1;
  box.capacity=BOX*layers.length;
  s.stats.removed++;
  return {ok:true,refund};
}

export function removeSelection(state:GameState,tiles:Tile[],sorters:readonly Sorter[]=[]):RemovalResult {
  if(sorters.length){
    const installed=new Set(state.sorters);
    if(sorters.some(f=>!installed.has(f)))return {ok:false,reason:'选区已变化'};
  }
  const chosen=new Set(tiles);
  const cells=new Set<Tile>();
  for(const t of chosen) {
    const cell=state.tiles[key(t.x,t.y)];
    if(!cell || (cell!==t && !(cell.type==='belt' && t.type==='belt' && paths(cell).includes(t))))
      return {ok:false,reason:'选区已变化'};
    cells.add(cell);
  }
  if(tiles.some(t=>isTower(t)&&busy(state,key(t.x,t.y))))return {ok:false,reason:'物流塔仍有在途航班'};
  const arms=connectedArms(state,chosen,sorters);
  if(!chosen.size&&!arms.size)return {ok:false,reason:'没有选中设备'};
  if(!fitsRemoval(state,[...chosen],arms)) return {ok:false,reason:'背包空间不足，无法回收'};
  const refund: Inventory = {};
  const add = (item: ItemId, amount: number): void => {
    if (amount > 0) refund[item] = (refund[item] ?? 0) + amount;
  };
  for(const tile of chosen) {
  if(state.kits) returnDevice(state,tile.type,'tier' in tile?tile.tier:1,tile.type==='storage'?bins(tile).length:1);
  else if('tier' in tile&&replacement(tile.type,tile.tier??1)) add(replacement(tile.type,tile.tier!)!,1);
  else for (const item of Object.keys(BUILDINGS[tile.type].cost) as ItemId[]) add(item, BUILDINGS[tile.type].cost[item] ?? 0);
  if(tile.type==='lab')for(const layer of tile.floors??[]){
    returnDevice(state,'lab');refundItems(state,layer.inbuf);refundItems(state,layer.outbuf);
  }
  if (tile.type === 'belt') {
    spillBelt(state,tile);
  } else if(isTower(tile))refundItems(state,towerStock(tile));
  else if(tile.type==='tank'){
    refundItems(state,tile.stock);refundItems(state,tile.inbuf);refundItems(state,tile.outbuf);
  }
  else if(tile.type==='storage') {
    bins(tile).forEach((bin,i)=>spillBin(state,tile,bin,i));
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
    if(arms.has(f)) detachSorter(state,i);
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

export function setRecipe(state: GameState, x: number, y: number, recipeId: RecipeId,level=0): OperationResult {
  const tile = floorAt(state.tiles[key(x, y)],level);
  if (!tile || !('recipe' in tile)) return { ok: false, reason: '这里没有可设置配方的机器' };
  if(tile.recipe==='discharge'&&tile.progress>0)return {ok:false,reason:'电池放电中'};
  const recipe = RECIPES[recipeId];
  if (!recipe || recipe.building !== tile.type) return { ok: false, reason: '该建筑不能生产这个配方' };
  if (!unlocked(state).recipes.has(recipeId)) return { ok: false, reason: '配方尚未解锁' };
  const minimum=INDUSTRY_RECIPE_TIER[recipeId]??1;
  if((tile.tier??1)<minimum) return {ok:false,reason:`该配方需要 ${minimum===2?'II':'III'} 级设备`};
  // Divert incompatible loads already on the way when changing recipes.
  const diverted=(state.sorters??[]).filter(f=>f.to===key(x,y) && (f.toStorey??0)===level && f.cargo && !recipe.in[f.cargo.id]);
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

export function collectOutputs(state: GameState, x: number, y: number,level=0): CollectionResult {
  const tile = floorAt(state.tiles[key(x, y)],level);
  if (!tile || !('outbuf' in tile)) return { ok: false, collected: 0 };
  let collected = 0;
  for (const item of Object.keys(tile.outbuf) as ItemId[]) {
    const amount = tile.outbuf[item] ?? 0;
    if (amount > 0) {
      if(state.kits && !fits(bag(state),bagKey(item),amount,BAG)) continue;
      unpack(state,item,amount);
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
    if(t.fine)return {ok:false,reason:'精铺请使用升降'};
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
    if(!canReturn(s,{belt:1})) return {ok:false,reason:'背包空间不足'};
    if(s.kits) s.kits.belt=(s.kits.belt??0)+1; else refundItems(s,cost);
    spillBelt(s,t.bridge);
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
  if(tile.type==='lab')tile=labReceiver(tile,id,storey)!;
  if (!('inbuf' in tile)) return false;
  tile.inbuf[id] = (tile.inbuf[id] ?? 0) + 1;
  return true;
}

function updateSorters(state:GameState,dt:number, grid:GridReport) {
  for(const arm of state.sorters??[]) {
    const eff=grid.bySorter.get(arm)?.eff??0;
    if(!eff)continue;
    const cargo=arm.cargo;
    if(!cargo) continue;
    const dest=sorterTile(state,arm.to,arm.toStorey);
    if(!dest) continue;
    const next=Math.min(1,cargo.progress+dt*eff/SORTER_TIME*INDUSTRY_RATE[arm.tier??1]);
    if(next<.77) { cargo.progress=next; continue; }
    const run=dest.type==='belt'?beltRun(state,dest):null;
    const p=run?((connections(state).landings.get(arm)??.5)-run.start)/run.length:0;
    const blocked=dest.type==='belt'
      ? dest.items.some(it=>Math.abs(it.p-p)*run!.length<parcelGap(dest))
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

// Gap is measured in local belt units. A short tile holds one parcel.
function parcelGap(b:BeltTile){return BELT_GAP/lengthOf(b);}

function updateBelts(state: GameState, dt: number, grid:GridReport): void {
  const belts = grid.tiles.filter((tile): tile is BeltTile => tile.type === 'belt');
  // Retain the existing base-then-upper handoff order without per-cell path arrays.
  const bases=belts.length;
  for(let i=0;i<bases;i++) {
    const t=belts[i];
    if(t.decks) belts.push(...t.decks);
    if(t.bridge) belts.push(t.bridge);
  }
  for (const belt of belts) {
    if(!belt.items.length) continue;
    for(const link of connections(state).outgoing.get(belt) ?? []) {
      if(link.sorter && (link.sorter.cargo||!grid.bySorter.get(link.sorter)?.eff)) continue;
      const run=beltRun(state,belt);
      const pick=belt.items.findIndex(it=>(link.sorter ? run.start+it.p*run.length>=(connections(state).landings.get(link.sorter)??.5)-1e-9 : it.p>=1) && acceptsAt(link.target,it.id,link.targetStorey??0));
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
      const cell = adjacent(state,belt,belt.dir);
      let accepted = false;
      if (cell) {
        const next = cell?.type === 'belt' ? downstream(belt,cell) : cell;
        if (next?.type === 'belt') {
          // A side feed joins at the grid edge, skipping any run inside a crate.
          const run=beltRun(state,next);
          const p=Math.max(0,-run.start/run.length);
          if (next.dir !== (belt.dir + 2) % 4 && !next.items.some(item => Math.abs(item.p-p)*run.length < parcelGap(next))) {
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
    if(!belt.items.length) continue;
    const {length}=beltRun(state,belt);
    for (const item of belt.items) item.p = Math.min(1, item.p + BELT_SPEED * INDUSTRY_RATE[belt.tier??1] * dt/(length*lengthOf(belt)));
    if(belt.items.length<2) continue;
    belt.items.sort((a, b) => b.p - a.p);
    for (let i = 1; i < belt.items.length; i += 1) {
      const maximum = belt.items[i - 1].p - parcelGap(belt)/length;
      if (belt.items[i].p > maximum) belt.items[i].p = Math.max(0, maximum);
    }
  }
}

const outputCursor = new WeakMap<object, number>();

function pushStorage(state: GameState, tile: import('./types').StorageTile, grid:GridReport): void {
  const links=connections(state).outgoing.get(tile); if(!links) return;
  const offset=outputCursor.get(tile)??0;
  const layers=bins(tile);
  for(let i=0;i<links.length;i++) {
    const index=(offset+i)%links.length;
    const {target,entry,sorter}=links[index];
    if(sorter && (sorter.cargo||!grid.bySorter.get(sorter)?.eff)) continue;
    if(!sorter&&target.type!=='belt') continue;
    if(target.type==='belt'&&!sorter) {
      const {length}=beltRun(state,target);
      if(target.items.some(it=>it.p*length<parcelGap(target))) continue;
    }
    const output=storageOutput(layers,links,links[index]);
    if(!output)continue;
    const {bin,id}=output;
    if(sorter) sorter.cargo={id,progress:0};
    else (target as BeltTile).items.push({id,p:0,from:entry});
    bin[id]!--;
    outputCursor.set(tile,index+1);
  }
}

function pushTower(s:GameState,t:import('./types').TowerTile, grid:GridReport){
  for(const link of connections(s).outgoing.get(t)??[]){
    const arm=link.sorter;
    if(!arm||arm.cargo||!grid.bySorter.get(arm)?.eff)continue;
    const bay=t.bays.find(b=>b.id===arm.filter&&b.stock>0);
    if(!bay||link.target.type!=='belt'&&!acceptsAt(link.target,bay.id,link.targetStorey??0))continue;
    bay.stock--;
    arm.cargo={id:bay.id,progress:0};
  }
}

function pushGenerator(state:GameState,tile:BufferTile, grid:GridReport){
  for(const item of Object.keys(tile.outbuf) as ItemId[]){
    if(!tile.outbuf[item])continue;
    for(const link of connections(state).outgoing.get(tile)??[]){
      const arm=link.sorter;
      if(arm){
        if(!grid.bySorter.get(arm)?.eff||arm.cargo||link.target.type!=='belt'&&!acceptsAt(link.target,item,link.targetStorey??0))continue;
        arm.cargo={id:item,progress:0};
      }else if(link.target.type==='belt'){
        const run=beltRun(state,link.target),p=-run.start/run.length;
        if(link.target.items.some(it=>Math.abs(it.p-p)*run.length<parcelGap(link.target as BeltTile)))continue;
        link.target.items.push({id:item,p,from:link.entry});
      }else if(!acceptItem(state,link.target,item,link.targetStorey??0))continue;
      tile.outbuf[item]!--;
      break;
    }
  }
}

function pushTank(state:GameState,tile:BufferTile, grid:GridReport){
  for(const item of Object.keys(tile.stock) as ItemId[]){
    if(!tile.stock[item])continue;
    for(const link of connections(state).outgoing.get(tile)??[]){
      const arm=link.sorter;
      if(arm){
        if(!grid.bySorter.get(arm)?.eff||arm.cargo||link.target.type!=='belt'&&!acceptsAt(link.target,item,link.targetStorey??0))continue;
        arm.cargo={id:item,progress:0};
      }else if(link.target.type==='belt'){
        const run=beltRun(state,link.target),p=-run.start/run.length;
        if(link.target.items.some(it=>Math.abs(it.p-p)*run.length<parcelGap(link.target as BeltTile)))continue;
        link.target.items.push({id:item,p,from:link.entry});
      }else if(!acceptItem(state,link.target,item,link.targetStorey??0))continue;
      tile.stock[item]!--;
      if(!tile.stock[item])delete tile.stock[item];
      break;
    }
  }
}

function pushOutputs(state: GameState, tile: MachineTile, grid:GridReport): void {
  for (const item of Object.keys(tile.outbuf) as ItemId[]) {
    if (!tile.outbuf[item]) continue;
    const root=tile.type==='lab'?state.tiles[key(tile.x,tile.y)]:tile;
    const links = connections(state).outgoing.get(root);
    if (!links) continue;
    const ports=tile.type==='refinery'&&tile.recipe?Object.keys(RECIPES[tile.recipe].out):[];
    const offset = outputCursor.get(tile) ?? 0;
    for (let i = 0; i < links.length; i++) {
      const index = (offset + i) % links.length;
      const { target, entry, sorter } = links[index];
      if(tile.type==='lab' && floorAt(root,links[index].sourceStorey)!==tile){
        // A ground outlet can drain upper floors without a dedicated outlet.
        if(links[index].sourceStorey || links.some(l=>floorAt(root,l.sourceStorey)===tile))continue;
      }
      // Keep co-products on dedicated sorters even when one belt backs up.
      if(ports.length===2&&ports[((sorter?.outlet??index)+Number(!!tile.swapOutputs))%2]!==item)continue;
      if(sorter) {
        if(!grid.bySorter.get(sorter)?.eff||sorter.cargo || (target.type!=='belt' && !acceptsAt(target,item,sorter.toStorey??0))) continue;
        sorter.cargo={id:item,progress:0};
      } else if (target.type === 'belt') {
        const run=beltRun(state,target);
        const p=-run.start/run.length;
        if (target.items.some(it => Math.abs(it.p-p)*run.length<parcelGap(target))) continue;
        target.items.push({ id: item, p, from: entry });
        target.items.sort((a,b)=>b.p-a.p);
      } else if (!acceptItem(state, target, item,links[index].targetStorey)) continue;
      tile.outbuf[item]!--;
      outputCursor.set(tile, index + 1);
      break;
    }
  }
}

function tickMachine(state: GameState, tile: MachineTile, dt: number, eff: number, map: GeneratedMap, grid:GridReport): void {
  if(tile.type==='exchange'&&tile.recipe==='discharge'){
    pushOutputs(state,tile,grid);
    return;
  }
  const status = machineStatus(tile, map, eff);
  tile.working = status === 'running' || status === 'slow';
  if (!tile.working) {
    if (tile.type !== 'ejector') pushOutputs(state, tile,grid);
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
      state.events.push({kind:'rocket',x:tile.x,y:tile.y});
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
    pushOutputs(state,tile,grid);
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
    pushOutputs(state, tile,grid);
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
    pushOutputs(state, tile,grid);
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
  fall(state,dt);
  work(state,dt);

  advanceRockets(state,dt);
  const map = getMap(state);
  const grid=powerReport(state,dt);
  advanceFreight(state,dt);
  updateSorters(state,dt,grid);
  for(const tile of grid.tiles){
    if(isGenerator(tile))pushGenerator(state,tile,grid);
    else if(tile.type==='tank')pushTank(state,tile,grid);
  }
  updateBelts(state, dt,grid);
  for (const tile of grid.tiles) {
    if(isTower(tile))pushTower(state,tile,grid);
    else if (tile.type === 'storage') {
      if (tile.pulse > 0) tile.pulse = Math.max(0, tile.pulse - dt * 3.5);
      pushStorage(state,tile,grid);
    } else if ('recipe' in tile) {
      const eff=grid.byTile.get(tile)?.eff??0;
      tickMachine(state,tile,dt,eff,map,grid);
      if(tile.type==='lab'&&tile.floors)for(const layer of tile.floors)tickMachine(state,layer,dt,eff,map,grid);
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
  if(raw.jobs!==undefined&&!validJobs(raw.jobs)) return {ok:false,reason:'制造队列无效'};
  const state = raw as unknown as GameState;
  retireMatrixJobs(state);
  if(state.kits!==undefined&&(!isRecord(state.kits)||!Number.isSafeInteger(state.kits.belt??0)||(state.kits.belt??0)<0))
    return {ok:false,reason:'传送带数量无效'};
  if(state.beltQuarters!==undefined&&(!state.kits||!Number.isInteger(state.beltQuarters)||
    state.beltQuarters<0||state.beltQuarters>=DIVISIONS))return {ok:false,reason:'传送带余料无效'};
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
  state.drops=validDrops(raw.drops)?raw.drops:[];
  state.felled=validFelled(raw.felled)?raw.felled:{};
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
    if(tile.type==='belt'&&tile.fine!==undefined&&(tile.fine!==true||!state.kits||tile.bridge))return {ok:false,reason:'精铺标记无效'};
    if(tile.type==='belt'&&tile.fine?!fineAligned(tile,state.geology?.rings):!Number.isInteger(tile.y)||!Number.isInteger(tile.x)||state.gridWidth!==320 && tile.x%step) return {ok:false,reason:'存档建筑未对齐纬圈'};
    if('recipe' in tile&&!validFloors(tile))return {ok:false,reason:'研究站分层数据无效'};
    const layers=tile.type==='belt'?[tile,...tile.bridge?[tile.bridge]:[],...Array.isArray(tile.decks)?tile.decks:[]]:[tile];
    for(const layer of layers) {
      if(!isRecord(layer)) return {ok:false,reason:'存档建筑数据无效'};
      if(tile.type==='belt' && layer.fine!==tile.fine)return {ok:false,reason:'带层格距不一致'};
      if(step>1) layer.pitch=step;
      else delete layer.pitch;
    }
  }
  restoreBeltRemainder(state,{x:START_X,y:START_Y});
  return { ok: true, state };
}
