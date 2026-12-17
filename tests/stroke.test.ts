import { it, expect } from 'vitest';
import { extendStroke, orient, type Draft } from '../src/game/stroke';
import { newGame } from '../src/game/sim';
import { MAP_W } from '../src/game/data';
import { buildLine } from '../src/game/construction';

function stroke(x=10,y=10) {
  const s=newGame();
  const path:Draft[]=[{x,y,dir:1}];
  const move=(x:number,y:number,belt=true)=>extendStroke(path,{x,y},belt,1,s);
  return {s,path,move};
}

it('keeps earlier segments locked through multiple turns and fast moves',()=>{
  const {path,move}=stroke();
  move(13,10);
  move(13,12);
  move(11,12);
  expect(path.map(c=>c.dir)).toEqual([1,1,1,2,2,3,3,3]);
  move(13,12);
  expect(path.map(c=>c.dir)).toEqual([1,1,1,2,2,2]);
  expect(move(13,10)).toBe('');
  expect(path.map(c=>c.dir)).toEqual([1,1,1,1]);
});
it('wraps the short way around the longitude seam and fills skipped cells',()=>{
  const {path,move}=stroke(MAP_W-1);
  move(1,10);
  expect(path.map(c=>c.x)).toEqual([MAP_W-1,0,1]);
  move(4,13);
  for(let i=3;i<path.length;i++) expect(Math.abs(path[i].x-path[i-1].x)+Math.abs(path[i].y-path[i-1].y)).toBe(1);
});
it('joins a main lane without replacing it or painting past a blocker',()=>{
  const {s,path,move}=stroke();
  s.tiles['12,10']={x:12,y:10,type:'belt',dir:2,items:[]};
  expect(move(15,10)).toBe('已接入');
  expect(path).toHaveLength(2);
  expect(move(12,10,false)).toBe('前方占用');
  expect(path).toHaveLength(2);
});
it('keeps per-machine directions after extending and places exactly once',()=>{
  const {s,path,move}=stroke();
  move(11,10,false);
  orient(path,null,2);
  orient(path,0,3);
  move(11,11,false);
  expect(path.map(c=>c.dir)).toEqual([3,2,1]);
  const p={type:'smelter',dir:1,origin:path[0],count:3,path} as const;
  expect(buildLine(s,p).reason).toBe('');
  expect(path.map(c=>s.tiles[c.x+','+c.y].facing)).toEqual([3,2,1]);
  expect(buildLine(s,p).reason).toBeTruthy();
  expect(s.stats.placed).toBe(3);
});
