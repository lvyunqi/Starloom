import {expect,it} from 'vitest';
import {newGame,type BeltTile,type StorageTile} from '../src/game';
import {removeSelection} from '../src/game/sim';
import {beltSegment} from '../src/game/logistics';
import {relocate} from '../src/game/relocate';
import {transfer} from '../src/game/inventory';
const lane=(x:number,y:number,dir:BeltTile['dir'],level=0):BeltTile=>({type:'belt',x,y,dir,items:[],level});
it('follows a ramp and a corner but stops before a merge and keeps the ground crossing',()=>{
  const s=newGame();s.kits={};s.inv={};
  const a=lane(1,40,1),b=lane(2,40,2,1),c=lane(2,41,2,1),ground=lane(2,40,1);
  a.rise=1;c.rise=0;ground.decks=[b];
  b.items.push({id:'coal',p:.3});ground.items.push({id:'iron_ore',p:.7});
  for(const t of [a,ground,c,lane(2,42,2),lane(1,42,1),lane(2,43,2)]) s.tiles[t.x+','+t.y]=t;
  const part=beltSegment(s,b);
  expect(new Set(part)).toEqual(new Set([a,b,c]));
  expect(removeSelection(s,part).ok).toBe(true);
  expect(s.tiles['2,40']).toEqual(laneWithIron());
  function laneWithIron(){return {...lane(2,40,1),items:ground.items};}
  expect(s.kits.belt).toBe(3);
  expect(s.inv).toEqual({});
  expect(s.drops).toMatchObject([{id:'coal',count:1,alt:8}]);
  expect(s.tiles['2,42']).toBeDefined();
});
it('preserves upper elevation when removing the ground and can move a single deck',()=>{
  const s=newGame();s.kits={};s.inv={};
  const ground=lane(2,40,1),upper=lane(2,40,2,2);
  ground.decks=[upper];s.tiles['2,40']=ground;
  expect(relocate(s,[upper],1,0,true)).toBe('');
  expect(s.tiles['3,40']).toEqual({...upper,x:3});
  expect(relocate(s,[s.tiles['3,40']],-1,0,true)).toBe('');
  expect(removeSelection(s,[s.tiles['2,40']]).ok).toBe(true);
  expect(s.tiles['2,40']).toEqual(upper);
});
it('terminates on a closed belt loop',()=>{
  const s=newGame();
  const loop=[lane(1,40,1),lane(2,40,2),lane(2,41,3),lane(1,41,0)];
  for(const t of loop) s.tiles[t.x+','+t.y]=t;
  expect(beltSegment(s,loop[1])).toHaveLength(4);
});
it('moves only the requested stack portion, respects the source offset and capacity',()=>{
  const s=newGame();s.kits={};s.inv={};
  const box:StorageTile={type:'storage',x:5,y:40,capacity:48,pulse:0,stacked:1,slots:{coal:237},upper:[{coal:2400}]};
  expect(transfer(s,box,'coal',false,0,19,200)).toBe(19);
  expect(transfer(s,box,'coal',false,0,100,200)).toBe(18);
  expect(transfer(s,box,'coal',true,1,5)).toBe(0);
  expect(box.slots.coal).toBe(200);
  expect(s.inv.coal).toBe(37);
  s.inv.coal=3997;
  expect(transfer(s,box,'coal',false,0,50)).toBe(3);
  expect(box.slots.coal).toBe(197);
});
