import {expect,it} from 'vitest';
import {pitch,gridNeighbor,snapColumn,polarRows,spreadSites} from '../src/game/rings';
import {newGame,getMap,loadFromJSON,serialize,tick} from '../src/game/sim';
import {deposits,initialStock} from '../src/game/deposits';
import {expandWorld} from '../src/game/layout';
import {extendStroke,type Draft} from '../src/game/stroke';
import {buildLine} from '../src/game/construction';
import {track} from '../src/game/logistics';
import {extract} from '../src/game/mining';
import {terrain} from '../src/game/coast';
import {MAP_W,MAP_H} from '../src/game/data';

const rings={north:polarRows,south:polarRows};
it('closes both polar caps and aligns picks on shared meridians',()=>{
  for(let y=0;y<MAP_H/2;y++){
    const dx=pitch(y,rings);
    expect(dx).toBe(pitch(MAP_H-1-y,rings));
    expect(gridNeighbor(MAP_W-dx,y,1,rings)).toEqual({x:0,y});
    expect(snapColumn(MAP_W-.1,y,rings)).toBe(0);
    const width=dx*Math.sin((y+.5)*Math.PI/MAP_H);
    expect(width).toBeGreaterThan(.6);
    expect(width).toBeLessThan(1.5);
  }
  expect(MAP_W/pitch(0,rings)).toBe(4);
});
it('aligns a belt before a band change, then carries cargo across it',()=>{
  const s=newGame();
  expandWorld(s,undefined,true);
  getMap(s).res.fill(null);
  s.kits={belt:20};
  const path:Draft[]=[{x:2,y:19,dir:1}];
  expect(extendStroke(path,{x:4,y:17},true,1,s)).toBe('');
  expect(path.map(t=>[t.x,t.y])).toEqual([[2,19],[4,19],[4,18],[4,17]]);
  expect(buildLine(s,{origin:path[0],path,count:path.length,dir:1,type:'belt'}).reason).toBe('');
  const start=s.tiles['2,19'];
  if(start.type!=='belt') throw Error();
  expect(track(start,3,1).x).toBe(3);
  start.items.push({p:.9,id:'coal'});
  for(let i=0;i<24;i++) tick(s,.1);
  expect(s.tiles['4,17']).toMatchObject({items:[{id:'coal'}]});
  start.pitch=99;
  expect(loadFromJSON(serialize(s)).state?.tiles['2,19'].pitch).toBe(2);
  expect(extendStroke(path,{x:5,y:17},true,1,s)).toBe('未对齐当前纬圈');
});
it('keeps a unique valid address for each ore site, including crowded legacy surveys',()=>{
  for(let seed=1;seed<=64;seed++) {
    const sites=new Map(deposits(seed).map(p=>[p.y*MAP_W+p.x,p]));
    const positions=spreadSites(sites,{...rings});
    expect(new Set(positions.values()).size).toBe(sites.size);
    expect([...positions.values()].every(k=>k%pitch(Math.floor(k/MAP_W),rings)===0)).toBe(true);
  }
  const dense=new Map(Array.from({length:12},(_,x)=>[x,{x,y:0}] as const));
  const limits={...rings};
  expect([...spreadSites(dense,limits).values()]).toEqual([...dense.keys()]);
  expect(limits).toEqual({north:0,south:polarRows});
});
it('preserves ore totals and old extraction addresses through a reload',()=>{
  for(const seed of [1,42,24680,20261216]){
    const s=newGame(seed);
    expandWorld(s,undefined,true);
    const m=getMap(s);
    expect(m.resourceTotals).toEqual(initialStock(seed,1));
    expect(m.patches).toHaveLength(deposits(seed).length);
    expect(m.patches.every(p=>p.x%pitch(p.y,rings)===0)).toBe(true);
    const [key,source]=Object.entries(m.sourceSites!)[0];
    const cell={type:m.res[+key]==='oil'?'well':'miner',x:+key%MAP_W,y:Math.floor(+key/MAP_W)};
    expect(extract(s,m,cell,m.res[+key]!)).toBe(true);
    expect(s.geology!.spent[source]).toBe(1);
    const copy=getMap(loadFromJSON(serialize(s)).state!);
    expect(copy.amounts![+key]).toBe(m.amounts![+key]);
    const h=terrain(m);
    for(const y of [-.5,MAP_H-.5]) expect(h(0,y)).toBeCloseTo(h(145,y),7);
  }
});
it('leaves a legacy factory and its neighboring rows on the original grid',()=>{
  const s=newGame();
  expandWorld(s);
  s.tiles['7,25']={type:'belt',dir:3,items:[],x:7,y:25};
  const m=getMap(s);
  expect(pitch(25,m.rings)).toBe(1);
  expect(pitch(0,m.rings)).toBe(96);
  expect(pitch(MAP_H-26,m.rings)).toBe(2);
});
