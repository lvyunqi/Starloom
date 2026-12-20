import {BeltSteering,outletSwipe} from '../src/input/beltSteering';
import {dockRoute} from '../src/game/beltRouting';
import {fineDock,fineStep,snapLane} from '../src/game/beltGrid';
import {it,expect} from 'vitest';
import {newGame,getMap,advance,serialize,loadFromJSON,removeSelection} from '../src/game/sim';
import {preview,buildLine} from '../src/game/construction';
import {extendStroke,type Draft} from '../src/game/stroke';
import {shiftBelt,nudgeAxis} from '../src/game/fineStroke';
import {connections,beltSegment,storageOutput,beltRun,adjacent,beltMouth} from '../src/game/logistics';
import {lanePoint} from '../src/game/tracks';
import {buildDeck} from '../src/render3d/beltKit';
import {address,portName,portPad} from '../src/game/layout';
import {STEP} from '../src/game/rates';
import {MAP_W} from '../src/game/data';
import {relocate} from '../src/game/relocate';
import {validateEnvelope,makeEnvelope,parseEnvelope} from '../src/save/envelope';
import type {BeltTile,StorageTile,GameState,Direction} from '../src/game/types';

function factory(){
  const s=newGame();
  s.tiles={};s.inv={};s.kits={belt:30,storage:2};s.gridWidth=MAP_W;
  getMap(s).res.fill(null);
  return s;
}
function box(s:GameState,x=25,y=72){
  const t:StorageTile={x,y,type:'storage',wide:true,size:2,capacity:24,stacked:0,pulse:0,slots:{}};
  s.tiles[address(t)]=t;
  return t;
}
function row(x:number,y:number,count:number,dir:Direction=1):Draft[]{
  return Array.from({length:count},(_,i)=>({x:x+(dir===1?i/4:0),y:y+(dir===2?i/4:0),dir,fine:true}));
}
const plan=(path:Draft[])=>({path,count:path.length,origin:path[0],dir:path[0].dir,type:'belt' as const});
const belts=(s:GameState)=>Object.values(s.tiles).filter((t):t is BeltTile=>t.type==='belt');

it('keeps parallel rows separate across all three outlet pads and recovers every piece',()=>{
  const s=factory(),crate=box(s);
  s.kits!.belt=40;crate.slots.magnet=428;
  for(const y of [73,73.25,73.5,73.75])expect(buildLine(s,plan(row(24,y,9))).reason).toBe('');
  expect(connections(s).outgoing.get(crate)).toBeUndefined();
  expect(beltSegment(s,belts(s)[0])).toHaveLength(9);
  advance(s,2,STEP);
  expect(crate.slots.magnet).toBe(428);
  expect(s.kits!.belt).toBe(4);
  expect(removeSelection(s,belts(s)).ok).toBe(true);
  expect(s.kits!.belt).toBe(40);expect(s.beltQuarters).toBeUndefined();
});

it('runs real magnets from a side socket to the corresponding opposite socket without loss',()=>{
  const s=factory(),a=box(s),b=box(s,25,77);
  a.slots.magnet=37;
  const path=row(24.5,73,13,2);
  expect(buildLine(s,plan(path)).reason).toBe('');
  const first=belts(s)[0],output=connections(s).outgoing.get(a)!;
  expect(output[0].target).toBe(first);
  expect(beltMouth(s,first,0)).toBe(true);
  expect(beltMouth(s,belts(s).at(-1)!,2)).toBe(true);
  expect(portName(a,first)).toBe('南1口');
  expect(beltRun(s,first).input?.shift).toBe(0);
  advance(s,1,STEP);
  expect(belts(s).flatMap(t=>t.items).map(i=>i.id)).toEqual(Array(37-a.slots.magnet).fill('magnet'));
  expect(a.slots.magnet).toBeLessThan(37);
  advance(s,15,STEP);
  expect(b.slots).toEqual({magnet:37});
  expect(s.kits!.belt).toBe(17);expect(s.beltQuarters).toBeUndefined();
  const save=makeEnvelope(s);
  expect(validateEnvelope(save)).toMatchObject({ok:true});
  const loaded=loadFromJSON(serialize(s));
  expect(loaded).toMatchObject({ok:true,state:{kits:{belt:17}}});
  if(loaded.ok)expect(belts(loaded.state!)).toHaveLength(13);
});

it('converts legacy fine credits once, spilling only the overflow at the player',()=>{
  const s=factory();s.beltQuarters=3;
  const loaded=loadFromJSON(serialize(s));
  expect(loaded.state?.kits?.belt).toBe(33);
  expect(loaded.state?.beltQuarters).toBeUndefined();
  const saved=makeEnvelope(s);
  const restored=parseEnvelope(JSON.stringify(saved)).env!;
  expect(restored.game.kits?.belt).toBe(33);
  expect(parseEnvelope(JSON.stringify(restored)).env?.game.kits?.belt).toBe(33);
  s.inv={iron_ingot:3800};s.kits!.belt=99;
  const full=makeEnvelope(s);
  full.view={yaw:0,pitch:1,dist:75,bx:31,by:72};
  const game=parseEnvelope(JSON.stringify(full)).env!.game;
  expect(game.kits?.belt).toBe(100);
  expect(game.drops).toMatchObject([{id:'belt',count:2,x:31,y:72}]);
  s.beltQuarters=4;expect(loadFromJSON(serialize(s)).ok).toBe(false);
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(false);
});

it('distinguishes a backed-up ingot from the current stock when a box changes contents',()=>{
  const s=factory(),a=box(s);
  a.slots.iron_ingot=40;
  expect(buildLine(s,plan(row(25,73,5,2))).reason).toBe('');
  advance(s,4,STEP);
  const links=connections(s).outgoing.get(a)!;
  const cargo=()=>belts(s).flatMap(b=>b.items.map(i=>i.id));
  const old=cargo().length;
  expect(old).toBeGreaterThan(1);
  a.slots={magnet:428};
  advance(s,1,STEP);
  expect(storageOutput([a.slots],links,links[0])?.id).toBe('magnet');
  expect(cargo()).toEqual(Array(old).fill('iron_ingot'));
  expect(a.slots.magnet).toBe(428);
  const dest=box(s,25,75);s.stats.placed++;
  advance(s,5,STEP);
  expect(dest.slots.iron_ingot).toBe(old);
  expect(dest.slots.magnet).toBeGreaterThan(0);
  expect(dest.slots.magnet!+a.slots.magnet!+cargo().length).toBe(428);
});

it('locks turns, retraces, wraps the seam and conserves whole pieces on a move',()=>{
  const s=factory();s.kits!.belt=4;
  const path=row(MAP_W-.25,72,1);
  expect(extendStroke(path,{x:.25,y:72},true,1,s)).toBe('');
  expect(extendStroke(path,{x:.25,y:72.5},true,1,s)).toBe('');
  expect(path.map(c=>c.dir)).toEqual([1,1,2,2,2]);
  expect(buildLine(s,plan(path)).reason).toBe('传送带 ×5 · 还缺 1 件');
  expect(s.kits!.belt).toBe(4);
  expect(belts(s)).toHaveLength(0);
  extendStroke(path,{x:.25,y:72},true,1,s);
  expect(path).toHaveLength(3);
  expect(buildLine(s,plan(path)).reason).toBe('');
  expect(s.kits!.belt).toBe(1);
  expect(relocate(s,belts(s),0,.25,true)).toBe('');
  expect(buildLine(s,plan(row(.5,72.25,1))).reason).toBe('');
  expect(s.kits!.belt).toBe(0);
  expect(removeSelection(s,belts(s)).ok).toBe(true);
  expect(s.kits!.belt).toBe(4);
});

it('turns at the exact outlet on both decks without tapping the next door',()=>{
  for(const side of [0,1,2,3] as const)for(const delta of [1,3])for(const level of [0,2]){
    const s=factory(),crate=box(s);
    crate.stacked=1;crate.upper=[{}];
    const corner=fineDock(crate,side,1);
    const path:Draft[]=[{...corner,feed:side,dir:side,fine:true,level}];
    const tangent=(side+delta)%4;
    const next=fineStep(corner,tangent,s.geology?.rings,.5)!;
    expect(extendStroke(path,next,true,side,s,level)).toBe('');
    expect(extendStroke(path,fineStep(next,side,s.geology?.rings)!,true,side,s,level)).toBe('');
    expect(path[0]).toMatchObject({dir:tangent,feed:side});
    expect(buildLine(s,plan(path)).reason).toBe('');
    const outputs=connections(s).outgoing.get(crate)!;
    expect(outputs).toHaveLength(1);
    expect(outputs[0].sourceStorey).toBe(level/2);
    expect(outputs[0].target).toBe(belts(s)[0]);
  }
});

it('retraces over a bend after the length limit and allows a new turn at the door',()=>{
  for(const fine of [true,false]){
    const s=factory(),unit=fine?.25:1;
    const start={x:25,y:72},path:Draft[]=[{...start,fine,feed:2,dir:2}];
    const turn={x:start.x+120*unit,y:72};
    expect(extendStroke(path,turn,true,2,s)).toBe('');
    expect(extendStroke(path,{...turn,y:82},true,2,s)).toContain('128');
    expect(path).toHaveLength(128);
    expect(extendStroke(path,{x:25+unit,y:72},true,2,s)).toBe('');
    expect(path).toHaveLength(2);
    expect(extendStroke(path,start,true,2,s)).toBe('');
    expect(path).toEqual([{...start,fine,feed:2,dir:2}]);
    expect(extendStroke(path,{x:25-unit,y:72},true,2,s)).toBe('');
    expect(path[0]).toMatchObject({feed:2,dir:3});
  }
});

it('ignores perpendicular pads at the seam of two cases for slow and fast swipes',()=>{
  const s=factory(),crate=box(s),next=box(s,27);
  const door=(t:StorageTile,side:number,slot:number)=>({t,port:{side,slot},storey:0});
  const start=door(crate,2,1),switching=door(crate,2,2),side=door(next,3,2);
  const head:Draft={x:26,y:74,dir:2,feed:2};
  const ground={x:26.2,y:72.45};
  const seam=outletSwipe(switching,head,ground,true,side,{x:26,y:72.83},start);
  expect(seam).toMatchObject({turn:start,point:{x:26,y:73},skipPad:true});
  const target=door(next,2,1);
  const fast=outletSwipe(start,head,ground,true,target,portPad(next,2,1),start);
  expect(fast).toMatchObject({turn:start,point:{x:27,y:73},skipPad:false});
});

it.each([true,false])('does not leave a spur after a blocked approach, fine=%s',fine=>{
  const s=factory();
  const path:Draft[]=[{x:25,y:72,dir:1,feed:2,fine},{x:fine?25.25:26,y:72,dir:1,fine}];
  const before=structuredClone(path);
  box(s,29);
  expect(dockRoute(s,path,{x:37,y:72},0,0)).toBe(false);
  expect(path).toEqual(before);
  expect(dockRoute(s,path,{x:25,y:72},3,0)).toBe(true);
  expect(path).toEqual([{...before[0],dir:3}]);
});

it('keeps buildings and mines clear on placement, relocation and later construction',()=>{
  const s=factory();box(s);
  expect(preview(s,plan(row(25.75,72,1))).reason).toBe('占地冲突 · 第 1 小格');
  expect(preview(s,plan(row(25,72.75,1))).reason).toBe('占地冲突 · 第 1 小格');
  const map=getMap(s);
  map.res[74*MAP_W+25]='iron_ore';map.amounts![74*MAP_W+25]=10;
  expect(preview(s,plan(row(25.25,74,1))).reason).toContain('矿点');
  expect(buildLine(s,plan(row(28,72.5,5))).reason).toBe('');
  expect(preview(s,{type:'storage',origin:{x:28,y:72},dir:1,count:1}).reason).toContain('占地');
  expect(relocate(s,belts(s),-3,0)).toContain('占地');
});

it('slides a regular line in camera space, preserving bends and detaching former outlets',()=>{
  const s=factory();
  const path:Draft[]=[{x:25,y:74,dir:1,feed:2},{x:26,y:74,dir:2},{x:26,y:75,dir:2}];
  const axis=nudgeAxis({x:0,y:0},{x:2,y:-30},{x:20,y:1},'y');
  expect(axis).toEqual({x:-1,y:0});
  const shifted=shiftBelt(path,axis,1,s)!;
  expect(shifted).toHaveLength(9);
  expect(shifted[0]).toMatchObject({x:24.75,y:74,fine:true});
  expect(shifted[0].feed).toBeUndefined();
  expect(shifted[4].dir).toBe(2);
  expect(shifted.at(-1)).toMatchObject({x:25.75,y:75});
  expect(preview(s,plan(shifted)).reason).toBe('');
  expect(shiftBelt(path,axis,0,s)).toEqual(path);
});

it.each([true,false])('keeps glancing motion straight until a deliberate turn, fine=%s',fine=>{
  for(const vertical of [false,true]){
    const s=factory(),unit=fine?.25:1,dir=vertical?2:1,side=vertical?1:2;
    const point=(along:number,across:number)=>({x:24+(vertical?across:along)*unit,y:75+(vertical?along:across)*unit});
    const neighbour:Draft[]=Array.from({length:8},(_,i)=>({...point(i,1),dir,fine}));
    expect(buildLine(s,plan(neighbour)).reason).toBe('');
    const path:Draft[]=[{...point(0,0),dir,fine}];
    const guide=new BeltSteering();guide.begin(path[0]);
    const move=(along:number,across:number)=>{
      const raw=point(along,across);
      return extendStroke(path,guide.guide(s,path,raw,snapLane(raw,s.geology?.rings,fine),0),true,dir,s);
    };
    for(const [i,drift] of [0,.65,.93,.55,.2].entries())expect(move(i+1,drift)).toBe('');
    expect(path).toHaveLength(6);
    expect(path.every(c=>c.dir===dir)).toBe(true);
    expect(move(5,1)).toBe('已接入');
    expect(path.at(-1)?.dir).toBe(side);
    expect(buildLine(s,plan(path)).reason).toBe('');
    expect(adjacent(s,s.tiles[address(path[5])],side)).toBe(s.tiles[address(neighbour[5])]);
    expect(neighbour.map(n=>(s.tiles[address(n)] as BeltTile).dir)).toEqual(Array(8).fill(dir));
  }
});

it('hands cargo across both regular and fine transitions',()=>{
  const s=factory();
  const a:BeltTile={type:'belt',dir:1,x:24,y:74,items:[{id:'magnet',p:.5}]};
  const b:BeltTile={...a,x:26,items:[]};
  s.tiles[address(a)]=a;s.tiles[address(b)]=b;
  expect(buildLine(s,plan(row(24.5,74,5))).reason).toBe('');
  expect(adjacent(s,a,1)).toBe(s.tiles['24.5,74']);
  expect(beltRun(s,a)).toMatchObject({start:0,length:.875});
  expect(beltRun(s,b)).toMatchObject({start:.125,length:.875});
  advance(s,3,STEP);
  expect(b.items).toMatchObject([{id:'magnet'}]);
});

it('shares both seams of a regular bend with fine lanes without reversing cargo',()=>{
  const s=factory();
  const bend:BeltTile={type:'belt',dir:2,x:25,y:74,items:[]};
  s.tiles[address(bend)]=bend;
  expect(buildLine(s,plan(row(24,74,3))).reason).toBe('');
  expect(buildLine(s,plan(row(25,74.5,3,2))).reason).toBe('');
  const run=beltRun(s,bend);
  expect(run).toMatchObject({start:.125,length:.75});
  const start=lanePoint(bend,3,run.start,run),end=lanePoint(bend,3,run.start+run.length,run);
  expect(start.x).toBe(24.625);expect(start.y).toBe(74);
  expect(end.x).toBe(25);expect(end.y).toBe(74.375);
  expect(start.dx).toBe(1);expect(end.dy).toBe(1);
  const source=s.tiles['24.5,74'] as BeltTile;
  source.items.push({id:'magnet',p:1});
  advance(s,STEP,STEP);
  expect(bend.items[0].p).toBeGreaterThanOrEqual(0);
  advance(s,3,STEP);
  expect((s.tiles['25,75'] as BeltTile).items[0].id).toBe('magnet');
});

it('protects a through lane against accidental half-step splices in either build order',()=>{
  const s=factory();
  const regular:Draft[]=[{x:24,y:74,dir:1},{x:25,y:74,dir:1}];
  expect(buildLine(s,plan(regular)).reason).toBe('');
  expect(preview(s,plan(row(24.5,74,1,2))).reason).toContain('占地');
  expect(adjacent(s,belts(s)[0],1)).toBe(belts(s)[1]);
  const reverse=factory();
  expect(buildLine(reverse,plan(row(24.25,74,1,2))).reason).toBe('');
  expect(preview(reverse,plan(regular)).reason).toContain('占地');
  const join=factory();
  expect(buildLine(join,plan(row(24.5,74,2,2))).reason).toBe('');
  const path=regular.slice(0,1);
  expect(extendStroke(path,regular[1],true,1,join)).toBe('已接入');
  expect(path).toHaveLength(1);
});

it.each([true,false])('rounds only loose rail ends and respects deck height, fine=%s',fine=>{
  const s=factory(),step=fine?.25:1;
  const path=Array.from({length:3},(_,i)=>({x:24+step*i,y:74,dir:1 as const,fine}));
  expect(buildLine(s,plan(path)).reason).toBe('');
  expect(buildLine(s,plan([{x:24+step*3,y:74,dir:1,fine,level:1}])).reason).toBe('');
  const [first,middle,last,high]=belts(s);
  expect(beltMouth(s,last,1)).toBe(false);
  expect(beltMouth(s,high,3)).toBe(false);
  const triangles=(b:BeltTile)=>{
    const deck=buildDeck(s,[b],false);
    expect(deck.getAttribute('position').array.every(Number.isFinite)).toBe(true);
    const count=deck.index!.count/3;
    deck.dispose();
    return count;
  };
  const delta=triangles(first)-triangles(middle);
  expect(delta).toBeGreaterThan(0);
  expect(triangles(last)).toBe(triangles(first));
  expect(triangles(high)-triangles(middle)).toBe(2*delta);
});
