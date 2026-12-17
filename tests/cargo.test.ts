import {it,expect} from 'vitest';
import {newGame,newMachine,advance,tick,type BeltTile,type StorageTile} from '../src/game';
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

it('saves a single load in flight and refunds it once when detached',()=>{
  const s=newGame();s.kits={sorter:1};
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
