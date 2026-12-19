import {it,expect} from 'vitest';
import {getMap,newGame,place,advance,newMachine,remove,MAP_W} from '../src/game';
import {harvest} from '../src/game/mining';
import {entries, junction, installSorter} from '../src/game/logistics';

it('mines a fan across the longitude boundary while the output faces outward',()=>{
  const s=newGame();
  const map=getMap(s);
  map.res.fill(null);
  for(const [x,y] of [[MAP_W-1,20],[MAP_W-2,19],[MAP_W-2,21]]) map.res[y*MAP_W+x]='iron_ore';
  expect(harvest(map,{x:0,y:20,facing:1}).rate).toBe(3);
  expect(harvest(map,{x:0,y:20,facing:3}).rate).toBe(0);
  expect(place(s,'miner',0,20,{dir:1}).ok).toBe(true);
  place(s,'wind',1,19);
  const b=place(s,'belt',1,20,{dir:1}).tile;
  advance(s,0.5);
  expect(b?.type==='belt' && b.items[0].id).toBe('iron_ore');
});

it('merges side traffic at the center of the through lane',()=>{
  const s=newGame();
  const b=place(s,'belt',8,8,{dir:1}).tile;
  place(s,'belt',8,7,{dir:2});
  place(s,'belt',7,8,{dir:1});
  if(b?.type!=='belt') throw new Error('belt missing');
  expect(entries(s,b)).toEqual([3,0]);
  expect(junction(b,0,0.25)).toMatchObject({x:8,y:7.75});
  expect(junction(b,0,0.75)).toMatchObject({x:8.25,y:8});
});

it('keeps a side belt independent until the output sorter is confirmed',()=>{
  const s=newGame();
  s.tiles['2,4']={type:'wind',x:2,y:4};
  const m=s.tiles['1,1']=newMachine('smelter',1,1,'smelt_iron');
  m.outbuf.iron_ingot=2;
  const b=place(s,'belt',2,1,{dir:2}).tile;
  if(b?.type!=='belt') throw new Error('belt missing');
  advance(s,0.3);
  expect(b.items).toHaveLength(0);
  const before=s.inv.gear!;
  expect(installSorter(s,'1,1','2,1').ok).toBe(true);
  advance(s,0.1);
  expect(s.sorters?.[0].cargo?.id).toBe('iron_ingot');
  expect(b.items).toHaveLength(0);
  advance(s,.55);
  expect(b.items[0].id).toBe('iron_ingot');
  remove(s,2,1);
  expect(s.sorters).toEqual([]);
  expect(s.inv.gear).toBe(before+1);
});
