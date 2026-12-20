import {it,expect} from 'vitest';
import {newGame,removeSelection} from '../src/game/sim';
import {connections} from '../src/game/logistics';
import type {Sorter,StorageTile} from '../src/game/types';

function layout(){
  const s=newGame();
  const box=(x:number):StorageTile=>({x,y:60,type:'storage',slots:{},capacity:24,stacked:0,pulse:0});
  const a=box(20),b=box(22),c=box(24);
  s.tiles={'20,60':a,'22,60':b,'24,60':c};
  s.kits={};s.inv={};
  const first:Sorter={from:'20,60',to:'22,60',cargo:{id:'coal',progress:.2}};
  const second:Sorter={from:'22,60',to:'24,60',cargo:{id:'iron_ore',progress:.7}};
  s.sorters=[first,second];
  return {s,a,b,c,first,second};
}

it('disconnects only the picked sorter and refunds its load',()=>{
  const {s,a,b,first,second}=layout();
  const before=connections(s);
  expect(removeSelection(s,[],[first,first]).ok).toBe(true);
  expect(s.sorters).toEqual([second]);
  expect(s.kits).toEqual({sorter:1});
  expect(s.inv).toEqual({coal:1});
  expect(connections(s)).not.toBe(before);
  expect(connections(s).outgoing.has(a)).toBe(false);
  expect(connections(s).outgoing.get(b)?.[0].sorter).toBe(second);
});

it('deduplicates explicit arms and incident links including both endpoints',()=>{
  const {s,a,b,c,first}=layout();
  expect(removeSelection(s,[a,b],[first]).ok).toBe(true);
  expect(s.tiles).toEqual({'24,60':c});
  expect(s.kits).toEqual({storage:2,sorter:2});
  expect(s.inv).toEqual({coal:1,iron_ore:1});
  expect(s.sorters).toEqual([]);
});

it('checks the combined selection before detaching any arm or spilling storage',()=>{
  const {s,a,second}=layout();
  a.slots={gear:12};
  s.inv={stone:3700};
  const copy=structuredClone(s);
  expect(removeSelection(s,[a],[second]).ok).toBe(false);
  expect(s).toEqual(copy);
  s.inv.stone=3600;
  expect(removeSelection(s,[a],[second]).ok).toBe(true);
  expect(s.kits).toEqual({storage:1,sorter:2});
  expect(s.inv).toEqual({stone:3600,coal:1,iron_ore:1});
});

it('rejects a stale arm even if its replacement shares the same ports',()=>{
  const {s,a,first}=layout();
  s.sorters![0]={...first};
  expect(removeSelection(s,[a],[first])).toMatchObject({ok:false,reason:'选区已变化'});
  expect(s.tiles['20,60']).toBe(a);
  expect(s.sorters).toHaveLength(2);
  expect(s.kits).toEqual({});
});
