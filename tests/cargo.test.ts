import {it,expect} from 'vitest';
import {newGame,newMachine,advance,tick,setRecipe,type BeltTile,type StorageTile} from '../src/game';
import {beltRun,entries,track,installSorter,detachSorter} from '../src/game/logistics';
import {validateEnvelope,makeEnvelope} from '../src/save/envelope';

it('keeps the open side of a north/south merge empty',()=>{
  const s=newGame();
  const b:BeltTile={type:'belt',x:9,y:40,dir:1,items:[]};
  s.tiles['9,40']=b;
  s.tiles['9,39']={...b,y:39,dir:2};
  s.tiles['9,41']={...b,y:41,dir:0};
  expect(entries(s,b).sort()).toEqual([0,2]);
  for(const d of entries(s,b)) expect(track(b,d,.5).x).toBeGreaterThan(b.x);
});

it('crosses both door thresholds before crediting a crate',()=>{
  const s=newGame();
  const box:StorageTile={type:'storage',x:5,y:40,capacity:24,stacked:0,wide:true,slots:{coal:1},pulse:0};
  const out:StorageTile={...box,x:9,slots:{}};
  const b:BeltTile={type:'belt',x:7,y:40,dir:1,items:[]};
  Object.assign(s.tiles,{'5,40':box,'7,40':b,'9,40':out});
  tick(s,.05);
  const {start,length}=beltRun(s,b);
  expect(track(b,3,start).x).toBeLessThan(5.8);
  expect(track(b,3,start+length).x).toBeGreaterThan(8.2);
  advance(s,1.5);
  expect(b.items).toHaveLength(1);
  expect(out.slots.coal).toBeUndefined();
  advance(s,.5);
  expect(out.slots.coal).toBe(1);
  expect(b.items).toHaveLength(0);
});

it('joins the output of a crate at the grid edge when merging from the side',()=>{
  const s=newGame();
  s.tiles['5,40']={type:'storage',x:5,y:40,capacity:24,stacked:0,wide:true,slots:{coal:1},pulse:0};
  const b:BeltTile={type:'belt',x:7,y:40,dir:1,items:[]};
  s.tiles['7,40']=b;
  s.tiles['7,39']={...b,y:39,dir:2,items:[{id:'iron_ore',p:1}]};
  tick(s,.05);
  const {start,length}=beltRun(s,b);
  const iron=b.items.find(it=>it.id==='iron_ore')!;
  expect(iron.from).toBe(0);
  expect(start+iron.p*length).toBeCloseTo(.075);
  expect(b.items.find(it=>it.id==='coal')?.p).toBe(0);
});

it('holds a parcel over a blocked destination and returns it on a recipe change',()=>{
  const s=newGame();
  s.tiles['6,44']={type:'wind',x:6,y:44};
  const t=s.tiles['6,40']=newMachine('smelter',6,40,'smelt_iron');
  s.tiles['7,40']={type:'belt',x:7,y:40,dir:3,items:[{id:'iron_ore',p:.9}]};
  expect(installSorter(s,'7,40','6,40').ok).toBe(true);
  tick(s,.05);
  const arm=s.sorters![0];
  expect(arm.cargo?.pickup).toBe(.9);
  t.inbuf.iron_ore=24;
  advance(s,1);
  expect(arm.cargo?.progress).toBe(.77);
  const before=s.inv.iron_ore??0;
  expect(setRecipe(s,6,40,'smelt_copper').ok).toBe(true);
  expect(arm.cargo).toBeUndefined();
  expect(s.inv.iron_ore).toBe(before+25);
});

it('saves a single load in flight and refunds it once when detached',()=>{
  const s=newGame();s.kits={sorter:1};
  s.tiles['6,44']={type:'wind',x:6,y:44};
  const t=s.tiles['6,40']=newMachine('smelter',6,40,'smelt_iron');
  t.outbuf.iron_ingot=2;
  s.tiles['7,40']={type:'belt',x:7,y:40,dir:1,items:[]};
  expect(installSorter(s,'6,40','7,40').ok).toBe(true);
  advance(s,.25);
  expect(t.outbuf.iron_ingot).toBe(1);
  const saved=validateEnvelope(makeEnvelope(s));
  expect(saved.ok).toBe(true);
  const restored=saved.env!.game;
  expect(restored.sorters?.[0].cargo?.progress).toBeGreaterThan(0);
  const before=restored.inv.iron_ingot!;
  expect(detachSorter(restored,0)).toBe(true);
  expect(detachSorter(restored,0)).toBe(false);
  expect(restored.inv.iron_ingot).toBe(before+1);
});
