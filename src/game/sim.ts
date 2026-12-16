// Deterministic simulation logic. This module has no browser or rendering dependencies.
import {
  BELT_GAP,
  BELT_SPEED,
  BUILDINGS,
  DIRS,
  EJECTOR_CAP,
  HAND_RECIPES,
  ITEMS,
  MACHINE_IN_CAP,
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
import { generateMap } from './mapgen.js';
export { generateMap } from './mapgen.js';
import type {
  BeltTile,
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
  Tech,
  TechId,
  Tile,
} from './types.js';

export const START_X = 24;
export const START_Y = 18;
export const MINER_TIME = 0.9;
export const EJECTOR_TIME = 1.5;

export interface Neighbor { x: number; y: number }
export interface PlaceOptions { dir?: Direction; recipe?: RecipeId }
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
export function neighbor(x: number, y: number, dir: number): Neighbor | null {
  if (!Number.isInteger(dir) || dir < 0 || dir > 3) return null;
  const [dx, dy] = DIRS[dir as Direction];
  const ny = y + dy;
  if (ny < 0 || ny >= MAP_H) return null;
  const nx = ((x + dx) % MAP_W + MAP_W) % MAP_W;
  return { x: nx, y: ny };
}

export function getMap(state: GameState): GeneratedMap {
  if (!state._map) state._map = generateMap(state.seed);
  return state._map;
}

export function newGame(seed = 20261216): GameState {
  const state: GameState = {
    version: 1,
    seed,
    time: 0,
    inv: { ...START_INV },
    tiles: {},
    done: [],
    active: null,
    dyson: { sails: 0 },
    flags: { victory: false, victoryAt: null, tutorial: true },
    stats: { placed: 0, removed: 0, delivered: 0, launched: 0 },
    events: [],
    hand: null,
  };
  state.tiles[key(START_X, START_Y)] = {
    type: 'depot', x: START_X, y: START_Y, count: 0, pulse: 0,
  };
  return state;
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
  state.active = null;
  state.events.push({ kind: 'tech', id: active.id });
}

// Power
export function powerStats(state: GameState): PowerStats {
  let supply = 0;
  let demand = 0;
  for (const tile of Object.values(state.tiles)) {
    const building = BUILDINGS[tile.type];
    if (!building) continue;
    if (building.power < 0) supply += -building.power;
    else if (building.power > 0) demand += building.power;
  }
  return { supply, demand, eff: demand <= 0 ? 1 : Math.min(1, supply / demand) };
}

// Placement and inventory
export function canPlace(state: GameState, type: BuildingId, x: number, y: number): OperationResult {
  const building = BUILDINGS[type];
  if (!building) return { ok: false, reason: '未知建筑' };
  if (!inBounds(x, y)) return { ok: false, reason: '超出星球边界' };
  if (state.tiles[key(x, y)]) return { ok: false, reason: '这里已经有建筑了' };
  const available = unlocked(state);
  if (!available.buildings.has(type)) return { ok: false, reason: `尚未解锁：${building.name}` };
  if (type === 'miner' && !getMap(state).res[y * MAP_W + x]) {
    return { ok: false, reason: '采矿机只能建在矿脉上' };
  }
  for (const item of Object.keys(building.cost) as ItemId[]) {
    const amount = building.cost[item] ?? 0;
    const owned = state.inv[item] ?? 0;
    if (owned < amount) return { ok: false, reason: `材料不足：${ITEMS[item].name} ×${amount - owned}` };
  }
  return { ok: true };
}

export function newMachine(type: MachineType, x: number, y: number, recipe: RecipeId | null = null): MachineTile {
  return { type, x, y, recipe, inbuf: {}, outbuf: {}, progress: 0, working: false };
}

export function place(state: GameState, type: BuildingId, x: number, y: number, options: PlaceOptions = {}): PlacementResult {
  const check = canPlace(state, type, x, y);
  if (!check.ok) return check;

  let recipe = options.recipe ?? null;
  if (recipe) {
    const recipeDef = RECIPES[recipe];
    if (!recipeDef || recipeDef.building !== type || !unlocked(state).recipes.has(recipe)) recipe = null;
  }
  const cost = BUILDINGS[type].cost;
  for (const item of Object.keys(cost) as ItemId[]) state.inv[item] = (state.inv[item] ?? 0) - (cost[item] ?? 0);

  let tile: Tile;
  if (type === 'belt') {
    const dir = options.dir ?? 1;
    tile = { type: 'belt', x, y, dir, items: [] };
  } else if (type === 'depot') {
    tile = { type: 'depot', x, y, count: 0, pulse: 0 };
  } else if (type === 'wind' || type === 'solar') {
    tile = { type, x, y };
  } else {
    tile = newMachine(type, x, y, type === 'miner' ? null : recipe);
  }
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

export function remove(state: GameState, x: number, y: number): RemovalResult {
  const tileKey = key(x, y);
  const tile = state.tiles[tileKey];
  if (!tile) return { ok: false, reason: '这里没有建筑' };
  const refund: Inventory = {};
  const add = (item: ItemId, amount: number): void => {
    if (amount > 0) refund[item] = (refund[item] ?? 0) + amount;
  };
  for (const item of Object.keys(BUILDINGS[tile.type].cost) as ItemId[]) add(item, BUILDINGS[tile.type].cost[item] ?? 0);
  if (tile.type === 'belt') {
    for (const item of tile.items) add(item.id, 1);
  } else if ('inbuf' in tile) {
    for (const item of Object.keys(tile.inbuf) as ItemId[]) add(item, tile.inbuf[item] ?? 0);
    for (const item of Object.keys(tile.outbuf) as ItemId[]) add(item, tile.outbuf[item] ?? 0);
  }
  refundItems(state, refund);
  delete state.tiles[tileKey];
  state.stats.removed += 1;
  return { ok: true, refund };
}

export function setRecipe(state: GameState, x: number, y: number, recipeId: RecipeId): OperationResult {
  const tile = state.tiles[key(x, y)];
  if (!tile || !('recipe' in tile)) return { ok: false, reason: '这里没有可设置配方的机器' };
  const recipe = RECIPES[recipeId];
  if (!recipe || recipe.building !== tile.type) return { ok: false, reason: '该建筑不能生产这个配方' };
  if (!unlocked(state).recipes.has(recipeId)) return { ok: false, reason: '配方尚未解锁' };
  refundItems(state, tile.inbuf);
  refundItems(state, tile.outbuf);
  tile.inbuf = {};
  tile.outbuf = {};
  tile.progress = 0;
  tile.recipe = recipeId;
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
      state.inv[item] = (state.inv[item] ?? 0) + amount;
      collected += amount;
    }
  }
  tile.outbuf = {};
  return { ok: true, collected };
}

export function setBeltDir(state: GameState, x: number, y: number, dir: number): OperationResult {
  const tile = state.tiles[key(x, y)];
  if (!tile || tile.type !== 'belt') return { ok: false, reason: '这里没有传送带' };
  if (!Number.isInteger(dir) || dir < 0 || dir > 3) return { ok: false, reason: '传送带方向无效' };
  tile.dir = dir as Direction;
  return { ok: true };
}

export function rotateBelt(state: GameState, x: number, y: number): OperationResult {
  const tile = state.tiles[key(x, y)];
  if (!tile || tile.type !== 'belt') return { ok: false, reason: '这里没有传送带' };
  return setBeltDir(state, x, y, (tile.dir + 1) % 4);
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
function acceptItem(state: GameState, tile: Tile, id: ItemId): boolean {
  if (tile.type === 'depot') {
    state.inv[id] = (state.inv[id] ?? 0) + 1;
    tile.count += 1;
    tile.pulse = 1;
    state.stats.delivered += 1;
    return true;
  }
  if (tile.type === 'ejector') {
    if (id !== 'solar_sail' || (tile.inbuf.solar_sail ?? 0) >= EJECTOR_CAP) return false;
    tile.inbuf.solar_sail = (tile.inbuf.solar_sail ?? 0) + 1;
    return true;
  }
  if (!('recipe' in tile)) return false;
  const recipe = tile.recipe ? RECIPES[tile.recipe] : null;
  if (!recipe || !(recipe.in[id] && recipe.in[id] > 0)) return false;
  if ((tile.inbuf[id] ?? 0) >= MACHINE_IN_CAP) return false;
  tile.inbuf[id] = (tile.inbuf[id] ?? 0) + 1;
  return true;
}

function updateBelts(state: GameState, dt: number): void {
  const belts = Object.values(state.tiles).filter((tile): tile is BeltTile => tile.type === 'belt');
  for (const belt of belts) {
    // Hand off items that reached the end of the belt.
    while (belt.items.length > 0) {
      let frontIndex = 0;
      for (let i = 1; i < belt.items.length; i += 1) {
        if (belt.items[i].p > belt.items[frontIndex].p) frontIndex = i;
      }
      const front = belt.items[frontIndex];
      if (front.p < 1 - 1e-9) break;
      const nextPosition = neighbor(belt.x, belt.y, belt.dir);
      let accepted = false;
      if (nextPosition) {
        const next = state.tiles[key(nextPosition.x, nextPosition.y)];
        if (next?.type === 'belt') {
          if (!next.items.some((item) => item.p < BELT_GAP)) {
            next.items.push({ id: front.id, p: 0 });
            accepted = true;
          }
        } else if (next) {
          accepted = acceptItem(state, next, front.id);
        }
      }
      if (!accepted) break;
      belt.items.splice(frontIndex, 1);
    }
    for (const item of belt.items) item.p = Math.min(1, item.p + BELT_SPEED * dt);
    belt.items.sort((a, b) => b.p - a.p);
    for (let i = 1; i < belt.items.length; i += 1) {
      const maximum = belt.items[i - 1].p - BELT_GAP;
      if (belt.items[i].p > maximum) belt.items[i].p = Math.max(0, maximum);
    }
  }
}

function tryPushTo(state: GameState, source: MachineTile, next: Tile, id: ItemId): boolean {
  if (next.type === 'belt') {
    const forward = neighbor(next.x, next.y, next.dir);
    // A belt pointing back into its source machine is an input, not an output.
    if (forward && forward.x === source.x && forward.y === source.y) return false;
    if (next.items.some((item) => item.p < BELT_GAP)) return false;
    next.items.push({ id, p: 0 });
    return true;
  }
  if (next.type === 'depot' || next.type === 'ejector') return acceptItem(state, next, id);
  if (next.type === 'miner' || next.type === 'smelter' || next.type === 'assembler' || next.type === 'lab') {
    return acceptItem(state, next, id);
  }
  return false;
}

function pushOutputs(state: GameState, tile: MachineTile): void {
  for (const item of Object.keys(tile.outbuf) as ItemId[]) {
    if (!((tile.outbuf[item] ?? 0) > 0)) continue;
    for (let dir = 0; dir < 4; dir += 1) {
      const nextPosition = neighbor(tile.x, tile.y, dir);
      if (!nextPosition) continue;
      const next = state.tiles[key(nextPosition.x, nextPosition.y)];
      if (!next) continue;
      if (tryPushTo(state, tile, next, item)) {
        tile.outbuf[item] = (tile.outbuf[item] ?? 0) - 1;
        break;
      }
    }
  }
}

function tickMachine(state: GameState, tile: MachineTile, dt: number, eff: number, map: GeneratedMap): void {
  if (tile.type === 'miner') {
    const ore = map.res[tile.y * MAP_W + tile.x];
    if (!ore) { tile.working = false; return; }
    if (outbufCount(tile) + 1 > MACHINE_OUT_CAP) {
      tile.working = false;
      pushOutputs(state, tile);
      return;
    }
    tile.working = eff > 0;
    if (eff > 0) {
      tile.progress += dt * eff / MINER_TIME;
      while (tile.progress >= 1) {
        tile.progress -= 1;
        tile.outbuf[ore] = (tile.outbuf[ore] ?? 0) + 1;
      }
    }
    pushOutputs(state, tile);
    return;
  }

  if (tile.type === 'smelter' || tile.type === 'assembler' || tile.type === 'lab') {
    const recipe = tile.recipe ? RECIPES[tile.recipe] : null;
    if (!recipe) { tile.working = false; return; }
    let canRun = true;
    for (const item of Object.keys(recipe.in) as ItemId[]) {
      if ((tile.inbuf[item] ?? 0) < (recipe.in[item] ?? 0)) { canRun = false; break; }
    }
    let outputAdded = 0;
    for (const item of Object.keys(recipe.out) as ItemId[]) outputAdded += recipe.out[item] ?? 0;
    if (!canRun || outbufCount(tile) + outputAdded > MACHINE_OUT_CAP) {
      tile.working = false;
      pushOutputs(state, tile);
      return;
    }
    tile.working = eff > 0;
    if (eff > 0) {
      tile.progress += dt * eff / recipe.time;
      while (tile.progress >= 1) {
        tile.progress -= 1;
        let canRunNow = true;
        for (const item of Object.keys(recipe.in) as ItemId[]) {
          if ((tile.inbuf[item] ?? 0) < (recipe.in[item] ?? 0)) { canRunNow = false; break; }
        }
        if (!canRunNow || outbufCount(tile) + outputAdded > MACHINE_OUT_CAP) break;
        for (const item of Object.keys(recipe.in) as ItemId[]) {
          tile.inbuf[item] = (tile.inbuf[item] ?? 0) - (recipe.in[item] ?? 0);
        }
        for (const item of Object.keys(recipe.out) as ItemId[]) {
          tile.outbuf[item] = (tile.outbuf[item] ?? 0) + (recipe.out[item] ?? 0);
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
      tile.progress += dt * eff * speed / EJECTOR_TIME;
      while (tile.progress >= 1) {
        tile.progress -= 1;
        if ((tile.inbuf.solar_sail ?? 0) <= 0) break;
        tile.inbuf.solar_sail = (tile.inbuf.solar_sail ?? 0) - 1;
        state.dyson.sails += 1;
        state.stats.launched += 1;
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
  if (have <= 0) return { ok: false, loaded: 0, reason: '背包里没有太阳帆 —— 可先在背包里手搓' };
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
  state.time += dt;
  const map = getMap(state);
  const eff = powerStats(state).eff;
  updateBelts(state, dt);
  for (const tile of Object.values(state.tiles)) {
    if (tile.type === 'depot') {
      if (tile.pulse > 0) tile.pulse = Math.max(0, tile.pulse - dt * 3.5);
    } else if (tile.type === 'miner' || tile.type === 'smelter' || tile.type === 'assembler' || tile.type === 'lab' || tile.type === 'ejector') {
      tickMachine(state, tile, dt, eff, map);
    }
  }
  if (state.active) {
    state.active.remaining -= dt;
    if (state.active.remaining <= 0) completeResearch(state);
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
  const okHech = need.every((n) => state.done.includes(n));
  const have = Object.entries(rec.in).every(([k, n]) => (state.inv[k as ItemId] ?? 0) >= (n as number));
  return { unlocked: okHech, have, time: rec.time, in: rec.in, need };
}

/** Start (or queue another unit of) handcrafting in the backpack. Ingredients are consumed immediately. */
export function handcraft(state: GameState, id: ItemId): { ok: boolean; reason?: string } {
  const info = handcraftInfo(state, id);
  if (!info) return { ok: false, reason: '没有这个配方' };
  if (!info.unlocked) return { ok: false, reason: '需要先完成对应科技' };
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
  const state = raw as unknown as GameState;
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
  if (typeof raw.seed !== 'number' || !raw.seed) state.seed = 20261216;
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
  }
  return { ok: true, state };
}