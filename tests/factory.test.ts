import {newTower,configure} from '../src/game/freight';
import { installSorter } from '../src/game/logistics';
import { expect, it } from 'vitest';
import { advance, getMap, newGame, newMachine, tick, serialize, loadFromJSON, setRecipe, BUILDINGS, place } from '../src/game';
import { diagnose, production } from '../src/game/production';
import { entries, track, accepts } from '../src/game/logistics';
import { factoryGuide } from '../src/game/guide';
import { buildLine, preview, type Plan } from '../src/game/construction';
import type { BeltTile } from '../src/game/types';

it('uses the same full-buffer rule for production and diagnostics', () => {
  const s = newGame();
  const t = s.tiles['1,1'] = newMachine('smelter', 1, 1, 'smelt_iron');
  t.outbuf.iron_ingot = 16;
  const map = getMap(s);
  tick(s, 0.1);
  expect(t.working).toBe(false);
  expect(diagnose(t, map, 1).code).toBe('full');
  t.outbuf = {};
  expect(diagnose(t, map, 1).hint).toContain('铁矿');
  expect(diagnose(t, map, 0).code).toBe('power');
  t.inbuf.iron_ore = 1;
  expect(diagnose(t, map, 0.5).code).toBe('slow');
  t.recipe = null;
  expect(diagnose(t, map, 1).code).toBe('noRecipe');
});

it('distinguishes production, consumption and tower receipts, then expires inactive rows', () => {
  const s = newGame();
  const tower=s.tiles['24,18']=newTower('tower',24,18);
  configure(tower,0,'iron_ingot',3000);
  const t = s.tiles['23,18'] = newMachine('smelter', 23, 18, 'smelt_iron');
  s.tiles['23,16'] = { type: 'wind', x: 23, y: 16 };
  expect(installSorter(s,'23,18','24,18').ok).toBe(true);
  t.inbuf.iron_ore = 1;
  advance(s, 3);
  expect(s.milestones).toMatchObject({ iron: true, ironStored: true });
  const { rows } = production(s);
  expect(rows.find(r => r.id === 'iron_ingot')?.made).toBeCloseTo(20);
  expect(rows.find(r => r.id === 'iron_ingot')?.stored).toBeCloseTo(20);
  expect(rows.find(r => r.id === 'iron_ore')?.used).toBeCloseTo(20);
  const restored = loadFromJSON(serialize(s)).state!;
  expect(restored.milestones).toEqual(s.milestones);
  expect(production(restored).rows).toEqual([]);
  advance(s, 62);
  expect(production(s).rows).toEqual([]);
});

it('advances on the matching receipt, not starting inventory or arbitrary deliveries', () => {
  const s = newGame();
  s.tiles['23,18'] = { type: 'belt', x: 23, y: 18, dir: 1, items: [{ id: 'coal', p: 1 }] };
  tick(s, 0.1);
  expect(factoryGuide(s)).toContain('铁矿');
  s.done.push('assembly');
  const t = place(s, 'assembler', 24, 17, { recipe: 'circuit' }).tile;
  if (t?.type !== 'assembler') throw new Error('Assembler placement failed');
  expect(place(s,'wind',24,14).ok).toBe(true);
  s.tiles['27,17'] = { type: 'pole', x: 27, y: 17 };
  const tower=s.tiles['24,18']=newTower('tower',24,18);
  configure(tower,0,'circuit',3000);
  expect(installSorter(s,'24,17','24,18').ok).toBe(true);
  t.inbuf = { iron_ingot: 2, copper_ingot: 1 };
  advance(s, 3);
  expect(s.milestones?.circuitStored).toBe(true);
  expect(factoryGuide(s)).toBeNull();
});

it('hands off at a shared midpoint across the longitude seam and turns toward the exit', () => {
  const s = newGame();
  const a: BeltTile = { type: 'belt', x: 383, y: 19, dir: 1, items: [{ id: 'coal', p: 1 }] };
  const b: BeltTile = { type: 'belt', x: 0, y: 19, dir: 2, items: [] };
  s.tiles['383,19'] = a; s.tiles['0,19'] = b;
  tick(s, 0.05);
  expect(entries(s, b)).toEqual([3]);
  expect(b.items[0].from).toBe(3);
  expect(b.items[0].p).toBeCloseTo(0.075);
  expect(track(a, 3, 1).x - track(b, 3, 0).x).toBe(384);
  expect(track(b, 3, 0).dx).toBe(1);
  expect(track(b, 3, 1).dy).toBeCloseTo(1);
  expect(track(b, 3, 0.5).x).toBeLessThan(0);
  b.dir = 3;
  b.items[0].p = 1;
  tick(s, 0.05);
  expect(b.items).toHaveLength(1);
});

it('does not send existing advanced saves back through the opening tutorial', () => {
  const s = newGame();
  delete s.milestones;
  s.done.push('assembly', 'matrix_lab');
  s.tiles['23,18'] = { type: 'belt', x: 23, y: 18, dir: 1, items: [{ id: 'iron_ingot', p: 1 }] };
  tick(s, 0.1);
  expect(factoryGuide(s)).toBeNull();
});

it('checks item type, recipe and free input space', () => {
  const t = newMachine('smelter', 1, 1, 'smelt_iron');
  expect(accepts(t, 'iron_ore')).toBe(true);
  expect(accepts(t, 'copper_ore')).toBe(false);
  t.inbuf.iron_ore = 24;
  expect(accepts(t, 'iron_ore')).toBe(false);
  const e = newMachine('ejector', 1, 2);
  expect(accepts(e, 'iron_ore')).toBe(false);
  expect(accepts(e, 'solar_sail')).toBe(true);
});

it('validates the entire line before charging and preserves copied recipe on each machine', () => {
  const s = newGame();
  const plan: Plan = { origin: { x: 383, y: 20 }, type: 'smelter', dir: 1, count: 3, recipe: 'smelt_copper' };
  expect(preview(s, plan).cells.map(t => t.x)).toEqual([383,0,1]);
  const inv = { ...s.inv };
  s.inv.iron_ingot = BUILDINGS.smelter.cost.iron_ingot!;
  expect(buildLine(s, plan).reason).toBeTruthy();
  expect(s.stats.placed).toBe(0);
  s.inv = inv;
  expect(buildLine(s, { ...plan, origin: { x: 23, y: 18 } }).reason).toBeTruthy();
  expect(buildLine(s, { ...plan, origin: { x: 12, y: 0 }, dir: 0 }).reason).toBeTruthy();
  expect(s.stats.placed).toBe(0);
  expect(buildLine(s, plan).reason).toBe('');
  expect(s.stats.placed).toBe(3);
  expect(s.tiles['0,20']).toMatchObject({ recipe: 'smelt_copper' });
  expect(setRecipe(s, 0, 20, 'circuit').ok).toBe(false);
});
