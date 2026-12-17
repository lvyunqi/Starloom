import { DIRS, EJECTOR_CAP, MACHINE_IN_CAP, MAP_W, MAP_H, RECIPES } from './data';
import type { BeltTile, Direction, GameState, ItemId, Tile } from './types';

export function adjacent(s: GameState, t: Tile, d: number) {
  const [dx, dy] = DIRS[d];
  const y = t.y + dy;
  return y < 0 || y >= MAP_H ? undefined : s.tiles[((t.x + dx + MAP_W) % MAP_W) + ',' + y];
}

export function accepts(t: Tile, item?: ItemId) {
  if (t.type === 'depot') return true;
  if (t.type === 'ejector') return (!item || item === 'solar_sail') && (t.inbuf.solar_sail ?? 0) < EJECTOR_CAP;
  if (!('recipe' in t) || !t.recipe) return false;
  const r = RECIPES[t.recipe];
  return !!r && (item ? !!r.in[item] && (t.inbuf[item] ?? 0) < MACHINE_IN_CAP :
    Object.keys(r.in).some(k => (t.inbuf[k as ItemId] ?? 0) < MACHINE_IN_CAP));
}

export function outputs(s: GameState, t: Tile): ItemId[] {
  if (t.type === 'miner') {
    const ore = s._map?.res[t.y * MAP_W + t.x];
    return ore ? [ore] : [];
  }
  if ('recipe' in t && t.recipe && RECIPES[t.recipe]) return Object.keys(RECIPES[t.recipe].out) as ItemId[];
  return [];
}

export function entries(s: GameState, b: BeltTile) {
  const dirs: Direction[] = [];
  for (const i of [2, 1, 3]) {
    const d = (b.dir + i) % 4 as Direction;
    const n = adjacent(s, b, d);
    if (n && (n.type === 'belt' ? n.dir === (d + 2) % 4 : outputs(s, n).length)) dirs.push(d);
  }
  return dirs.length ? dirs : [(b.dir + 2) % 4 as Direction];
}

// Grid-space path between shared edge midpoints. Quarter turns meet the straight sections tangentially.
export function track(b: BeltTile, from: Direction, p: number) {
  const [ax, ay] = DIRS[from], [bx, by] = DIRS[b.dir];
  const straight = (from + 2) % 4 === b.dir;
  const angle = p * Math.PI / 2;
  const u = straight ? 1 - p : 1 - Math.sin(angle);
  const v = straight ? p : 1 - Math.cos(angle);
  const dx = straight ? bx : -ax * Math.cos(angle) + bx * Math.sin(angle);
  const dy = straight ? by : -ay * Math.cos(angle) + by * Math.sin(angle);
  return { x: b.x + (ax * u + bx * v) / 2, y: b.y + (ay * u + by * v) / 2, dx, dy };
}
