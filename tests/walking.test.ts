import {expect,it} from 'vitest';
import {newGame,newMachine,MAP_W} from '../src/game';
import {slide,escapeBase,obstructed} from '../src/game/walking';
import {expandWorld} from '../src/game/layout';
import {buildLine,preview} from '../src/game/construction';
import {connections,installSorter,sorterError} from '../src/game/logistics';

function corridor(x=5) {
  const s=newGame();
  for(const i of [x,(x+3)%MAP_W]) s.tiles[i+',70']={x:i,y:70,type:'storage',wide:true,size:2,capacity:24,slots:{},pulse:0};
  return s;
}
it('walks through the one-square gap at both edges and across the longitude boundary',()=>{
  for(const x of [5,MAP_W-2]) for(const d of [1.12,1.5,1.88]) {
    const p={x:x+d,y:72};
    expect(slide(corridor(x),p,{...p,y:68}).y).toBeCloseTo(68);
  }
});
it('slides with the smaller input component and cannot walk through the base',()=>{
  const p=slide(corridor(),{x:5,y:71.1},{x:5.6,y:68});
  expect(p.x).toBeCloseTo(5.6);
  expect(p.y).toBeCloseTo(70.97);
});
it('finds free ground after building or moving a row at the player',()=>{
  const s=corridor();
  for(let x=4;x<=6;x++) for(let y=69;y<=71;y++) s.tiles[x+','+y]=newMachine('miner',x,y);
  const p=escapeBase(s,{x:5,y:70});
  expect(obstructed(s,p)).toBe(false);
  expect(Math.hypot(p.x-5,p.y-70)).toBeLessThan(2);
});
it('can build in either order at a furnace edge and requires a sorter',()=>{
  const furnace={type:'smelter',origin:{x:8,y:70},count:1,dir:1,recipe:'smelt_iron'} as const;
  const belt={type:'belt',origin:{x:7,y:70},count:1,dir:1} as const;
  for(const order of [[furnace,belt],[belt,furnace]]) {
    const s=newGame();expandWorld(s);s.kits={belt:3,smelter:1,sorter:2};
    for(const plan of order) expect(buildLine(s,plan).reason).toBe('');
    expect(preview(s,{...belt,origin:furnace.origin}).reason).toBeTruthy();
    expect(connections(s).outgoing.has(s.tiles['7,70'])).toBe(false);
    expect(installSorter(s,'7,70','8,70').ok).toBe(true);
    buildLine(s,{...belt,origin:{x:6,y:71}});
    expect(sorterError(s,'8,70','6,71')).toBe('');
    expect(sorterError(s,'8,70','6,71',0,0,{side:3,slot:0})).toBe('接口已占用');
  }
});
