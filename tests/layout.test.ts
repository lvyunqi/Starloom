import { it,expect } from 'vitest';
import {newGame,MAP_W,getMap} from '../src/game';
import {canPlace,newMachine} from '../src/game/sim';
import {expandWorld,owner,socket,footprint,beltOwner,blocked} from '../src/game/layout';
import {preview,buildLine,type Plan} from '../src/game/construction';
import {harvest} from '../src/game/mining';

it('migrates once, preserving ore and view',()=>{
  const s=newGame(), view={by:18};
  expandWorld(s,view); expandWorld(s,view);
  expect(view.by).toBe(66);
  expect(s.tiles['24,66'].type).toBe('storage');
  expect(getMap(s).res[68*MAP_W+17]).toBe('iron_ore');
});
it('reserves four squares across longitude, previews and charges one sorter on confirmation',()=>{
  const s=newGame();
  expandWorld(s);
  const m:Plan={type:'smelter',origin:{x:0,y:70},count:1,dir:1,recipe:'smelt_iron'};
  expect(buildLine(s,m).reason).toBe('');
  const t=s.tiles['0,70'];
  expect(owner(s,{x:MAP_W-1,y:69})).toBe(t);
  expect(footprint(t,2)).toHaveLength(4);
  expect(preview(s,{...m,origin:{x:1,y:71}}).reason).toBeTruthy();
  expect(preview(s,{...m,origin:{x:2,y:70}}).reason).toBe('');
  expect([69,70,71].map(y=>socket(t,{x:2,y}).id)).toEqual(['1_-1','1_0','1_1']);
  const p:Plan={type:'belt',origin:{x:2,y:69},count:1,dir:1,links:[{from:'0,70',to:'2,69'}]};
  const inv={...s.inv};
  expect(preview(s,p).reason).toBe('');
  expect(s.inv).toEqual(inv);
  expect(buildLine(s,p).reason).toBe('');
  expect(s.sorters).toEqual(p.links);
});
it('keeps adjacent belts across old longitude zero',()=>{
  const s=newGame(),view={bx:127,by:12};
  for(const x of [0,127]) s.tiles[x+',12']={type:'belt',x,y:12,dir:1,items:[]};
  expandWorld(s,view);
  expect(view.bx).toBe(MAP_W-1);
  expect(s.tiles[(MAP_W-1)+',60'].type).toBe('belt');
  expect(s.tiles['0,60'].type).toBe('belt');
});
it('does not claim a neighboring storage mouth as occupied building ground',()=>{
  const s=newGame();
  const box=s.tiles['20,60']={type:'storage',x:20,y:60,wide:true,size:2,capacity:24,pulse:0,stacked:0,slots:{}};
  expect(beltOwner(s,{x:20,y:60})).toBe(box);
  s.tiles['22,60']={...box,x:22};
  expect(beltOwner(s,{x:21,y:60})).toBeUndefined();
  expect(beltOwner(s,{x:19,y:60})).toBe(box);
});
it('limits the fan to two rows and one lateral lane on each side',()=>{
  const m=getMap(newGame()); m.res.fill('iron_ore');
  expect(harvest(m,{x:24,y:66}).cells).toHaveLength(7);
});
it('allows compact power infrastructure in a clear gap between factories',()=>{
  const s=newGame();
  s.tiles['28,70']={...newMachine('smelter',28,70),wide:true,size:3};
  s.tiles['31,70']={...newMachine('assembler',31,70),wide:true,size:3};
  for(const type of ['wind','pole','pylon','spaceRelay'] as const)
    expect(blocked(s,{x:29,y:70},1,type),type).toBe(false);
  s.tiles['29,70']={type:'belt',x:29,y:70,dir:1,items:[]};
  expect(blocked(s,{x:29,y:70},1,'pole')).toBe(true);
  s.tiles['29,70']={...newMachine('smelter',29,70),wide:true,size:3};
  expect(blocked(s,{x:28, y:70},1,'wind')).toBe(true);
  expect(blocked(s,{x:30, y:70},1,'wind')).toBe(false);
});
it('rejects every building type over both ordinary and fine conveyor lanes',()=>{
  const ordinary=newGame();
  ordinary.tiles['29,70']={type:'belt',x:29,y:70,dir:1,items:[]};
  for(const type of ['wind','pole','storage','smelter','assembler'] as const)
    expect(canPlace(ordinary,type,29,70).ok,type).toBe(false);
  const s=newGame();
  s.tiles['29.5,70']={type:'belt',x:29.5,y:70,dir:1,fine:true,items:[]};
  expect(canPlace(s,'wind',29,70).ok).toBe(false);
  expect(canPlace(s,'pole',29,70).ok).toBe(false);
});
it('keeps conveyor landing cells clear inside wide building footprints',()=>{
  const s=newGame();
  s.tiles['24,17']={type:'belt',x:24,y:17,dir:0,items:[]};
  expect(canPlace(s,'assembler',24,17).ok).toBe(false);
  expect(canPlace(s,'smelter',24,17).ok).toBe(false);
});
