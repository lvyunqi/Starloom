import { BELT_GAP, BELT_SPEED, DIRS, EJECTOR_CAP, MACHINE_IN_CAP, MAP_W, MAP_H, RECIPES } from './data';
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
  if (b.elevated || b.bridge) return [(b.dir + 2) % 4 as Direction];
  const dirs: Direction[] = [];
  const feeds = connections(s).incoming.get(b) ?? [];
  for (const i of [2, 1, 3]) {
    const d = (b.dir + i) % 4 as Direction;
    const n = adjacent(s, b, d);
    if ((n?.type === 'belt' && n.dir === (d + 2) % 4) || feeds.some(f => f.entry === d)) dirs.push(d);
  }
  return dirs.length ? dirs : [(b.dir + 2) % 4 as Direction];
}

export function lane(b: BeltTile, dir: number) {
  return b.bridge && b.dir % 2 !== dir % 2 ? b.bridge : b;
}

// One lane per distinct feed, with extra lanes when a single belt cannot keep up.
// Assembly lines mirror the feed bank on the output side for balanced fan-out.
export function portBudget(t: Tile) {
  if (t.type === 'miner') return { inputs: 0, outputs: 1 };
  if (t.type === 'depot') return { inputs: 4, outputs: 0 };
  if (t.type === 'ejector') return { inputs: 1, outputs: 0 };
  const r = 'recipe' in t && t.recipe && RECIPES[t.recipe];
  if (!r) return { inputs: 0, outputs: 0 };
  const lanes = (flow: typeof r.in) => Object.values(flow).reduce((sum, n) =>
    sum + Math.ceil(n * BELT_GAP / (r.time * BELT_SPEED)), 0);
  const inputs = lanes(r.in);
  return { inputs, outputs: Math.max(lanes(r.out), t.type === 'assembler' ? inputs : 1) };
}

export interface Link { source: Tile; target: Tile; entry: Direction }
interface Network {
  placed: number; removed: number;
  incoming: Map<Tile, Link[]>; outgoing: Map<Tile, Link[]>;
}
const networks = new WeakMap<GameState, Network>();
export function invalidateLinks(s: GameState) { networks.delete(s); }

export function connections(s: GameState): Network {
  const { placed, removed } = s.stats;
  const cached = networks.get(s);
  if (cached && cached.placed === placed && cached.removed === removed) return cached;
  const incoming = new Map<Tile, Link[]>(), outgoing = new Map<Tile, Link[]>();
  const machines = Object.values(s.tiles).filter(t => 'inbuf' in t || t.type === 'depot');
  const budgets = new Map<Tile, ReturnType<typeof portBudget>>(machines.map(t => [t, portBudget(t)] as const));
  function connect(source: Tile, target: Tile, entry: Direction) {
    const a = outgoing.get(source) ?? [], b = incoming.get(target) ?? [];
    if (a.length >= (budgets.get(source)?.outputs ?? 1) || b.length >= (budgets.get(target)?.inputs ?? 1)) return;
    const link = { source, target, entry };
    a.push(link); b.push(link);
    outgoing.set(source, a); incoming.set(target, b);
  }
  const sides = [0,1,2,3] as const;
  // An explicitly aimed input takes precedence over adjacent direct feeding.
  for (const t of machines) for (const d of sides) {
    const n = adjacent(s, t, d);
    if (n?.type === 'belt' && lane(n,d).dir === (d + 2) % 4) connect(lane(n,d), t, d);
  }
  for (const t of machines) {
    const ids = outputs(s, t);
    if (!ids.length) continue;
    for (const d of sides) {
      const n = adjacent(s, t, d);
      if (!n || n.type === 'belt') continue;
      if (n.type === 'depot' || ids.some(id => n.type === 'ejector' ? id === 'solar_sail' :
        'recipe' in n && n.recipe && RECIPES[n.recipe]?.in[id])) connect(t, n, (d + 2) % 4 as Direction);
    }
    for (const offset of [0, 1, 3]) for (const d of sides) {
      const n = adjacent(s, t, d);
      if (n?.type === 'belt' && (!n.bridge || !offset) && lane(n,d).dir === (d + offset) % 4) connect(t, lane(n,d), (d + 2) % 4 as Direction);
    }
  }
  // Reserve corner chutes only for unclaimed belt starts facing away from the assembler.
  for (const t of machines) {
    if (t.type !== 'assembler' || portBudget(t).outputs < 2) continue;
    for (const d of sides) for (const side of [1, 3]) {
      const [dx, dy] = DIRS[d], [sx, sy] = DIRS[(d + side) % 4];
      const n = s.tiles[((t.x + dx + sx + MAP_W) % MAP_W) + ',' + (t.y + dy + sy)];
      if (n?.type !== 'belt' || n.bridge || n.dir !== d || incoming.has(n)) continue;
      const entry = (d + 2) % 4 as Direction;
      const behind = adjacent(s, n, entry);
      if (behind && (behind.type !== 'belt' || behind.dir === d)) continue;
      connect(t, n, entry);
    }
  }
  const network = { placed, removed, incoming, outgoing };
  networks.set(s, network);
  return network;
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
