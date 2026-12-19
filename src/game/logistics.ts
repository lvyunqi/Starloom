import {isTower,room,supplies,specs,bayFor,type Supply} from './freight';
import {gridNeighbor} from './rings';
import { address,beltOwner,wrap,socket,STORAGE_SLOTS,storageBeltCell,offset } from './layout';
import { equipment,canReturn,bins,receiving,used,BOX } from './inventory';
import { harvest } from './mining';
import {recipeRate} from './rates';
import {isLiquid,LIQUID_TANK_CAPACITY} from './liquids';
import { DIRS, EJECTOR_CAP, MACHINE_IN_CAP, RECIPES, ITEMS } from './data';
import type { BeltTile, Direction, GameState, ItemId, Sorter, Tile } from './types';

export function adjacent(s: GameState, t: Tile, d: number) {
  const p=gridNeighbor(t.x,t.y,d,s.geology?.rings);
  return p?s.tiles[p.x+','+p.y]:undefined;
}

export function accepts(t: Tile, item?: ItemId) {
  if(t.type==='thermal'||t.type==='nuclear'||t.type==='fusionPlant'){
    const count=Object.values(t.inbuf).reduce((sum,n)=>sum+(n??0),0);
    return item?ITEMS[item]?.fuel?.plant===t.type&&(t.inbuf[item]??0)<99:count<99;
  }
  if(t.type==='tank'){
    const id=Object.keys(t.stock).find(key=>(t.stock[key as ItemId]??0)>0);
    const amount=id?t.stock[id as ItemId]??0:0;
    return item?isLiquid(item)&&(!id||id===item)&&amount<LIQUID_TANK_CAPACITY:amount<LIQUID_TANK_CAPACITY;
  }
  if(isTower(t)){
    if(!item)return t.bays.some(b=>room(b)>0);
    const b=bayFor(t,item);
    return b?room(b)>0:supplies.includes(item as Supply)&&(t.dock[item]??0)<specs[t.type][item as Supply];
  }
  if(t.type==='storage') return item?!!receiving(t,item):bins(t).some(b=>used(b)<BOX);
  if(t.type==='launchpad')return !item||item==='rocket'&&(t.inbuf.rocket??0)<4||item==='panel'&&(t.inbuf.panel??0)<24;
  if (t.type === 'ejector') return (!item || item === 'solar_sail') && (t.inbuf.solar_sail ?? 0) < EJECTOR_CAP;
  if (!('recipe' in t) || !t.recipe) return false;
  const r = RECIPES[t.recipe];
  return !!r && (item ? !!r.in[item] && (t.inbuf[item] ?? 0) < MACHINE_IN_CAP :
    Object.keys(r.in).some(k => (t.inbuf[k as ItemId] ?? 0) < MACHINE_IN_CAP));
}

export function outputs(s: GameState, t: Tile): ItemId[] {
  if(t.type==='thermal'||t.type==='nuclear'||t.type==='fusionPlant')
    return Object.keys(ITEMS).filter(id=>ITEMS[id as ItemId]?.fuel?.plant===t.type) as ItemId[];
  if(t.type==='tank')return Object.keys(ITEMS).filter(id=>ITEMS[id as ItemId]?.kind==='fluid') as ItemId[];
  if(isTower(t))return t.bays.map(b=>b.id);
  if(t.type==='storage') return bins(t).flatMap(bin=>Object.keys(bin).filter(k=>bin[k as ItemId]) as ItemId[]);
  if(t.type==='pump') return ['water'];
  if (t.type === 'miner'||t.type==='well') {
    const ore = s._map && harvest(s._map,t).ore;
    return ore ? [ore] : Object.keys(t.outbuf).filter(k=>t.outbuf[k as ItemId]) as ItemId[];
  }
  if ('recipe' in t && t.recipe && RECIPES[t.recipe]) return Object.keys(RECIPES[t.recipe].out) as ItemId[];
  return [];
}

export function paths(b:BeltTile) {return [b,...b.decks??[],...b.bridge?[b.bridge]:[]];}
export function downstream(b:BeltTile,cell:BeltTile) {
  if(cell.bridge) return (b.rise??b.level??0)===0 ? lane(cell,b.dir) : undefined;
  return paths(cell).find(t=>(t.level??0)===(b.rise??b.level??0));
}

export function beltSegment(s:GameState,seed:BeltTile) {
  const next=(b:BeltTile)=>{
    const cell=adjacent(s,b,b.dir);
    const n=cell?.type==='belt'?downstream(b,cell):undefined;
    return n && n.dir!==(b.dir+2)%4?n:undefined;
  };
  const feeds=(b:BeltTile)=>{
    const lanes:BeltTile[]=[];
    for(let d=0;d<4;d++) {
      const cell=adjacent(s,b,d);
      if(cell?.type==='belt') for(const t of paths(cell)) {
        if(t.dir===(d+2)%4 && next(t)===b) lanes.push(t);
      }
    }
    return lanes;
  };
  const result=new Set([seed]);
  const direct=(b:BeltTile)=>connections(s).incoming.get(b)?.some(f=>!f.sorter);
  let p=seed;
  while(!direct(p)) {
    const prev=feeds(p);
    if(prev.length!==1 || result.has(prev[0])) break;
    if(feeds(prev[0]).length+Number(!!direct(prev[0]))>1) break;
    result.add(prev[0]);
    p=prev[0];
  }
  for(let n=next(seed);n && !result.has(n) && !direct(n) && feeds(n).length===1;n=next(n)) result.add(n);
  return [...result];
}

// Repack only the surviving lanes. A legacy arched bridge becomes a straight
// lane when its crossing is removed. Independent decks keep their levels.
export function remainingLanes(cell:BeltTile,removed:Set<Tile>):BeltTile|undefined {
  const [first,...rest]=paths(cell).filter(t=>!removed.has(t));
  if(!first) return;
  const {bridge,decks,elevated,...base}=first;
  if(rest.length) {
    if(rest[0].elevated) return {...base,bridge:rest[0]};
    return {...base,decks:rest};
  }
  return base;
}
export function entries(s: GameState, b: BeltTile) {
  if (b.elevated || b.bridge) return [(b.dir + 2) % 4 as Direction];
  const dirs: Direction[] = [];
  const feeds = connections(s).incoming.get(b) ?? [];
  for (const i of [2, 1, 3]) {
    const d = (b.dir + i) % 4 as Direction;
    const n = adjacent(s, b, d);
    if ((n?.type === 'belt' && paths(n).some(t=>t.dir===(d+2)%4 && (t.rise??t.level??0)===(b.level??0))) || feeds.some(f => !f.sorter && f.entry === d)) dirs.push(d);
  }
  return dirs.length ? dirs : [(b.dir + 2) % 4 as Direction];
}

export function lane(b: BeltTile, dir: number) {
  return b.bridge && b.dir % 2 !== dir % 2 ? b.bridge : b;
}

// One lane per distinct feed, with extra lanes when a single belt cannot keep up.
// Assembly lines mirror the feed bank on the output side for balanced fan-out.
export function portBudget(t: Tile) {
  if (t.type === 'well'||t.type === 'pump'||t.type === 'miner') return { inputs: 0, outputs: 1 };
  if(isTower(t))return {inputs:7,outputs:5};
  if (t.type === 'storage') return { inputs: 8, outputs: 8 };
  if (t.type==='launchpad')return {inputs:2,outputs:0};
  if (t.type === 'ejector') return { inputs: 1, outputs: 0 };
  if(t.type==='thermal'||t.type==='nuclear'||t.type==='fusionPlant')return {inputs:3,outputs:3};
  if(t.type==='tank')return {inputs:4,outputs:4};
  const r = 'recipe' in t && t.recipe && RECIPES[t.recipe];
  if (!r) return { inputs: 0, outputs: 0 };
  if(!('recipe' in t)||!t.recipe)return {inputs:0,outputs:0};
  const {feeds,exits}=recipeRate(t.recipe,t.tier??1);
  return {inputs:feeds,outputs:Math.max(exits,t.type==='assembler'?feeds:1)};
}

export const sorterCost = equipment.sorter.cost;
export function sorterError(s:GameState, from:string, to:string) {
  const a=s.tiles[from], b=s.tiles[to];
  if (!a || !b || a===b) return '选择两个不同的端点';
  const pa=socket(a,b),pb=socket(b,a);
  const dx=offset(pa.x,pb.x)/Math.min(a.pitch??1,b.pitch??1),dy=pa.y-pb.y;
  if(dx*dx+dy*dy>4) return '分拣距离最多两格';
  for(const t of [a,b]) {
    if(!t.wide) continue;
    const key=t===a?from:to,port=t===a?pa:pb;
    if(s.sorters?.some(f=>{
      const other=f.from===key?s.tiles[f.to]:f.to===key?s.tiles[f.from]:null;
      return other && socket(t,other).id===port.id;
    })) return '接口已占用';
  }
  if ((a.type==='belt'&&(a.level||a.rise))||(b.type==='belt'&&(b.level||b.rise))) return '分拣器只能接地面带';
  if (a.type==='storage'||b.type==='storage') return '储存箱每面两个直连带口';
  if (a.type==='well'||b.type==='well'||a.type==='miner' || b.type==='miner'||a.type==='pump'||b.type==='pump') return '采集设备只从固定出口直连传送带';
  if (a.type==='belt' && b.type==='belt') return '至少一端需要建筑';
  if (s.sorters?.some(f=>f.from===from && f.to===to || f.from===to && f.to===from)) return '已有分拣器';
  if (a.type!=='belt' && (s.sorters?.filter(f=>f.from===from).length ?? 0)>=portBudget(a).outputs) return '起点无可用出口';
  if (b.type!=='belt' && (s.sorters?.filter(f=>f.to===to).length ?? 0)>=portBudget(b).inputs) return '终点无可用入口';
  if (a.type!=='belt' && b.type!=='belt' && !outputs(s,a).some(id=>accepts(b,id))) return '两端配方不匹配';
  if(s.kits) return s.kits.sorter?'':'分拣器库存不足';
  if (!s.inv.gear || !s.inv.iron_ingot) return '需要齿轮和铁锭各 1';
  return '';
}
export function installSorter(s:GameState,from:string,to:string) {
  const reason=sorterError(s,from,to);
  if(reason) return {ok:false,reason};
  if(s.kits) s.kits.sorter!--; else { s.inv.gear!--; s.inv.iron_ingot!--; }
  const source=s.tiles[from],target=s.tiles[to];
  const link:Sorter={from,to};
  if(isTower(source))link.filter=source.bays.find(b=>target.type==='belt'||accepts(target,b.id))?.id;
  if(source.type==='refinery'&&source.recipe){
    const products=Object.keys(RECIPES[source.recipe].out) as ItemId[];
    if(source.swapOutputs)products.reverse();
    const free=([0,1] as const).filter(i=>!s.sorters?.some(f=>f.from===from&&f.outlet===i));
    const match=free.find(i=>target.type==='belt'||isTower(target)&&accepts(target,products[i])||
      ('recipe' in target&&target.recipe&&RECIPES[target.recipe].in[products[i]]));
    link.outlet=match??free[0];
  }
  (s.sorters ??= []).push(link);
  invalidateLinks(s);
  return {ok:true};
}
export function detachSorter(s:GameState,index:number) {
  const f=s.sorters?.[index];
  if(!f || !canReturn(s,{sorter:1},f.cargo?{[f.cargo.id]:1}:{})) return false;
  if(f.cargo) s.inv[f.cargo.id]=(s.inv[f.cargo.id]??0)+1;
  s.sorters!.splice(index,1);
  if(s.kits) {s.kits.sorter=(s.kits.sorter??0)+1;invalidateLinks(s);return true;}
  s.inv.gear=(s.inv.gear ?? 0)+1;
  s.inv.iron_ingot=(s.inv.iron_ingot ?? 0)+1;
  invalidateLinks(s);
  return true;
}

export interface Link { sorter?:Sorter; source: Tile; target: Tile; entry: Direction }
interface Door {side:number; shift:number; short:boolean}
interface BeltRun {start:number;length:number;input?:Door;output?:Door}
interface Network {
  placed: number; removed: number;
  incoming: Map<Tile, Link[]>; outgoing: Map<Tile, Link[]>;
  ranges: Map<BeltTile,BeltRun>;
}
const networks = new WeakMap<GameState, Network>();
export function invalidateLinks(s: GameState) { networks.delete(s); }

export function connections(s: GameState): Network {
  const { placed, removed } = s.stats;
  const cached = networks.get(s);
  if (cached && cached.placed === placed && cached.removed === removed) return cached;
  const incoming = new Map<Tile, Link[]>(), outgoing = new Map<Tile, Link[]>();
  const ranges=new Map<BeltTile,BeltRun>();
  function connect(link:Link) {
    const {source,target}=link;
    // Position 0..1 on a belt includes any extra run inside the crate door.
    const belt=source.type==='storage' ? target : target.type==='storage' ? source : null;
    if(belt?.type==='belt') {
      const box=source.type==='storage'?source:target;
      const range:BeltRun=ranges.get(belt)??{start:0,length:1};
      const dx=offset(box.x,belt.x)/(box.pitch??1),dy=belt.y-box.y;
      const side=source.type==='storage'?(link.entry+2)%4:link.entry;
      const slot=(side%2?dy:dx)<0?0:1;
      const short=Math.max(Math.abs(dx),Math.abs(dy))===1;
      const door={side,shift:(slot-.5)*.8-(side%2?dy:dx),short};
      const extra=short?DOOR_RUN-1:DOOR_RUN;
      if(source.type==='storage') {
        range.input=door;
        range.start=-extra;
      } else range.output=door;
      range.length+=extra;
      ranges.set(belt,range);
    }
    if(!outgoing.has(source)) outgoing.set(source,[]);
    if(!incoming.has(target)) incoming.set(target,[]);
    outgoing.get(source)!.push(link);
    incoming.get(target)!.push(link);
  }
  for (const source of Object.values(s.tiles)) {
    if(source.type==='storage') for(const d of [0,1,2,3] as Direction[]) for(const slot of STORAGE_SLOTS) {
      const cell=storageBeltCell(source,d,slot,s);
      const b=cell&&s.tiles[address(cell)];
      if(b?.type!=='belt'||b.level||b.rise) continue;
      if(b.dir===d || (b.feed===d && b.dir%2!==d%2)) connect({source,target:b,entry:(d+2)%4 as Direction});
      if(b.dir===(d+2)%4) connect({source:b,target:source,entry:d});
    }
    if(source.type==='tank') for(const d of [0,1,2,3] as Direction[]){
      const b=adjacent(s,source,d);
      if(b?.type!=='belt'||b.level||b.rise)continue;
      if(b.dir===d||(b.feed===d&&b.dir%2!==d%2))connect({source,target:b,entry:(d+2)%4 as Direction});
      if(b.dir===(d+2)%4)connect({source:b,target:source,entry:d});
    }
    if(source.type!=='well' && source.type!=='miner' && source.type!=='pump') continue;
    const d=source.facing ?? 1;
    const target=adjacent(s,source,d);
    if(target?.type==='belt' && !target.level && !target.rise) {
      const out=lane(target,d);
      if(out.dir===d || (out.feed===d && out.dir%2!==d%2)) connect({source,target:out,entry:(d+2)%4 as Direction});
    }
  }
  for (const f of s.sorters ?? []) {
    const source=s.tiles[f.from], target=s.tiles[f.to];
    if(!source || !target || source.type==='well'||target.type==='well'||source.type==='pump'||target.type==='pump'||source.type==='miner'||target.type==='miner') continue;
    const entry=target.type==='belt' ? (target.dir+2)%4 as Direction : 0;
    connect({source,target,entry,sorter:f});
  }
  const network = { placed, removed, incoming, outgoing,ranges };
  networks.set(s, network);
  return network;
}

// From the grid edge to just inside the door. Short docks omit one cell.
export const DOOR_RUN=.85;
export const normalRun:BeltRun={start:0,length:1};
export function beltRun(s:GameState,b:BeltTile) {
  return connections(s).ranges.get(b)??normalRun;
}

// Deck and cargo use the same centreline. Blend sideways only on the
// approach to the door, leaving turns and side feeds on their original grid.
export function doorTrack(b:BeltTile,from:Direction,p:number,run:BeltRun) {
  const input=p<.5,door=input?run.input:run.output;
  const base=junction(b,from,p);
  if(!door || input && (door.side+2)%4!==from) return base;
  const distance=input?1-p:p;
  const begin=door.short ? .5 : 1;
  const span=door.short ? DOOR_RUN-.5 : DOOR_RUN;
  const u=Math.min(1,Math.max(0,(distance-begin)/span));
  const shift=door.shift*u*u*(3-2*u);
  const slope=door.shift*6*u*(1-u)/span*(input?-1:1);
  if(door.side%2) {base.y+=shift;base.dy+=slope;}
  else {base.x+=shift*(b.pitch??1);base.dx+=slope;}
  const length=Math.hypot(base.dx,base.dy);
  base.dx/=length;base.dy/=length;
  return base;
}

// A machine without a direct connector leaves the last half-cell clear for the sorter.
export function endsAtMachine(s:GameState,b:BeltTile,side:number) {
  if(b.level || b.rise || b.elevated) return false;
  const [dx,dy]=DIRS[side];
  const t=beltOwner(s,{x:wrap(b.x+dx*(b.pitch??1)),y:b.y+dy},b);
  if(!t || t.type==='belt') return false;
  const net=connections(s);
  const direct=side===b.dir?net.outgoing.get(b):net.incoming.get(b);
  return !direct?.some(l=>!l.sorter && (l.source===t || l.target===t));
}

// Only the first cell of a stroke can turn an existing lane. Incoming strokes
// still terminate at its edge and leave the through direction alone.
export function beltStart(s:GameState,p:{x:number;y:number;level?:number}) {
  const cell=s.tiles[p.x+','+p.y];
  if(cell?.type!=='belt'||cell.bridge) return;
  const level=p.level??0;
  const b=paths(cell).find(t=>(t.level??0)===level);
  if(!b || b.elevated || (b.rise??level)!==level) return;
  const link=connections(s).incoming.get(b)?.find(l=>!l.sorter);
  if(link) return {b,source:link.source,dir:(link.entry+2)%4 as Direction};
  const inputs=entries(s,b);
  const prev=adjacent(s,b,inputs[0]);
  if(inputs.length!==1 || inputs[0]!== (b.dir+2)%4 || prev?.type!=='belt' ||
    !paths(prev).some(t=>t.dir===b.dir && downstream(t,cell)===b)) return;
  return {b,source:null,dir:b.dir};
}

export function junction(b:BeltTile,from:Direction,p:number) {
  const [ax,ay]=DIRS[from], [bx,by]=DIRS[b.dir];
  const t=p-0.5;
  return {x:b.x+(b.pitch??1)*(t<0 ? -ax*t : bx*t),y:b.y+(t<0 ? -ay*t : by*t),dx:t<0?-ax:bx,dy:t<0?-ay:by};
}

// Grid-space path between shared edge midpoints. Quarter turns meet the straight sections tangentially.
export function track(b: BeltTile, from: Direction, p: number) {
  const [ax, ay] = DIRS[from], [bx, by] = DIRS[b.dir];
  if(p<0 || p>1) return junction(b,from,p);
  const straight = (from + 2) % 4 === b.dir;
  const angle = p * Math.PI / 2;
  const u = straight ? 1 - p : 1 - Math.sin(angle);
  const v = straight ? p : 1 - Math.cos(angle);
  const dx = straight ? bx : -ax * Math.cos(angle) + bx * Math.sin(angle);
  const dy = straight ? by : -ay * Math.cos(angle) + by * Math.sin(angle);
  return { x: b.x + (b.pitch??1)*(ax * u + bx * v) / 2, y: b.y + (ay * u + by * v) / 2, dx, dy };
}
