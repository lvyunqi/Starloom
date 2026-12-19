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

/** Round-to-nearest with longitude wrap: patch centres use the same torus metric as tiles. */
function wrapDx(ax: number, cx: number): number {
  let d = ax - cx;
  if (d > MAP_W / 2) d -= MAP_W;
  if (d < -MAP_W / 2) d += MAP_W;
  return d;
}

export function legacyMap(seed = 20261216,expandedAt=128): GeneratedMap {
  const W = MAP_W;
  const H = MAP_H;
  const res: Array<ItemId | null> = new Array(W * H).fill(null);
  // Ore fields over the whole sphere. Radii are in tiles (128 x 64 equirectangular grid: square at the equator).
  const patches: MapPatch[] = [
    // home region (around the landing crate at 24,18) — starter iron visible from the initial camera
    { type: 'iron_ore', x: 29, y: 21, rx: 2.7, ry: 2.1, name: '启明铁矿' },
    { type: 'iron_ore', x: 17, y: 21, rx: 3.6, ry: 3.0, name: '西岭铁矿' },
    { type: 'copper_ore', x: 18, y: 12, rx: 3.2, ry: 2.8, name: '橙谷铜矿' },
    { type: 'coal', x: 31, y: 12, rx: 2.9, ry: 2.6, name: '黑曜煤矿' },
    { type: 'stone', x: 31, y: 25, rx: 2.9, ry: 2.4, name: '灰岩采石场' },
    { type: 'iron_ore', x: 38, y: 29, rx: 2.8, ry: 2.6, name: '远星铁矿' },
    { type: 'copper_ore', x: 39, y: 7, rx: 2.7, ry: 2.4, name: '远星铜矿' },
    { type: 'stone', x: 7, y: 12, rx: 2.4, ry: 2.2, name: '西陲石场' },
    { type: 'coal', x: 7, y: 27, rx: 2.4, ry: 2.2, name: '西陲煤井' },
    // eastern hemisphere
    { type: 'iron_ore', x: 52, y: 8, rx: 3.0, ry: 2.6, name: '东原铁矿' },
    { type: 'copper_ore', x: 58, y: 29, rx: 3.0, ry: 2.6, name: '东原铜矿' },
    { type: 'coal', x: 47, y: 31, rx: 2.6, ry: 2.3, name: '东原煤田' },
    { type: 'stone', x: 60, y: 15, rx: 2.6, ry: 2.3, name: '东原石场' },
    { type: 'iron_ore', x: 70, y: 20, rx: 3.2, ry: 2.8, name: '天穹铁矿' },
    { type: 'coal', x: 78, y: 10, rx: 2.8, ry: 2.4, name: '天穹煤矿' },
    { type: 'copper_ore', x: 82, y: 31, rx: 3.0, ry: 2.6, name: '天穹铜矿' },
    { type: 'stone', x: 75, y: 39, rx: 2.6, ry: 2.4, name: '天穹石场' },
    // far side / south
    { type: 'iron_ore', x: 88, y: 15, rx: 2.8, ry: 2.5, name: '彼岸铁矿' },
    { type: 'copper_ore', x: 90, y: 39, rx: 2.6, ry: 2.2, name: '彼岸铜矿' },
    { type: 'coal', x: 40, y: 42, rx: 2.8, ry: 2.2, name: '南陆煤田' },
    { type: 'stone', x: 22, y: 39, rx: 2.6, ry: 2.2, name: '南陆石场' },
    { type: 'iron_ore', x: 30, y: 44, rx: 2.6, ry: 1.8, name: '南陆铁矿' },
    { type: 'copper_ore', x: 65, y: 43, rx: 2.6, ry: 1.8, name: '南陆铜矿' },
    // far north
    { type: 'iron_ore', x: 30, y: 3, rx: 2.8, ry: 1.6, name: '北原铁矿' },
    { type: 'coal', x: 60, y: 3, rx: 2.6, ry: 1.6, name: '北原煤矿' },
    { type: 'stone', x: 85, y: 4, rx: 2.4, ry: 1.6, name: '北原石场' },
    { type: 'copper_ore', x: 10, y: 4, rx: 2.4, ry: 1.6, name: '北原铜矿' },
    { type: 'iron_ore', x: 50, y: 4, rx: 2.4, ry: 1.4, name: '北原二号铁矿' },
    { type: 'copper_ore', x: 78, y: 44, rx: 2.4, ry: 1.4, name: '南陆二号铜矿' },
    // ---- new hemisphere x: 96..128 (the 96-wide v2 map is kept intact; the planet is now 128x64) ----
    { type: 'iron_ore', x: 100, y: 10, rx: 3.2, ry: 2.8, name: '晨星铁矿' },
    { type: 'copper_ore', x: 104, y: 26, rx: 3.0, ry: 2.6, name: '晨星铜矿' },
    { type: 'coal', x: 110, y: 40, rx: 3.0, ry: 2.6, name: '晨星煤田' },
    { type: 'stone', x: 98, y: 44, rx: 2.8, ry: 2.4, name: '晨星石场' },
    { type: 'iron_ore', x: 116, y: 18, rx: 3.0, ry: 2.6, name: '极东铁矿' },
    { type: 'copper_ore', x: 122, y: 48, rx: 2.8, ry: 2.4, name: '极东铜矿' },
    { type: 'coal', x: 120, y: 34, rx: 2.6, ry: 2.4, name: '极东煤矿' },
    { type: 'stone', x: 126, y: 12, rx: 2.6, ry: 2.4, name: '极东石场' },
    { type: 'iron_ore', x: 108, y: 54, rx: 3.0, ry: 2.2, name: '晨星南铁矿' },
    // ---- new rows y: 48..64 (southern lands) ----
    { type: 'iron_ore', x: 14, y: 52, rx: 3.0, ry: 2.4, name: '远南铁矿' },
    { type: 'copper_ore', x: 30, y: 56, rx: 3.0, ry: 2.2, name: '远南铜矿' },
    { type: 'coal', x: 52, y: 52, rx: 2.8, ry: 2.4, name: '远南煤田' },
    { type: 'stone', x: 70, y: 58, rx: 2.8, ry: 2.0, name: '远南石场' },
    { type: 'iron_ore', x: 88, y: 54, rx: 2.8, ry: 2.2, name: '远南二号铁矿' },
    { type: 'copper_ore', x: 42, y: 61, rx: 2.6, ry: 1.4, name: '南极铜矿' },
    { type: 'coal', x: 100, y: 60, rx: 2.6, ry: 1.5, name: '南极煤矿' },
    { type: 'stone', x: 6, y: 60, rx: 2.4, ry: 1.5, name: '南极石场' },
    { type: 'iron_ore', x: 118, y: 58, rx: 2.4, ry: 1.5, name: '南极铁矿' },
    // ---- new rows y: 0..8 (northern lands, 64 tall) ----
    { type: 'iron_ore', x: 12, y: 8, rx: 2.6, ry: 1.6, name: '极北铁矿' },
    { type: 'copper_ore', x: 44, y: 2, rx: 2.6, ry: 1.4, name: '极北铜矿' },
    { type: 'coal', x: 74, y: 6, rx: 2.6, ry: 1.6, name: '极北煤田' },
    { type: 'stone', x: 102, y: 3, rx: 2.6, ry: 1.4, name: '极北石场' },
  ];
  const owner = new Array<number>(W * H).fill(-1);

  for (let pi = 0; pi < patches.length; pi++) {
    const patch = patches[pi];
    for (let y = Math.max(0, patch.y - Math.ceil(patch.ry) - 2); y <= Math.min(H - 1, patch.y + Math.ceil(patch.ry) + 2); y++) {
      for (let x = Math.max(0, patch.x - Math.ceil(patch.rx) - 2); x <= Math.min(W - 1, patch.x + Math.ceil(patch.rx) + 2); x++) {
        // wrap-aware distance for patches close to the date line
        const dxm = wrapDx(x + 0.5, patch.x + 0.5) / patch.rx;
        const dy = (y + 0.5 - patch.y - 0.5) / patch.ry;
        const distance = Math.hypot(dxm, dy) + (hash(x, y, seed + pi * 97) - 0.5) * 0.42;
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
      res[(START_Y + dy) * W + ((START_X + dx + W) % W)] = null;
    }
  }

  // Keep the old ore pattern under migrated factories. Scatter smaller fields beyond it.
  const original=res.slice(0,W*64);
  for(let y=4;y<H-4;y+=16) for(let x=4;x<W-4;x+=18) {
    if(x<133 && y<115) continue;
    const cx=x+Math.floor(hash(x,y,seed)*9),cy=y+Math.floor(hash(y,x,seed)*8);
    const type=patches[Math.floor(hash(cx,cy,seed)*patches.length)].type;
    for(let j=-2;j<=2;j++) for(let i=-2;i<=2;i++) {
      if(i*i+j*j<=4 && cy+j<H && cx+i<W) res[(cy+j)*W+cx+i]=type;
    }
  }
  for(let y=0;y<64;y++) for(let x=0;x<128;x++) res[(y+48)*W+x+(x>=expandedAt?W-128:0)]=original[y*W+x];
  const deco = new Array<number>(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) deco[y * W + x] = hash(x, y, seed + 7);
  }
  return { W, H, res, deco, patches, seed };
}

import {spreadSites} from './rings';
import { deposits,reserves,type Resource } from './deposits';
import type { GameState, Inventory } from './types';
import { harvest } from './mining';
import { ITEMS } from './data';

export function generateMap(seed=20261216, expandedAt=128, factor=1,
  geology:NonNullable<GameState['geology']>={spent:{},veins:true}, expanded=true):GeneratedMap {
  const res=Array<ItemId|null>(MAP_W*MAP_H).fill(null);
  const amounts:Record<number,number>={}, resourceTotals:Inventory={}, patches:MapPatch[]=[];
  const survey=(previous=false)=>deposits(seed,factor,previous,!!geology.legacySurvey).map(site=>{
    if(geology.surveyCut && site.x>=geology.surveyCut) site.x+=MAP_W-320;
    return site;
  });
  const sites=new Map(survey().map(s=>[s.y*MAP_W+s.x,s]));
  // Old saves identify deposits by cell. Overlay their exact type and capacity
  // before debiting spent ore, so mining and depleted sites survive the upgrade.
  if(!geology.veins) {
    for(const site of survey(true)) sites.set(site.y*MAP_W+site.x,site);
  }
  for(const [k,id] of Object.entries(geology.retained??{})) {
    if(id==='water') continue;
    const type=id as Resource;
    sites.set(+k,{type,x:+k%MAP_W,y:Math.floor(+k/MAP_W),amount:Math.round(reserves[type]*factor)});
  }
  const rings=expanded?geology.rings:undefined;
  const positions=rings?spreadSites(sites,rings):undefined;
  const sourceSites:Record<number,number>={};
  for(const [key,{type,y,amount}] of sites) {
    const x=(positions?.get(key)??key)%MAP_W;
    const row=!expanded && y>=48 && y<112 ? y-48:y;
    const index=row*MAP_W+x;
    if(rings && key!==index) sourceSites[index]=key;
    res[index]=type;
    amounts[index]=Math.max(0,amount-(geology.spent[sourceSites[index]??index]??0));
    resourceTotals[type]=(resourceTotals[type]??0)+amounts[index];
    // Pre-expansion saves used a compact survey panel. Keep that metadata
    // bounded for compatibility while the actual resource array still carries
    // every finite site and its remaining amount.
    if (expanded || patches.length < 32) patches.push({x,y:row,type,rx:.5,ry:.5,name:ITEMS[type].name});
  }
  return {W:MAP_W,H:MAP_H,seed,res,rings,sourceSites,amounts,resourceTotals,patches,deco:[],depleted:0};
}

// Preserve only the ore actually under working fans on old worlds. Persist
// those exceptions once, even if a miner is subsequently moved or dismantled.
export function migrateGeology(s:GameState) {
  const retained:Record<number,ItemId>={};
  const miners=Object.values(s.tiles).filter(t=>t.type==='miner');
  if(miners.length) {
    const old=legacyMap(s.seed,s.expandedAt);
    for(const t of miners) {
      const h=harvest(old,t);
      for(const {x,y} of h.cells) retained[y*MAP_W+x]=h.ore!;
    }
  }
  return {spent:{},retained,veins:true};
}
