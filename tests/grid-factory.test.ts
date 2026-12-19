import {expect,it} from 'vitest';
import {newGame,newMachine,getMap,tick} from '../src/game/sim';
import {address,expandWorld,storageBeltCell,socketAt,beltLanding,span} from '../src/game/layout';
import {installSorter,connections,beltRun,doorTrack} from '../src/game/logistics';
import {buildLine,preview} from '../src/game/construction';
import {relocate} from '../src/game/relocate';
import {dockRoute} from '../src/game/beltRouting';
import {gridNeighbor} from '../src/game/rings';
import {MAP_W} from '../src/game/data';
import {deposits} from '../src/game/deposits';
import type {Draft} from '../src/game/stroke';
import type {StorageTile,BeltTile} from '../src/game/types';

function factory() {
  const s=newGame();
  expandWorld(s,undefined,true);
  s.tiles={};s.kits={belt:40,sorter:20,storage:4,assembler:3,smelter:5,miner:2};
  s.done.push('assembly');getMap(s).res.fill(null);
  return s;
}
function box(x:number,y:number):StorageTile {
  return {x,y,type:'storage',wide:true,size:2,slots:{},capacity:24,pulse:0};
}

it.each([2,3,4,5,6])('keeps three lanes connected across boxes %i columns apart',distance=>{
  const s=factory(),a=box(20,60),b=box(20+distance,60);
  s.tiles[address(a)]=a;s.tiles[address(b)]=b;
  for(const slot of [0,1,2]) {
    const origin=storageBeltCell(a,1,slot,s)!,end=storageBeltCell(b,3,slot,s)!;
    const path:Draft[]=[{...origin,dir:1,feed:1}];
    expect(dockRoute(s,path,end,1,0)).toBe(true);
    expect(path.every(c=>c.dir===1)).toBe(true);
    expect(buildLine(s,{type:'belt',origin,dir:1,path,count:path.length}).reason).toBe('');
    const first=s.tiles[address(origin)] as BeltTile,last=s.tiles[address(end)] as BeltTile;
    const input=beltRun(s,first),output=beltRun(s,last);
    expect(input.input).toBeDefined();expect(output.output).toBeDefined();
    const entry=doorTrack(first,3,input.start,input),exit=doorTrack(last,3,output.start+output.length,output);
    expect(entry.y).toBeCloseTo(60+(slot-1)*.5);
    expect(exit.y).toBeCloseTo(entry.y);
    expect(entry.x).toBeLessThan(20.75);
    expect(exit.x).toBeGreaterThan(b.x-.75);
  }
  expect(connections(s).outgoing.get(a)).toHaveLength(3);
  a.slots.coal=6;
  for(let i=0;i<60;i++) tick(s,.1);
  expect(b.slots.coal).toBe(6);
});

it.each(['smelter','assembler'] as const)('feeds three %s ports from adjacent lanes',type=>{
  const s=factory(),a=box(20,60),size=span(type);
  const t={...newMachine(type,22+size/2,60,type==='smelter'?'smelt_iron':'gear'),wide:true,size};
  s.tiles['17,61']={type:'wind',x:17,y:61};
  s.tiles[address(a)]=a;s.tiles[address(t)]=t;
  for(const slot of [-1,0,1]) {
    const origin=storageBeltCell(a,1,slot+1,s)!;
    const end=beltLanding(s,t,socketAt(t,3,slot))!;
    expect(origin).toEqual(end);
    expect(buildLine(s,{type:'belt',dir:1,origin,count:1}).reason).toBe('');
    expect(installSorter(s,address(origin),address(t),0,0,undefined,{side:3,slot}).ok).toBe(true);
  }
  const id=type==='smelter'?'iron_ore':'iron_ingot';
  a.slots[id]=3;
  for(let i=0;i<25;i++) tick(s,.1);
  expect(t.inbuf[id]).toBe(3);
});

it('finds a short unbroken approach around ore and prefers the straight row',()=>{
  const s=factory(),m=getMap(s);
  const path:Draft[]=[{x:20,y:60,dir:1,feed:1},{x:20,y:61,dir:2}];
  const target={x:24,y:60};
  expect(dockRoute(s,path,target,1,0)).toBe(true);
  expect(path.map(p=>p.y)).toEqual([60,60,60,60,60]);
  m.res[60*MAP_W+22]='coal';
  expect(dockRoute(s,path,target,1,0)).toBe(true);
  expect(path).toHaveLength(7);
  expect(path.map(address)).not.toContain('22,60');
  for(let i=1;i<path.length;i++) {
    const p=path[i-1];
    expect(gridNeighbor(p.x,p.y,p.dir,m.rings)).toMatchObject({x:path[i].x,y:path[i].y});
  }
  expect(buildLine(s,{type:'belt',path,count:path.length,origin:path[0],dir:1}).reason).toBe('');
});

it('rejects occupied mineral sites across foundations, decks and relocation',()=>{
  const s=factory(),m=getMap(s);
  m.res[60*MAP_W+22]='iron_ore';
  for(const type of ['assembler','belt','miner'] as const){
    const origin={x:type==='assembler'?20:22,y:60};
    expect(preview(s,{type,origin,dir:1,count:1}).reason).toContain('矿点');
  }
  const a=s.tiles['18,60']=box(18,60);
  expect(relocate(s,[a],3,0,true)).toContain('矿点');
  expect(s.tiles['18,60']).toBe(a);
  expect(buildLine(s,{type:'belt',dir:1,count:1,origin:{x:22,y:60},path:[{x:22,y:60,dir:1,level:2}]}).reason).toContain('矿点');
});

it('does not shift or replenish a spent 1.32 deposit on repeated load',()=>{
  const s=newGame(),old=deposits(s.seed,1,false,true)[0];
  s.gridWidth=320;s.geology!.spent[old.y*320+old.x]=500;
  expandWorld(s);expandWorld(s);
  expect(getMap(s).amounts![old.y*MAP_W+old.x]).toBe(old.amount-500);
});

it('keeps a stacked route across the old longitude seam when expanding',()=>{
  const s=newGame();s.gridWidth=320;
  const lane:BeltTile={type:'belt',x:319,y:70,dir:1,items:[]};
  lane.decks=[{...lane,level:2,items:[]}];
  s.tiles={'319,70':lane,'0,70':{...lane,x:0,decks:[]}};
  const view={bx:319,by:70};
  expandWorld(s,view);
  expect(view.bx).toBe(MAP_W-1);
  expect(lane.decks[0].x).toBe(MAP_W-1);
  expect(gridNeighbor(lane.x,lane.y,1)).toEqual({x:0,y:70});
});
