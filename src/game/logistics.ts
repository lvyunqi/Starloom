import {isTower,room,supplies,specs,bayFor,type Supply} from './freight';
import {gridNeighbor} from './rings';
import { address,beltOwner,wrap,socket,STORAGE_SLOTS,storageBeltCell,offset,storageLevel,socketAt,STOREY_HEIGHT,BELT_HEIGHT } from './layout';
import { equipment,canReturn,bins,receiving,used,BOX,fits } from './inventory';
import { harvest } from './mining';
import {recipeRate} from './rates';
import {isLiquid,LIQUID_TANK_CAPACITY} from './liquids';
import { DIRS, EJECTOR_CAP, MACHINE_IN_CAP, RECIPES, ITEMS } from './data';
import type { BeltTile, Direction, GameState, ItemId, Sorter, Tile, PortRef } from './types';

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

// A ground-level storage dock keeps the original overflow behavior. Elevated
// docks on stacked storage address one explicit bin.
export function acceptsAt(t:Tile,item:ItemId,storey=0) {
  if(t.type!=='storage'||storey<=0) return accepts(t,item);
  const bin=bins(t)[storey];
  return !!bin&&fits(bin,item,1,BOX);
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
  if (t.type === 'storage') return { inputs: 8*(1+(t.stacked??0)), outputs: 8*(1+(t.stacked??0)) };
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

function directDock(b:Pick<BeltTile,"level"|"rise"|"dir"|"feed"|"elevated">,side:number,level:number) {
  if(b.elevated) return;
  if((b.level??0)===level && (b.dir===side || (b.feed===side && b.dir%2!==side%2))) return 'out';
  if((b.rise??b.level??0)===level && b.dir===(side+2)%4) return 'in';
}

// Index the landing cells once per preview/network rebuild. Crossing the
// landing at right angles or on a different deck is still allowed.
export function reservedDocks(s:GameState) {
  const byCell=new Map<string,{side:number;level:number;box:Tile}[]>();
  for(const f of s.sorters??[]) for(const out of [true,false]) {
    const box=s.tiles[out?f.from:f.to],other=s.tiles[out?f.to:f.from];
    if(box?.type!=='storage'||!other) continue;
    const {side,slot}=(out?f.fromPort:f.toPort)??socket(box,other);
    const cell=storageBeltCell(box,side,slot,s);
    if(!cell) continue;
    const key=address(cell),list=byCell.get(key)??[];
    list.push({box,side,level:storageLevel((out?f.fromStorey:f.toStorey)??0)});
    byCell.set(key,list);
  }
  return (b:Pick<BeltTile,'x'|'y'|'dir'|'feed'|'level'|'rise'|'elevated'>,box?:Tile)=>
    byCell.get(address(b))?.some(r=>(!box||r.box===box)&&directDock(b,r.side,r.level));
}

export const sorterCost = equipment.sorter.cost;
export function sorterTile(s:GameState,key:string,storey=0) {
  const tile=s.tiles[key];
  if(tile?.type==='belt') return paths(tile).find(b=>(b.level??0)===storey && !b.elevated);
  return tile;
}
export function sorterHeight(tile:{type?:string},storey=0) {
  return storey*(tile.type==='belt'?BELT_HEIGHT:STOREY_HEIGHT);
}
export function sorterError(s:GameState,from:string,to:string,fromStorey=0,toStorey=0,fromPort?:PortRef,toPort?:PortRef) {
  const a=sorterTile(s,from,fromStorey),b=sorterTile(s,to,toStorey);
  if (!a || !b || from===to) return '选择两个不同的端点';
  for(const [tile,storey] of [[a,fromStorey],[b,toStorey]] as const) {
    if(tile.type==='belt') {
      if((tile.rise??storey)!==storey) return '请选择平直带段';
    } else if(!Number.isInteger(storey)||storey<0||storey>(tile.type==='storage'?tile.stacked??0:0)) return '通道高度无效';
  }
  const pa=fromPort?socketAt(a,fromPort.side,fromPort.slot):socket(a,b);
  const pb=toPort?socketAt(b,toPort.side,toPort.slot):socket(b,a);
  const dx=offset(pa.x,pb.x)/Math.min(a.pitch??1,b.pitch??1),dy=pa.y-pb.y;
  const dz=Math.abs(sorterHeight(a,fromStorey)-sorterHeight(b,toStorey));
  if(dx*dx+dy*dy>4 || dz>STOREY_HEIGHT+1e-6) return '分拣距离最多两格、跨一层';
  for(const [t,key,p,storey] of [[a,from,pa,fromStorey],[b,to,pb,toStorey]] as const) {
    if(!t.wide) continue;
    if(t.type==='storage') {
      const cell=storageBeltCell(t,p.side,p.slot,s);
      const root=cell && s.tiles[address(cell)];
      if(root?.type==='belt' && paths(root).some(b=>directDock(b,p.side,storageLevel(storey))))
        return '接口已有传送带';
    }
    if(s.sorters?.some(f=>{
      if(f.from!==key && f.to!==key) return false;
      const out=f.from===key,other=s.tiles[out?f.to:f.from];
      const level=(out?f.fromStorey:f.toStorey)??0;
      const used=(out?f.fromPort:f.toPort)??(other&&socket(t,other));
      return level===storey && used?.side===p.side && used.slot===p.slot;
    })) return '接口已占用';
  }
  if (a.type==='well'||b.type==='well'||a.type==='miner' || b.type==='miner'||a.type==='pump'||b.type==='pump') return '采集设备只从固定出口直连传送带';
  if (a.type==='belt' && b.type==='belt') return '至少一端需要建筑';
  if (!a.wide && !b.wide && s.sorters?.some(f=>f.from===from && f.to===to || f.from===to && f.to===from)) return '已有分拣器';
  if (a.type!=='belt' && (s.sorters?.filter(f=>f.from===from).length ?? 0)>=portBudget(a).outputs) return '起点无可用出口';
  if (b.type!=='belt' && (s.sorters?.filter(f=>f.to===to).length ?? 0)>=portBudget(b).inputs) return '终点无可用入口';
  if (a.type!=='belt' && b.type!=='belt' && a.type!=='storage' && !outputs(s,a).some(id=>acceptsAt(b,id,toStorey))) return '两端配方不匹配';
  if(s.kits) return s.kits.sorter?'':'分拣器库存不足';
  if (!s.inv.gear || !s.inv.iron_ingot) return '需要齿轮和铁锭各 1';
  return '';
}
export function installSorter(s:GameState,from:string,to:string,fromStorey=0,toStorey=0,fromPort?:PortRef,toPort?:PortRef) {
  const reason=sorterError(s,from,to,fromStorey,toStorey,fromPort,toPort);
  if(reason) return {ok:false,reason};
  if(s.kits) s.kits.sorter!--; else { s.inv.gear!--; s.inv.iron_ingot!--; }
  const source=s.tiles[from],target=s.tiles[to];
  const link:Sorter={from,to,fromPort,toPort,...(fromStorey>0?{fromStorey}:{}),...(toStorey>0?{toStorey}:{})};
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

export interface Link { sorter?:Sorter; source: Tile; target: Tile; entry: Direction; sourceStorey?:number; targetStorey?:number }
interface Door {side:number; shift:number; short:boolean; height:number}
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
  const reserved=reservedDocks(s);
  function connect(link:Link) {
    const {source,target}=link;
    // Position 0..1 on a belt includes any extra run inside the crate door.
    const belt=source.type==='storage' ? target : target.type==='storage' ? source : null;
    if(!link.sorter && belt?.type==='belt') {
      const box=source.type==='storage'?source:target;
      const range:BeltRun=ranges.get(belt)??{start:0,length:1};
      const dx=offset(box.x,belt.x)/(box.pitch??1),dy=belt.y-box.y;
      const side=source.type==='storage'?(link.entry+2)%4:link.entry;
      const slot=(side%2?dy:dx)<0?0:1;
      const short=Math.max(Math.abs(dx),Math.abs(dy))===1;
      const floor=source.type==='storage'?link.sourceStorey:link.targetStorey;
      const door={side,shift:(slot-.5)*.8-(side%2?dy:dx),short,height:(floor??0)*STOREY_HEIGHT};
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
    if(source.type==='storage') for(let storey=0;storey<=(source.stacked??0);storey++)
      for(const d of [0,1,2,3] as Direction[]) for(const slot of STORAGE_SLOTS) {
      const cell=storageBeltCell(source,d,slot,s);
      const root=cell&&s.tiles[address(cell)];
      if(root?.type!=='belt') continue;
      const level=storageLevel(storey);
      for(const belt of paths(root)) {
        const direction=directDock(belt,d,level);
        if(!direction||reserved(belt,source)) continue;
        if(direction==='out') connect({source,target:belt,entry:(d+2)%4 as Direction,sourceStorey:storey});
        if(direction==='in')
          connect({source:belt,target:source,entry:d,targetStorey:storey});
      }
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
    const source=sorterTile(s,f.from,f.fromStorey),target=sorterTile(s,f.to,f.toStorey);
    if(!source || !target || source.type==='well'||target.type==='well'||source.type==='pump'||target.type==='pump'||source.type==='miner'||target.type==='miner') continue;
    const entry=target.type==='belt' ? (target.dir+2)%4 as Direction : 0;
    connect({source,target,entry,sorter:f,sourceStorey:f.fromStorey??0,targetStorey:f.toStorey??0});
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
