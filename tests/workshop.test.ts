import {expect,it} from 'vitest';
import {newGame,advance,remove,tick,type BeltTile,type StorageTile} from '../src/game';
import {workshop,enqueue,cancelJob,transfer,used} from '../src/game/inventory';
import {canRemove,changeBridge} from '../src/game/sim';
import {extendRow} from '../src/game/stroke';
import {downstream} from '../src/game/logistics';
import {expandWorld,blocked,snap} from '../src/game/layout';
import {buildLine,preview} from '../src/game/construction';
import {relocate} from '../src/game/relocate';
import {installSorter} from '../src/game/logistics';
import {makeEnvelope,validateEnvelope} from '../src/save/envelope';

function game(){
  const s=newGame();
  expandWorld(s);workshop(s);return s;
}
it('queues mixed equipment, refunds cancellation and consumes finished goods only',()=>{
  const s=game();
  const plan={type:'belt',dir:1,origin:{x:2,y:30},count:1} as const;
  expect(preview(s,plan).reason).toBeTruthy();
  expect(enqueue(s,'belt')).toBe('');
  const stock={...s.inv};
  expect(enqueue(s,'wind')).toBe('');
  cancelJob(s,1);
  expect(s.inv).toEqual(stock);
  advance(s,1);
  expect(buildLine(s,plan).reason).toBe('');
  expect(s.kits?.belt).toBe(0);
  remove(s,2,30);
  expect(s.kits?.belt).toBe(1);
  expect(s.inv).toEqual(stock);
});
it('can feed a second crate and reclaim its contents without loss',()=>{
  const s=game();
  const box:StorageTile={x:5,y:40,type:'storage',capacity:48,stacked:1,slots:{coal:2400},upper:[{}],pulse:0,wide:true};
  s.tiles['5,40']=box;
  s.tiles['3,40']={type:'belt',dir:1,x:3,y:40,items:[{id:'iron_ore',p:1}]};
  tick(s,.1);
  expect(used(box.slots)).toBe(24);
  expect(box.upper![0].iron_ore).toBe(1);
  expect(transfer(s,box,'iron_ore',false)).toBe(1);
  remove(s,5,40);
  expect(s.inv.coal??0).toBe(0);
  expect(s.drops).toMatchObject([{id:'coal',count:2400}]);
  expect(s.kits?.storage).toBe(2);
});
it('carries cargo up a ramp, across an occupied cell and back down',()=>{
  const s=game();s.kits!.belt=5;
  s.tiles['4,40']={type:'belt',dir:2,x:4,y:40,items:[{id:'coal',p:1}]};
  const path=[0,1,1,1,0].map((level,i)=>({x:2+i,y:40,dir:1 as const,level,rise:i===0?1:i===3?0:level}));
  const plan={type:'belt',origin:path[0],count:path.length,dir:1,path} as const;
  expect(buildLine(s,plan).reason).toBe('');
  (s.tiles['2,40'] as BeltTile).items.push({id:'iron_ore',p:.5});
  advance(s,5);
  expect((s.tiles['6,40'] as BeltTile).items[0].id).toBe('iron_ore');
  expect((s.tiles['4,40'] as BeltTile).items[0].id).toBe('coal');
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
});
it('keeps full-bag refunds atomic, including cargo in upper boxes',()=>{
  const s=game();
  enqueue(s,'belt');
  s.inv={coal:4000};
  const box:StorageTile={x:5,y:40,type:'storage',capacity:48,stacked:1,slots:{},upper:[{iron_ore:1}],pulse:0};
  s.tiles['5,40']=box;
  const before=JSON.stringify(s);
  expect(cancelJob(s,0)).toBe(false);
  expect(remove(s,5,40).ok).toBe(false);
  expect(JSON.stringify(s)).toBe(before);
  s.inv.coal=3900;
  expect(canRemove(s,[box])).toBe(true);
  expect(canRemove(s,[box,{type:'wind',x:9,y:40}])).toBe(false);
});
it('keeps each elevated lane isolated from single-cell bridges',()=>{
  const s=game();s.kits!.belt=4;
  const ground:BeltTile={type:'belt',dir:1,x:4,y:40,items:[]};
  s.tiles['4,40']=ground;
  const elevated={...ground,level:1,x:3};
  s.tiles['3,40']=elevated;
  expect(changeBridge(s,elevated,'add').ok).toBe(false);
  expect(changeBridge(s,ground,'add').ok).toBe(true);
  expect(downstream(elevated,ground)).toBeUndefined();
  const path=[{x:2,y:20,dir:1 as const},{x:3,y:20,dir:1 as const,level:1}];
  expect(preview(s,{type:'belt',origin:path[0],dir:1,count:2,path}).reason).toContain('高度');
});
it('snaps beside belts and packs adjacent buildings on both row axes',()=>{
  const s=game();
  s.tiles['5,40']={type:'belt',dir:1,x:5,y:40,items:[]};
  expect(snap(s,{x:5,y:41},'storage')).toEqual({x:5,y:42});
  const row=[{x:5,y:42,dir:1 as const}];
  extendRow(row,{x:5,y:46},1,s,2);
  extendRow(row,{x:9,y:46},1,s,2);
  expect(row.map(p=>[p.x,p.y])).toEqual([[5,42],[5,44],[5,46],[7,46],[9,46]]);
});
it('moves a complete line atomically and keeps internal sorters',()=>{
  const s=game();s.kits={assembler:1,sorter:1,belt:1};s.done.push('assembly');
  buildLine(s,{type:'assembler',origin:{x:8,y:60},count:1,recipe:'gear',dir:1});
  expect(blocked(s,{x:11,y:60},4)).toBe(true);
  expect(blocked(s,{x:12,y:60},4)).toBe(false);
  buildLine(s,{type:'belt',origin:{x:11,y:60},count:1,dir:1});
  expect(installSorter(s,'8,60','11,60').ok).toBe(true);
  const group=[s.tiles['8,60'],s.tiles['11,60']];
  const original=JSON.stringify(s);
  expect(relocate(s,group,16,6,true)).toBeTruthy();
  expect(JSON.stringify(s)).toBe(original);
  expect(relocate(s,group,4,6,true)).toBe('');
  expect(s.sorters).toEqual([{from:'12,66',to:'15,66'}]);
});
