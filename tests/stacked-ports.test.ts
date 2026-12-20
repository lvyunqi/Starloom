import {expect,it} from 'vitest';
import {newGame,tick,type BeltTile,type GameState,type StorageTile} from '../src/game';
import {beltRun,connections,installSorter,sorterTile} from '../src/game/logistics';
import {removeSelection,removeStorageLayer} from '../src/game/sim';
import {relocate} from '../src/game/relocate';
import {buildLine} from '../src/game/construction';
import {storageLevel,STOREY_HEIGHT} from '../src/game/layout';
import {makeEnvelope,validateEnvelope} from '../src/save/envelope';
import {buildDeck,elevation} from '../src/render3d/beltKit';
import {SPHERE_RADIUS} from '../src/geo/sphere';

function setup(floors=2) {
  const s=newGame();
  s.tiles={};s.sorters=[];s.kits={belt:12,sorter:4};
  const box:StorageTile={type:'storage',x:20,y:60,wide:true,size:2,capacity:24*floors,
    stacked:floors-1,slots:{},upper:Array.from({length:floors-1},()=>({})),pulse:0};
  s.tiles['20,60']=box;
  return {s,box};
}
function pair(s:GameState,dir:0|1|3) {
  const ground:BeltTile={type:'belt',x:22,y:60,dir,items:[]};
  const deck:BeltTile={...ground,level:2,items:[]};
  ground.decks=[deck];s.tiles['22,60']=ground;
  return {ground,deck};
}

it('refunds only the chosen floor, its sorter and in-flight cargo atomically',()=>{
  const {s,box}=setup();pair(s,0);
  const port={side:1,slot:1};
  expect(installSorter(s,'20,60','22,60',0,0,port).ok).toBe(true);
  expect(installSorter(s,'20,60','22,60',1,2,port).ok).toBe(true);
  box.slots.coal=15;box.upper![0].iron_ore=100;
  s.sorters![1].cargo={id:'iron_ore',progress:.4};
  s.inv={coal:3700}; // No room for the sorter cargo after the kit refund.
  const before=JSON.stringify(s);
  expect(removeStorageLayer(s,box,1).ok).toBe(false);
  expect(JSON.stringify(s)).toBe(before);
  s.inv={};
  expect(removeStorageLayer(s,box,0).ok).toBe(false);
  expect(removeStorageLayer(s,box,1).ok).toBe(true);
  expect(s.inv).toEqual({iron_ore:1});
  expect(s.drops).toMatchObject([{id:'iron_ore',count:100,alt:13.3}]);
  expect(s.kits).toMatchObject({storage:1,sorter:3});
  expect(box).toMatchObject({slots:{coal:15},capacity:24,stacked:0,upper:[]});
  expect(s.sorters).toHaveLength(1);
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
});

it('keeps elevated belts and cargo intact when their upper door is removed',()=>{
  const {s,box}=setup(),{ground,deck}=pair(s,3);
  deck.items.push({id:'coal',p:.5});
  expect(removeStorageLayer(s,box,0).ok).toBe(false);
  expect(removeStorageLayer(s,box,1).ok).toBe(true);
  expect(connections(s).incoming.get(box)?.map(l=>l.source)).toEqual([ground]);
  expect(beltRun(s,deck).output).toBeUndefined();
  expect(deck.items).toEqual([{id:'coal',p:.5}]);
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
});

it('settles free layers after removing an interior bin and the bottom bin',()=>{
  const {s,box}=setup(3);
  box.slots.coal=4;box.upper=[{iron_ore:2},{coal:6}];
  expect(removeStorageLayer(s,box,1).ok).toBe(true);
  expect(box.upper).toEqual([{coal:6}]);
  expect(removeStorageLayer(s,box,0).ok).toBe(true);
  expect(box.slots).toEqual({coal:6});
  expect(s.kits?.storage).toBe(2);
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
});

it('routes each belt into its own bin and holds cargo at a full upper door',()=>{
  const {s,box}=setup(),{ground,deck}=pair(s,3);
  ground.items.push({id:'coal',p:1});
  deck.items.push({id:'iron_ore',p:1});
  box.upper![0].coal=2400;
  tick(s,.1);
  expect(box.slots).toEqual({coal:1});
  expect(deck.items).toHaveLength(1);
  box.upper![0].coal=0;
  tick(s,.1);
  expect(box.upper![0].iron_ore).toBe(1);
  expect(deck.items).toHaveLength(0);
  expect(box.slots).toEqual({coal:1});
});

it('does not let the empty bottom level steal from an active upper outlet',()=>{
  const {s,box}=setup(),{ground,deck}=pair(s,1);
  box.upper![0].coal=2;
  tick(s,.1);
  expect(deck.items[0].id).toBe('coal');
  expect(ground.items).toHaveLength(0);
  expect(installSorter(s,'20,60','22,60',1,2).reason).toContain('已有传送带');
});

it('retains parallel sorter lanes and cargo across saves, moving and recycling',()=>{
  const {s,box}=setup();pair(s,0);
  s.tiles['20,57']={type:'wind',x:20,y:57};
  const port={side:1,slot:1};
  expect(installSorter(s,'20,60','22,60',0,0,port).ok).toBe(true);
  expect(installSorter(s,'20,60','22,60',1,2,port).ok).toBe(true);
  expect(installSorter(s,'20,60','22,60',1,2,port).reason).toContain('占用');
  box.slots.coal=1;box.upper![0].iron_ore=1;
  tick(s,.1);
  const saved=makeEnvelope(s);
  const restored=validateEnvelope(saved).env!.game;
  expect(restored.sorters![1].fromPort).toEqual(port);
  expect(restored.sorters!.map(f=>f.cargo?.id)).toEqual(['coal','iron_ore']);
  for(let i=0;i<12;i++) tick(restored,.1);
  const deck=sorterTile(restored,'22,60',2) as BeltTile;
  expect(deck.items[0]?.id).toBe('iron_ore');
  const prior=restored.inv.iron_ore??0;
  expect(removeSelection(restored,[deck]).ok).toBe(true);
  expect(restored.inv.iron_ore??0).toBe(prior);
  expect(restored.drops).toMatchObject([{id:'iron_ore',count:1}]);
  expect(restored.sorters).toHaveLength(1);
  expect(restored.kits?.sorter).toBe(3);
  expect(relocate(restored,[restored.tiles['20,60'],restored.tiles['22,60']],0,3,true)).toBe('');
  expect(restored.sorters![0]).toMatchObject({from:'20,63',to:'22,63',fromPort:port});
  expect(validateEnvelope(makeEnvelope(restored)).ok).toBe(true);
});

it('aligns the physical belt and cargo at all eight storage heights',()=>{
  const {s,box}=setup(8);
  for(let floor=0;floor<8;floor++){
    const cell={x:22,y:60,dir:1 as const,feed:1 as const,level:storageLevel(floor)};
    expect(buildLine(s,{type:'belt',dir:1,origin:cell,count:1,path:[cell]}).reason).toBe('');
  }
  const links=connections(s).outgoing.get(box)!;
  expect(links).toHaveLength(8);
  for(const {sourceStorey,target} of links){
    const b=target as BeltTile, run=beltRun(s,b);
    const h=STOREY_HEIGHT*sourceStorey!;
    expect(elevation(b,run.start,run)).toBeCloseTo(h);
    const geo=buildDeck(s,[b]),p=geo.getAttribute('position');
    for(let i=0;i<p.count;i++)
      expect(Math.hypot(p.getX(i),p.getY(i),p.getZ(i))-SPHERE_RADIUS).toBeGreaterThan(h-3);
    geo.dispose();
  }
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
});

it('prevents a belt taking over a sorter port without blocking its neighbor',()=>{
  const {s,box}=setup();
  s.tiles['24,60']={...box,x:24,slots:{},upper:[{}]};
  expect(installSorter(s,'20,60','24,60',1,1,{side:1,slot:1},{side:3,slot:1}).ok).toBe(true);
  const lay=(y:number,level:number)=>{
    const cell={x:22,y,dir:1 as const,level};
    return buildLine(s,{type:'belt',dir:1,origin:cell,count:1,path:[cell]}).reason;
  };
  expect(lay(60,2)).toContain('已有分拣器');
  expect(lay(59,2)).toBe('');
  expect(lay(60,0)).toBe('');
});

it('rejects missing floors, missing belt decks and invalid port slots',()=>{
  const {s}=setup();pair(s,0);
  expect(installSorter(s,'20,60','22,60',1,2,{side:1,slot:1}).ok).toBe(true);
  for(const invalid of [{toStorey:1},{fromStorey:2},{fromPort:{side:1,slot:3}}]) {
    const env=makeEnvelope(s);
    Object.assign(env.game.sorters![0],invalid);
    expect(validateEnvelope(env).ok).toBe(false);
  }
});
