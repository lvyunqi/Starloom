import {fineAligned,DIVISIONS} from '../game/beltGrid';
import { MAX_BELT_LEVEL } from '../game/layout';
import {ATMOSPHERE_HEIGHT,BURST_FACTOR,type Velocity} from '../game/flight';
import {validDrops,restoreBeltRemainder} from '../game/drops';
import {validFelled} from '../game/forest';
import { validOrbit, validParcels, type Orbit } from '../game/orbit';
import {flightTier,FLIGHT_TIERS} from '../game/data';
import {validFreight} from './freight';
import {goal} from '../game/expedition';
import {validGeology} from '../game/deposits';
// Save envelope: format, creation, validation and summaries. Pure logic (no DOM).
import {validFloors,topFloor} from '../game/labs';
import type { GameState, MachineTile, Tile } from '../game/types';
import { isKit,used,BOX } from '../game/inventory';
import { validJobs } from '../game/craftPlan';
import { ITEMS, MAP_W, MAP_H, START_X, START_Y } from '../game/data';

export const SAVE_FORMAT = 'starloom-save';
export const SAVE_VERSION = 1;

export interface SaveView { yaw: number; pitch: number; dist: number; bx?: number; by?: number; alt?: number; flying?: boolean; orbit?: Orbit; drift?:Velocity }

export interface SaveEnvelope {
  format: string;
  version: number;
  savedAt: string;
  game: GameState;
  view?: SaveView;
}

/** Strip transient fields (map cache, events) and attach the camera view. */
export function makeEnvelope(state: GameState, view?: SaveView, now: Date = new Date()): SaveEnvelope {
  const json = JSON.stringify(state, (k, v) => (k === 'events' || k.startsWith('_')) ? undefined : v);
  const game = JSON.parse(json) as GameState;
  const env: SaveEnvelope = { format: SAVE_FORMAT, version: SAVE_VERSION, savedAt: now.toISOString(), game };
  if (view) { env.view = { yaw: view.yaw, pitch: view.pitch, dist: view.dist }; if (typeof view.bx === 'number' && typeof view.by === 'number') { env.view.bx = view.bx; env.view.by = view.by; }
    if (view.alt !== undefined) { env.view.alt = view.alt; env.view.flying = view.flying; env.view.orbit = view.orbit; env.view.drift = view.drift; }
  }
  return env;
}

export interface ValidationResult { ok: boolean; reason?: string; env?: SaveEnvelope }

function isObj(v: unknown): v is Record<string, unknown> { return typeof v === 'object' && v !== null && !Array.isArray(v); }

/** Validate an imported / stored envelope. Never throws. */
export function validateEnvelope(raw: unknown): ValidationResult {
  if (!isObj(raw)) return { ok: false, reason: '存档不是有效的 JSON 对象' };
  if (raw.format !== SAVE_FORMAT) return { ok: false, reason: '这不是星茧的存档文件（format 不匹配）' };
  if (typeof raw.version !== 'number' || !Number.isFinite(raw.version)) return { ok: false, reason: '存档缺少版本号' };
  if (raw.version > SAVE_VERSION) return { ok: false, reason: '存档来自更新的游戏版本（v' + raw.version + '），当前只支持 v' + SAVE_VERSION };
  if (raw.version < 1) return { ok: false, reason: '存档版本不受支持' };
  if (typeof raw.savedAt !== 'string') return { ok: false, reason: '存档缺少保存时间' };
  const g = raw.game;
  if (!isObj(g)) return { ok: false, reason: '存档缺少游戏数据' };
  if (typeof g.seed !== 'number' || !Number.isFinite(g.seed)) return { ok: false, reason: '存档的种子无效' };
  if (typeof g.time !== 'number' || !Number.isFinite(g.time) || g.time < 0) return { ok: false, reason: '存档的游戏时间无效' };
  if(!validGeology(g.geology)||g._map!==undefined) return {ok:false,reason:'矿点数据无效'};
  if(g.charge!==undefined && (typeof g.charge!=='number'||!Number.isFinite(g.charge)||g.charge<0||!Array.isArray(g.done)||g.charge>FLIGHT_TIERS[flightTier(g.done)].capacity)) return {ok:false,reason:'机甲能量无效'};
  if(g.visitedSystems!==undefined||g.scouting!==undefined) {
    const ids=new Set(isObj(g.galaxy)&&Array.isArray(g.galaxy.systems)?g.galaxy.systems.map((sys:any)=>sys?.id):[]);
    const visited=g.visitedSystems??[];
    if(!Array.isArray(visited)||visited.length>ids.size||new Set(visited).size!==visited.length||
       visited.some(id=>typeof id!=='string'||!ids.has(id))) return {ok:false,reason:'勘探记录无效'};
    const v=g.scouting;
    if(v!==undefined && (!isObj(v)||typeof v.system!=='string'||!ids.has(v.system)||visited.includes(v.system)||
      typeof v.left!=='number'||typeof v.total!=='number'||!Number.isFinite(v.total)||!Number.isFinite(v.left)||
      v.left<=0||v.left>v.total)) return {ok:false,reason:'勘探航程无效'};
  }
  if(g.world!==undefined && (!isObj(g.world)||typeof g.world.resourceMultiplier!=='number'||
    !Number.isFinite(g.world.resourceMultiplier)||g.world.resourceMultiplier<.25||g.world.resourceMultiplier>3||
    !['varied','frontier','abundant'].includes(String(g.world.ecology)))) return {ok:false,reason:'世界设置无效'};
  if(g.galaxy!==undefined) {
    const a=g.galaxy;
    if(!isObj(a)||!Array.isArray(a.systems)||!a.systems[0]?.planets?.[0]||a.systems.some(sys=>!isObj(sys)||typeof sys.name!=='string'||!isObj(sys.position)||
      ![sys.position.x,sys.position.y,sys.position.z].every(Number.isFinite)||
      (sys.positionAU!==undefined&&(!isObj(sys.positionAU)||![sys.positionAU.x,sys.positionAU.y,sys.positionAU.z].every(Number.isFinite)))||
      (sys.starMass!==undefined&&(typeof sys.starMass!=='number'||!Number.isFinite(sys.starMass)||sys.starMass<=0))||
      (sys.starRadius!==undefined&&(typeof sys.starRadius!=='number'||!Number.isFinite(sys.starRadius)||sys.starRadius<=0))||
      !Array.isArray(sys.planets)||sys.planets.some(p=>!isObj(p)||typeof p.name!=='string'||typeof p.type!=='string'||typeof p.orbit!=='number'||
        (p.orbitAU!==undefined&&(typeof p.orbitAU!=='number'||!Number.isFinite(p.orbitAU)||p.orbitAU<=0))||(p.radius!==undefined&&(typeof p.radius!=='number'||!Number.isFinite(p.radius)||p.radius<=0))||
        (p.phase!==undefined&&(typeof p.phase!=='number'||!Number.isFinite(p.phase)))||
        (p.axialTilt!==undefined&&(typeof p.axialTilt!=='number'||!Number.isFinite(p.axialTilt)||p.axialTilt<0||p.axialTilt>Math.PI))||
        (p.rotationHours!==undefined&&(typeof p.rotationHours!=='number'||!Number.isFinite(p.rotationHours)||p.rotationHours<=0))||typeof p.ecology!=='string'||!isObj(p.resources)||
        Object.entries(p.resources).some(([id,n])=>!Object.hasOwn(ITEMS,id)||typeof n!=='number'||!Number.isSafeInteger(n)||n<0)))) return {ok:false,reason:'星图储量无效'};
  }
  if(g.project!==undefined && (!isObj(g.project)||typeof g.project.rockets!=='number'||typeof g.project.panels!=='number'||
    g.project.rockets>goal.rockets||g.project.panels>g.project.rockets*6||[g.project.rockets,g.project.panels].some(n=>typeof n!=='number'||!Number.isSafeInteger(n)||n<0))) return {ok:false,reason:'球壳进度无效'};
  if(g.rocketsInFlight!==undefined&&(!Array.isArray(g.rocketsInFlight)||
     g.rocketsInFlight.length+Number(g.project?.rockets??0)>goal.rockets||
     g.rocketsInFlight.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<=0)))
    return {ok:false,reason:'在途火箭数据无效'};
  if (!isObj(g.inv)) return { ok: false, reason: '存档缺少库存' };
  if (g.milestones !== undefined && (!isObj(g.milestones) ||
      Object.values(g.milestones).some(v => typeof v !== 'boolean'))) return { ok: false, reason: '产线引导进度无效' };
  for (const [k, v] of Object.entries(g.inv)) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return { ok: false, reason: '库存数据无效：' + k };
  }
  if(g.beltQuarters!==undefined&&(!g.kits||!Number.isInteger(g.beltQuarters)||typeof g.beltQuarters!=='number'||g.beltQuarters<0||g.beltQuarters>=DIVISIONS))return {ok:false,reason:'传送带余料无效'};
  if(g.kits!==undefined && (!isObj(g.kits)||Object.entries(g.kits).some(([id,n])=>!isKit(id)||typeof n!=='number'||!Number.isSafeInteger(n)||n<0))) return {ok:false,reason:'设备库存无效'};
  if(g.jobs!==undefined && !validJobs(g.jobs)) return {ok:false,reason:'制造队列无效'};
  if (!isObj(g.tiles)) return { ok: false, reason: '存档缺少建筑数据' };
  for (const [k, t] of Object.entries(g.tiles)) {
    if (!isObj(t)) return { ok: false, reason: '建筑数据无效：' + k };
    if (typeof t.type !== 'string') return { ok: false, reason: '建筑类型无效：' + k };
    if (typeof t.x !== 'number' || typeof t.y !== 'number' || !Number.isFinite(t.x) || !Number.isFinite(t.y)) return { ok: false, reason: '建筑坐标无效：' + k };
    const [kx, ky] = k.split(',').map(Number);
    if (kx !== t.x || ky !== t.y) return { ok: false, reason: '建筑坐标与键不一致：' + k };
    if(t.fine!==undefined&&(!g.kits||t.type!=='belt'||t.fine!==true||t.bridge))return {ok:false,reason:'精铺标记无效'};
    if (t.fine?!fineAligned({x:t.x,y:t.y}):t.x < 0 || t.x >= MAP_W || t.y < 0 || t.y >= MAP_H || !Number.isInteger(t.x) || !Number.isInteger(t.y)) return { ok: false, reason: '建筑坐标越界：' + k };
    const type = t.type as string;
    if (t.facing !== undefined && (typeof t.facing!=='number' || ![0,1,2,3].includes(t.facing))) return {ok:false,reason:'建筑朝向无效'};
    if(t.tier!==undefined&&(typeof t.tier!=='number'||![1,2,3].includes(t.tier as number))) return {ok:false,reason:'设备等级无效：'+k};
    if (!['belt','miner','pump','well','exchange','launchpad','refinery','chemical','separator','smelter','assembler','lab','wind','solar','pole','pylon','spaceRelay','thermal','nuclear','fusionPlant','tank','tower','relay','storage','ejector'].includes(type)) return { ok: false, reason: '未知建筑类型：' + k };
    if(['thermal','nuclear','fusionPlant','tank'].includes(type)){
      if(!isObj(t.stock)||!isObj(t.inbuf)||!isObj(t.outbuf)||[t.stock,t.inbuf,t.outbuf].some(buffer=>Object.entries(buffer).some(([id,n])=>!Object.hasOwn(ITEMS,id)||typeof n!=='number'||!Number.isSafeInteger(n)||n<0)))return {ok:false,reason:'能源或液罐缓冲数据无效'};
      if(type==='tank'&&Object.entries(t.stock).filter(([,n])=>Number(n)>0).length>1)return {ok:false,reason:'液罐只能储存一种流体'};
      if(type==='tank'&&Object.values(t.stock).some(n=>Number(n)>10000))return {ok:false,reason:'液罐容量超限'};
      if(t.fire!==undefined&&(!isObj(t.fire)||typeof t.fire.id!=='string'||ITEMS[t.fire.id as keyof typeof ITEMS]?.fuel?.plant!==type||typeof t.fire.mj!=='number'||t.fire.mj<=0||t.fire.mj>ITEMS[t.fire.id as keyof typeof ITEMS].fuel!.mj))return {ok:false,reason:'燃料燃烧状态无效'};
    }
    if (type === 'belt') {
      if (typeof t.dir !== 'number' || ![0,1,2,3].includes(t.dir)) return { ok: false, reason: '传送带方向无效：' + k };
      if (!Array.isArray(t.items)) return { ok: false, reason: '传送带缺少物品列表：' + k };
      if(t.decks!==undefined && (!Array.isArray(t.decks)||t.decks.length>MAX_BELT_LEVEL||t.bridge)) return {ok:false,reason:'带层无效'};
      const decks=Array.isArray(t.decks)?t.decks:[];
      const heights=new Set<number>();
      for(const d of [t,...decks]) {
        if(!isObj(d)||d.fine!==t.fine||d.type!=='belt'||d.x!==t.x||d.y!==t.y||!Array.isArray(d.items)||typeof d.dir!=='number'||![0,1,2,3].includes(d.dir)||(d.tier!==undefined&&![1,2,3].includes(d.tier as number))) return {ok:false,reason:'高架带无效'};
        if(d.feed!==undefined && (typeof d.feed!=='number'||![0,1,2,3].includes(d.feed))) return {ok:false,reason:'出口方向无效'};
        const h=d.level??0,exit=d.rise??h;
        if(typeof h!=='number'||typeof exit!=='number'||![h,exit].every(v=>Number.isInteger(v)&&v>=0&&v<=MAX_BELT_LEVEL)||Math.abs(h-exit)>1||heights.has(h)||heights.has(exit)) return {ok:false,reason:'带层重叠'};
        heights.add(h);heights.add(exit);
      }
      const bridge = t.bridge;
      if (t.elevated || (bridge !== undefined && (!isObj(bridge) || bridge.elevated !== true ||
        bridge.type !== 'belt' || bridge.x !== t.x || bridge.y !== t.y || bridge.bridge !== undefined ||
        typeof bridge.dir !== 'number' || ![0,1,2,3].includes(bridge.dir) || bridge.dir % 2 === t.dir % 2 ||
        !Array.isArray(bridge.items)))) return { ok: false, reason: '跨线桥数据无效：' + k };
      const upper = isObj(bridge) && Array.isArray(bridge.items) ? bridge.items : [];
      for (const it of [...t.items, ...upper,...decks.flatMap(d=>d.items)]) {
        if (isObj(it) && it.from !== undefined && (typeof it.from !== 'number' || ![0,1,2,3].includes(it.from))) return { ok: false, reason: '货物入口方向无效：' + k };
        if (!isObj(it) || typeof it.id !== 'string' || typeof it.p !== 'number' || !Number.isFinite(it.p) || it.p < -0.001 || it.p > 1.001) return { ok: false, reason: '传送带物品数据无效：' + k };
      }
    }
    if(t.floors!==undefined&&!validFloors(t as unknown as MachineTile))return {ok:false,reason:'研究站分层数据无效'};
    if (type === 'storage') {
      const upper=t.upper??[];
      if(!Array.isArray(upper)||upper.length>7||upper.length!==t.stacked||t.capacity!==24*(1+upper.length)||
        [t.slots,...upper].some(b=>!isObj(b)||Object.entries(b).some(([id,n])=>!Object.hasOwn(ITEMS,id)||typeof n!=='number'||!Number.isSafeInteger(n)||n<0)||used(b as Record<string,number>)>BOX)) return {ok:false,reason:'储存层无效'};
      if(!isObj(t.slots) || typeof t.capacity!=='number' || t.capacity<1 || (t.stacked!==undefined && (typeof t.stacked!=='number' || !Number.isInteger(t.stacked)||t.stacked<0))) return {ok:false,reason:'储存箱数据无效：'+k};
    }
    if (type==='exchange'||type==='launchpad'||type === 'well'||type==='refinery'||type==='chemical'||type==='separator'||type === 'miner' || type === 'pump' || type === 'smelter' || type === 'assembler' || type === 'lab' || type === 'ejector') {
      if (typeof t.progress !== 'number' || !Number.isFinite(t.progress) || t.progress < 0 || t.progress > 1000) return { ok: false, reason: '机器进度无效：' + k };
      if (!isObj(t.inbuf) || !isObj(t.outbuf)) return { ok: false, reason: '机器缓冲无效：' + k };
      if (t.recipe !== null && t.recipe !== undefined && typeof t.recipe !== 'string') return { ok: false, reason: '机器配方无效：' + k };
    }
  }
  if(!validFreight(g as unknown as GameState))return {ok:false,reason:'物流塔或在途货物数据无效'};
  if (g.sorters !== undefined) {
    if (!Array.isArray(g.sorters)) return {ok:false,reason:'分拣器数据无效'};
    for (const f of g.sorters) {
      if (!isObj(f) || typeof f.from!=='string' || typeof f.to!=='string' || f.from===f.to ||
        !Object.hasOwn(g.tiles,f.from) || !Object.hasOwn(g.tiles,f.to)) return {ok:false,reason:'分拣器端点无效'};
      for(const [key,storey,p] of [[f.from,f.fromStorey,f.fromPort],[f.to,f.toStorey,f.toPort]] as const) {
        const tile=g.tiles[key];
        if(!isObj(tile)) return {ok:false,reason:'分拣器端点无效'};
        const h=storey??0;
        if(typeof h!=='number'||!Number.isInteger(h)||h<0||(tile.type==='belt'?
          ![tile,...Array.isArray(tile.decks)?tile.decks:[]].some(d=>(d.level??0)===h):
          h>topFloor(tile as unknown as Tile))) return {ok:false,reason:'分拣器层高无效'};
        if(p!==undefined&&(!isObj(p)||typeof p.side!=='number'||![0,1,2,3].includes(p.side)||
          typeof p.slot!=='number'||!(tile.type==='storage'?[0,1,2]:tile.wide?[-1,0,1]:[0]).includes(p.slot)))
          return {ok:false,reason:'分拣器通道无效'};
      }
      if(f.tier!==undefined&&![1,2,3].includes(f.tier as number)) return {ok:false,reason:'分拣器等级无效'};
      if(f.filter!==undefined&&(typeof f.filter!=='string'||!Object.hasOwn(ITEMS,f.filter)))return {ok:false,reason:'分拣器筛选无效'};
      if(f.outlet!==undefined&&f.outlet!==0&&f.outlet!==1)return {ok:false,reason:'分拣器出口无效'};
      const c=f.cargo;
      if(c!==undefined && (!isObj(c)||typeof c.id!=='string'||!Object.hasOwn(ITEMS,c.id)||
        (c.pickup!==undefined && (typeof c.pickup!=='number'||!Number.isFinite(c.pickup)||c.pickup<0||c.pickup>1))||
        (c.from!==undefined && (typeof c.from!=='number'||![0,1,2,3].includes(c.from)))||
        typeof c.progress!=='number'||!Number.isFinite(c.progress)||c.progress<0||c.progress>1))
        return {ok:false,reason:'分拣器货物无效'};
    }
  }
  if (!Array.isArray(g.done)) return { ok: false, reason: '科技完成列表无效' };
  if(g.chambers!==undefined&&(!Array.isArray(g.chambers)||g.chambers.length!==6||g.chambers.some(slot=>slot!==null&&(!isObj(slot)||typeof slot.id!=='string'||!ITEMS[slot.id as keyof typeof ITEMS]?.fuel||typeof slot.count!=='number'||!Number.isSafeInteger(slot.count)||slot.count<1||slot.count>99))))return {ok:false,reason:'机甲燃料舱数据无效'};
  if(g.core!==undefined&&(!isObj(g.core)||typeof g.core.id!=='string'||!ITEMS[g.core.id as keyof typeof ITEMS]?.fuel||typeof g.core.mj!=='number'||g.core.mj<=0||g.core.mj>ITEMS[g.core.id as keyof typeof ITEMS].fuel!.mj))return {ok:false,reason:'机甲燃烧核心数据无效'};
  if(g.drops!==undefined&&!validDrops(g.drops))return {ok:false,reason:'掉落物无效'};
  if(g.felled!==undefined&&!validFelled(g.felled))return {ok:false,reason:'林地记录无效'};
  if(g.parcels!==undefined&&!validParcels(g.parcels))return {ok:false,reason:'在轨物品无效'};
  if(g.boostLeft!==undefined&&(typeof g.boostLeft!=='number'||!Number.isFinite(g.boostLeft)||g.boostLeft<0||g.boostLeft>15))return {ok:false,reason:'速率芯余量无效'};
  if(g.burstCell!==undefined&&(typeof g.burstCell!=='string'||!Object.hasOwn(ITEMS,g.burstCell)||!ITEMS[g.burstCell as keyof typeof ITEMS].boost))return {ok:false,reason:'机甲速率物品无效'};
  if(g.burstCount!==undefined&&(typeof g.burstCount!=='number'||!Number.isSafeInteger(g.burstCount)||g.burstCount<0||g.burstCount>50))return {ok:false,reason:'机甲速率物品数量无效'};
  if (g.active !== null && g.active !== undefined && !isObj(g.active)) return { ok: false, reason: '正在进行的科技数据无效' };
  if (g.dyson !== undefined && (!isObj(g.dyson) || typeof g.dyson.sails !== 'number')) return { ok: false, reason: '戴森球数据无效' };
  if (raw.view !== undefined) {
    const v = raw.view as unknown;
    if (!isObj(v) || typeof v.yaw !== 'number' || typeof v.pitch !== 'number' || typeof v.dist !== 'number') return { ok: false, reason: '相机视角数据无效' };
    if (v.drift !== undefined && (!isObj(v.drift) || v.orbit || !v.flying || typeof v.alt!=='number' || v.alt < ATMOSPHERE_HEIGHT ||
        ![v.drift.east,v.drift.north,v.drift.up].every(Number.isFinite) ||
        Math.hypot(Number(v.drift.east),Number(v.drift.north),Number(v.drift.up)) > FLIGHT_TIERS.at(-1)!.speed * BURST_FACTOR + .001))
      return {ok:false,reason:'巡航速度无效'};
    if (v.orbit !== undefined && (!validOrbit(v.orbit) || !v.flying || !v.alt)) return {ok:false,reason:'同步轨道无效'};
    if (v.alt !== undefined && (typeof v.alt!=='number' || !Number.isFinite(v.alt) || v.alt < 0 || v.alt > 1e7)) return {ok:false,reason:'飞行高度无效'};
    if (v.flying !== undefined && typeof v.flying !== 'boolean') return {ok:false,reason:'飞行状态无效'};
    if (v.bx !== undefined && (typeof v.bx !== 'number' || !Number.isFinite(v.bx) || v.bx < 0 || v.bx >= MAP_W)) return { ok: false, reason: '机器人位置数据无效' };
    if (v.by !== undefined && (typeof v.by !== 'number' || !Number.isFinite(v.by) || v.by < 0 || v.by >= MAP_H)) return { ok: false, reason: '机器人位置数据无效' };
  }
  return { ok: true, env: raw as unknown as SaveEnvelope };
}

export function parseEnvelope(text: string): ValidationResult {
  if (typeof text !== 'string' || text.trim() === '') return { ok: false, reason: '存档内容为空' };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, reason: '存档不是合法的 JSON 文本' }; }
  const result=validateEnvelope(raw);
  if(result.ok&&result.env){
    const {game,view}=result.env;
    restoreBeltRemainder(game,{x:view?.bx??START_X,y:view?.by??START_Y});
  }
  return result;
}

export interface SaveSummary { savedAt: string; seed: number; minutes: number; buildings: number; machines: number; sails: number; techs: number; placed: number }

export function summarize(env: SaveEnvelope): SaveSummary {
  const g = env.game;
  const tiles = Object.values(g.tiles);
  return {
    savedAt: env.savedAt, seed: g.seed, minutes: Math.floor(g.time / 60),
    buildings: tiles.length, machines: tiles.filter(t => t.type !== 'belt').length,
    sails: g.dyson?.sails ?? 0, techs: g.done.length, placed: g.stats?.placed ?? 0,
  };
}
