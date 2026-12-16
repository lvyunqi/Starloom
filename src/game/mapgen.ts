import { MAP_H, MAP_W } from './data.js';
import type { GeneratedMap, ItemId, MapPatch } from './types.js';

const START_X = 24;
const START_Y = 18;

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function generateMap(seed = 20261216): GeneratedMap {
  const W = MAP_W;
  const H = MAP_H;
  const res: Array<ItemId | null> = new Array(W * H).fill(null);
  const patches: MapPatch[] = [
    { type: 'iron_ore', x: 17, y: 21, rx: 3.7, ry: 3.1, name: '西岭铁矿' },
    { type: 'copper_ore', x: 18, y: 12, rx: 3.1, ry: 2.7, name: '橙谷铜矿' },
    { type: 'coal', x: 31, y: 12, rx: 2.9, ry: 2.5, name: '黑曜煤矿' },
    { type: 'stone', x: 31, y: 25, rx: 2.9, ry: 2.4, name: '灰岩采石场' },
    { type: 'iron_ore', x: 38, y: 27, rx: 2.6, ry: 2.3, name: '远星铁矿' },
    { type: 'copper_ore', x: 38, y: 8, rx: 2.5, ry: 2.3, name: '远星铜矿' },
    { type: 'stone', x: 7, y: 12, rx: 2.4, ry: 2.2, name: '西陲石场' },
    { type: 'coal', x: 7, y: 27, rx: 2.4, ry: 2.2, name: '西陲煤井' },
  ];
  const owner = new Array<number>(W * H).fill(-1);

  for (let pi = 0; pi < patches.length; pi++) {
    const patch = patches[pi];
    for (let y = Math.max(0, patch.y - Math.ceil(patch.ry) - 2); y <= Math.min(H - 1, patch.y + Math.ceil(patch.ry) + 2); y++) {
      for (let x = Math.max(0, patch.x - Math.ceil(patch.rx) - 2); x <= Math.min(W - 1, patch.x + Math.ceil(patch.rx) + 2); x++) {
        const dx = (x + 0.5 - patch.x - 0.5) / patch.rx;
        const dy = (y + 0.5 - patch.y - 0.5) / patch.ry;
        const distance = Math.hypot(dx, dy) + (hash(x, y, seed + pi * 97) - 0.5) * 0.42;
        const index = y * W + x;
        if (distance < 0.93 && owner[index] === -1) {
          res[index] = patch.type;
          owner[index] = pi;
        }
      }
    }
  }

  // Keep the landing pad and its immediate ring clear.
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      res[(START_Y + dy) * W + (START_X + dx)] = null;
    }
  }

  const deco = new Array<number>(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) deco[y * W + x] = hash(x, y, seed + 7);
  }
  return { W, H, res, deco, patches, seed };
}
