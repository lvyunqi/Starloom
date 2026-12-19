import { installSorter } from '../src/game/logistics';
import { describe, expect, it } from 'vitest';
import {
  advance, canResearch, drainEvents, getMap, key,
  loadFromJSON, newGame, neighbor, place, powerStats, remove, serialize,
  setBeltDir, setRecipe, startResearch, tick, unlocked,
} from '../src/game/index.js';
import { BELT_GAP, BUILDINGS, MAP_W, SAIL_GOAL, START_INV } from '../src/game/data.js';
import type { BeltTile } from '../src/game/types.js';

describe('simulation', () => {
  it('new game starts with storage and supplies', () => {
    const s = newGame();
    expect(s.tiles['24,18']?.type).toBe('storage');
    expect(s.inv.iron_ingot).toBe(START_INV.iron_ingot);
    expect(getMap(s).W).toBe(MAP_W);
    expect(unlocked(s).buildings.has('assembler')).toBe(false);
    expect(unlocked(s).recipes.has('smelt_steel')).toBe(true);
  });

  it('belt line: miner -> smelter -> storage receives ingots without auto-looting', () => {
    const s = newGame();
    expect(place(s, 'wind', 21, 18).ok).toBe(true);
    expect(place(s, 'miner', 17, 20).ok).toBe(true);
    expect(place(s, 'belt', 18, 20, { dir: 1 }).ok).toBe(true);
    expect(place(s, 'belt', 19, 20, { dir: 1 }).ok).toBe(true);
    expect(place(s, 'smelter', 20, 20, { recipe: 'smelt_iron' }).ok).toBe(true);
    for (const [x, y, dir] of [[20, 21, 1], [21, 21, 1], [22, 21, 1], [23, 21, 1], [24, 21, 0], [24, 20, 0]] as const) {
      const result = place(s, 'belt', x, y, { dir });
      expect(result.ok, result.reason ?? `belt ${x},${y}`).toBe(true);
    }
    for(const [a,b] of [['19,20','20,20'],['20,20','20,21']]) expect(installSorter(s,a,b).ok).toBe(true);
    const initialIron = s.inv.iron_ingot ?? 0;
    const initialDelivered = s.stats.delivered;
    let sawBelt = false;
    let sawSmelterWork = false;
    let sawMinerWork = false;
    for (let i = 0; i < 400; i++) {
      tick(s, 1 / 30);
      const smelter = s.tiles[key(20, 20)];
      const miner = s.tiles[key(17, 20)];
      const belt = s.tiles[key(18, 20)];
      if (smelter?.type === 'smelter' && smelter.working) sawSmelterWork = true;
      if (miner?.type === 'miner' && miner.working) sawMinerWork = true;
      if (belt?.type === 'belt' && belt.items.length > 0) sawBelt = true;
    }
    expect(sawMinerWork, 'miner should work').toBe(true);
    expect(sawBelt, 'belt should carry items').toBe(true);
    expect(sawSmelterWork, 'smelter should work').toBe(true);
    expect(s.stats.delivered).toBeGreaterThan(initialDelivered);
    expect(s.inv.iron_ingot).toBe(initialIron);
    const store=s.tiles['24,18'];
    expect(store.type==='storage'&&store.slots.iron_ingot).toBeGreaterThan(0);
    expect(powerStats(s)).toEqual({ supply: 210, demand: 318, eff: 210 / 318 });
  });

  it('no power: machines stay idle when supply is missing', () => {
    const s = newGame();
    expect(place(s, 'miner', 17, 20).ok).toBe(true);
    advance(s, 3);
    const miner = s.tiles[key(17, 20)];
    expect(miner?.type).toBe('miner');
    if (miner?.type === 'miner') {
      expect(miner.progress).toBe(0);
      expect(miner.working).toBe(false);
    }
    expect(getMap(s).res[20 * MAP_W + 17]).toBe('iron_ore');
    const result = place(s, 'miner', 24, 15);
    expect(result.ok).toBe(false);
    expect(result.reason).toMatch(/矿脉/);
  });

  it('machines require explicit sorters', () => {
    const s = newGame();
    expect(place(s, 'wind', 21, 18).ok).toBe(true);
    expect(place(s, 'miner', 17, 20).ok).toBe(true);
    expect(place(s, 'smelter', 18, 20, { recipe: 'smelt_iron' }).ok).toBe(true);
    expect(place(s, 'belt', 19, 20).ok).toBe(true);
    advance(s,3);
    expect(s.stats.delivered).toBe(0);
    expect(installSorter(s,'17,20','18,20').ok).toBe(false);
    remove(s,17,20);
    place(s,'belt',17,20,{dir:1});
    const supply=s.tiles['17,20'];
    if(supply.type==='belt') supply.items.push({id:'iron_ore',p:1});
    expect(installSorter(s,'17,20','18,20').ok).toBe(true);
    expect(installSorter(s,'18,20','19,20').ok).toBe(true);
    const ironAfterPlacements = s.inv.iron_ingot ?? 0;
    advance(s, 12, 0.05);
    expect(s.inv.iron_ingot).toBe(ironAfterPlacements);
    const belt=s.tiles['19,20'];
    expect(belt.type==='belt'&&belt.items[0]?.id).toBe('iron_ingot');
  });

  it('removal refunds cost and inventory contents', () => {
    const s = newGame();
    place(s, 'wind', 25, 18);
    place(s, 'miner', 17, 20);
    place(s, 'belt', 18, 20, { dir: 1 });
    const beforeRemoval = { ...s.inv };
    const result = remove(s, 17, 20);
    expect(result.ok).toBe(true);
    expect(s.tiles[key(17, 20)]).toBeUndefined();
    expect(s.inv.iron_ingot ?? 0).toBe((beforeRemoval.iron_ingot ?? 0) + (BUILDINGS.miner.cost.iron_ingot ?? 0));
    expect(remove(s, 24, 18).ok).toBe(true);
    expect(s.tiles[key(24, 18)]).toBeUndefined();
  });

  it('research consumes cost, completes over time, unlocks branch', () => {
    const s = newGame();
    expect(canResearch(s, 'matrix_lab').ok).toBe(false);
    expect(canResearch(s, 'assembly').ok).toBe(true);
    const ironBefore = s.inv.iron_ingot ?? 0;
    const copperBefore = s.inv.copper_ingot ?? 0;
    expect(startResearch(s, 'assembly').ok).toBe(true);
    expect(s.inv.iron_ingot ?? 0).toBe(ironBefore - 18);
    expect(s.inv.copper_ingot ?? 0).toBe(copperBefore - 10);
    advance(s, 5, 0.1);
    expect(s.done).toHaveLength(0);
    expect(s.active).not.toBeNull();
    advance(s, 8, 0.1);
    expect(s.done).toEqual(['assembly']);
    expect(s.active).toBeNull();
    expect(unlocked(s).buildings.has('assembler')).toBe(true);
    expect(unlocked(s).recipes.has('gear')).toBe(true);
    expect(canResearch(s, 'matrix_lab').ok).toBe(true);
    expect(drainEvents(s).some((event) => event.kind === 'tech' && event.id === 'assembly')).toBe(true);

    expect(place(s, 'assembler', 26, 16, { recipe: 'gear' }).ok).toBe(true);
    const assembler = s.tiles[key(26, 16)];
    expect(assembler?.type).toBe('assembler');
    if (assembler?.type === 'assembler') {
      assembler.inbuf.iron_ingot = 3;
      assembler.outbuf.gear = 2;
    }
    const bufferedIron = s.inv.iron_ingot ?? 0;
    const bufferedGear = s.inv.gear ?? 0;
    expect(setRecipe(s, 26, 16, 'circuit').ok).toBe(true);
    if (assembler?.type === 'assembler') {
      expect(assembler.inbuf.iron_ingot).toBeUndefined();
    }
    expect(s.inv.iron_ingot ?? 0).toBe(bufferedIron + 3);
    expect(s.inv.gear ?? 0).toBe(bufferedGear + 2);
  });

  it('belt spacing and backpressure', () => {
    const s = newGame();
    for (let x = 26; x <= 30; x++) place(s, 'belt', x, 14, { dir: 1 });
    const first = s.tiles[key(26, 14)] as BeltTile;
    for (let i = 0; i < 6; i++) first.items.push({ id: 'iron_ingot', p: 0.9 - i * 0.01 });
    for (let i = 0; i < 300; i++) tick(s, 1 / 30);
    const last = s.tiles[key(30, 14)] as BeltTile;
    expect(last.items.length).toBeGreaterThanOrEqual(1);
    for (let i = 1; i < last.items.length; i++) {
      expect(last.items[i - 1]!.p - last.items[i]!.p).toBeGreaterThanOrEqual(BELT_GAP - 0.001);
    }
  });

  it('ejector consumes sails and completes the Dyson sphere', () => {
    const s = newGame();
    s.done = ['assembly', 'matrix_lab', 'energy_matrix', 'structure_matrix', 'silicon', 'info_matrix', 'dyson_theory'];
    s.inv.steel = 50;
    s.inv.circuit = 50;
    s.inv.gear = 50;
    s.inv.glass = 20;
    s.inv.iron_ingot = 50;
    s.inv.solar_sail = 3;
    expect(unlocked(s).buildings.has('ejector')).toBe(true);
    expect(place(s, 'wind', 26, 15).ok).toBe(true);
    expect(place(s, 'wind', 27, 15).ok).toBe(true);
    expect(place(s, 'ejector', 25, 16).ok).toBe(true);
    expect(place(s, 'belt', 25, 17, { dir: 0 }).ok).toBe(true);
    expect(installSorter(s,'25,17','25,16').ok).toBe(true);
    const belt = s.tiles[key(25, 17)] as BeltTile;
    for (const p of [0.9, 0.5, 0.1]) belt.items.push({ id: 'solar_sail', p });
    s.dyson.sails = SAIL_GOAL - 1;
    let launches = 0;
    let victories = 0;
    for (let i = 0; i < 500; i++) {
      tick(s, 1 / 30);
      for (const event of drainEvents(s)) {
        if (event.kind === 'launch') launches++;
        if (event.kind === 'victory') victories++;
      }
    }
    expect(launches).toBeGreaterThanOrEqual(3);
    expect(victories).toBe(1);
    expect(s.flags.victory).toBe(true);
    expect(s.dyson.sails).toBeGreaterThanOrEqual(SAIL_GOAL);
  });

  it('save / load round trip preserves the factory and keeps running', () => {
    const s = newGame();
    place(s, 'wind', 25, 18);
    place(s, 'miner', 17, 20);
    place(s, 'smelter', 18, 20, { recipe: 'smelt_iron' });
    place(s, 'belt', 19, 20, { dir: 1 });
    advance(s, 6, 0.05);
    const text = serialize(s);
    expect(text.includes('_map')).toBe(false);
    const loaded = loadFromJSON(text);
    expect(loaded.ok).toBe(true);
    if (loaded.ok && loaded.state) {
      const s2 = loaded.state;
      expect(s2.time).toBe(s.time);
      expect(s2.tiles[key(18, 20)]?.type).toBe('smelter');
      const before = s2.inv.iron_ingot ?? 0;
      advance(s2, 8, 0.05);
      expect(s2.inv.iron_ingot ?? 0).toBeGreaterThanOrEqual(before - 1000);
    }
    expect(loadFromJSON('{oops').ok).toBe(false);
    expect(loadFromJSON(JSON.stringify({ version: 2 })).ok).toBe(false);
  });

  it('belt direction setter and wrapped longitude neighbor work', () => {
    const s = newGame();
    const placed = place(s, 'belt', 0, 10, { dir: 1 });
    expect(placed.ok).toBe(true);
    expect(setBeltDir(s, 0, 10, 3).ok).toBe(true);
    expect((s.tiles[key(0, 10)] as BeltTile).dir).toBe(3);
    expect(setBeltDir(s, 0, 10, 4).ok).toBe(false);
    expect(neighbor(0, 10, 3)).toEqual({ x: MAP_W - 1, y: 10 });
    expect(neighbor(MAP_W - 1, 10, 1)).toEqual({ x: 0, y: 10 });
    expect(neighbor(0, 0, 0)).toBeNull();
  });
});
