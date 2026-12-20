import {expect,it} from 'vitest';
import {canPlace,getMap,loadFromJSON,newGame,place,powerStats,remove,serialize,tick} from '../src/game/sim';
import {dirToUV} from '../src/geo/sphere';
import {MAP_H,MAP_W} from '../src/game/data';
import {expandWorld} from '../src/game/layout';
import {buildLine,preview} from '../src/game/construction';
import {cell,forest} from '../src/game/forest';
import {harvestByHand,oreTarget,treeTarget} from '../src/game/harvest';
import {collect,discard,distance,fall,cargoCounts,spill,offset,PICKUP_RANGE} from '../src/game/drops';
import {burn,loadFuelChamber} from '../src/game/expedition';
import {orbitalProfile,orbitPoint,parcelDistance,recoverParcel} from '../src/game/orbit';
import {makeEnvelope,validateEnvelope} from '../src/save/envelope';
import type {BeltTile,BufferTile} from '../src/game/types';
import {relocate} from '../src/game/relocate';

function game(){
  const s=newGame();expandWorld(s,undefined,true);
  s.inv={};s.kits={};s.tiles={};
  return s;
}
function restore(s:ReturnType<typeof game>){
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
  const result=loadFromJSON(serialize(s));
  if(!result.ok||!result.state)throw Error(result.reason);
  return result.state;
}
const home={x:24,y:70};

it('debits exactly one finite ore deposit, including across save and manual depletion',()=>{
  const s=game(),m=getMap(s),i=m.res.indexOf('iron_ore'),p={x:i%MAP_W,y:Math.floor(i/MAP_W)};
  const t=oreTarget(m,p)!,n=m.amounts![i],total=m.resourceTotals!.iron_ore!;
  expect(harvestByHand(s,m,{...p,x:p.x+80},t)).toBeUndefined();
  expect(harvestByHand(s,m,p,t)).toEqual({count:1,left:0});
  expect(m.resourceTotals!.iron_ore).toBe(total-1);
  const copy=restore(s),map=getMap(copy);
  expect(map.amounts![i]).toBe(n-1);
  expect(copy.inv.iron_ore).toBe(1);
  copy.kits={belt:3,wind:1};
  expect(canPlace(copy,'wind',p.x,p.y).reason).toContain('矿点');
  for(const level of [0,2])expect(preview(copy,{type:'belt',origin:p,dir:1,count:1,path:[{...p,dir:1,level}]}).reason).toContain('矿点');
  map.amounts![i]=1;
  expect(harvestByHand(copy,map,p,t)?.count).toBe(1);
  expect(harvestByHand(copy,map,p,t)).toBeUndefined();
  expect(canPlace(copy,'belt',p.x,p.y).ok).toBe(true);
});

it('uses the same seeded trees for manual harvest, preview, building, relocation and saves',()=>{
  const s=game(),m=getMap(s),f=forest(m);
  const [a,b,c]=[...f.byCell.values()].filter(list=>list.length===1&&list[0].y>55&&list[0].y<100).map(list=>list[0]);
  const site=(p:typeof a)=>({x:cell(m,p)%MAP_W,y:Math.round(p.y)});
  expect(harvestByHand(s,m,a,treeTarget(a))!.count).toBeGreaterThan(1);
  s.kits={belt:2};
  const plan={type:'belt',origin:site(b),dir:1,count:1} as const;
  const initial=s.inv.wood!;
  expect(preview(s,plan).reason).toBe('');
  expect(s.felled?.[b.k]).toBeUndefined();
  expect(buildLine(s,plan).reason).toBe('');
  expect(s.inv.wood).toBeGreaterThan(initial);
  const belt=Object.values(s.tiles)[0];
  expect(relocate(s,[belt],site(c).x-belt.x,site(c).y-belt.y,true)).toBe('');
  expect(remove(s,site(c).x,site(c).y).ok).toBe(true);
  const copy=restore(s);
  for(const p of [a,b,c]){
    expect(copy.felled?.[p.k]).toBe(true);
    expect(harvestByHand(copy,getMap(copy),p,treeTarget(p))).toBeUndefined();
  }
  expect(copy.inv.wood).toBe(s.inv.wood);
});

it('respects partial stacks at 40 slots, spills overflow and retries only when room returns',()=>{
  const s=game(),m=getMap(s),p=forest(m).trees[0][0];
  s.inv={coal:3900,wood:99};
  const {count,left}=harvestByHand(s,m,p,treeTarget(p))!;
  expect(left).toBe(count-1);
  expect(s.inv.wood).toBe(100);
  tick(s,2);
  expect(collect(s,p,0)).toBe(0);
  const copy=restore(s);
  copy.inv.wood=99;
  expect(collect(copy,p,0)).toBe(1);
  copy.inv.coal=3800;
  expect(collect(copy,p,0)).toBe(left-1);
  expect(copy.inv.wood).toBe(99+left);
  expect(copy.drops).toEqual([]);
});

it('drops wood on construction when no free slot remains after placing a kit',()=>{
  const s=game(),m=getMap(s),p=forest(m).trees[0][0];
  s.inv={coal:3900};s.kits={belt:2};
  expect(place(s,'belt',cell(m,p)%MAP_W,Math.round(p.y)).ok).toBe(true);
  expect(s.drops?.[0].id).toBe('wood');
  expect(s.inv.wood).toBeUndefined();
});

it('throws kits and materials clear of pickup at seams and poles and falls from altitude',()=>{
  for(const p of [{x:0,y:0},{x:383,y:191},home]){
    const s=game();s.kits={sorter:5};s.inv={coal:99};
    expect(discard(s,'sorter',6,p,40,1)).toBe(false);
    expect(discard(s,'sorter',5,p,40,1)).toBe(true);
    expect(discard(s,'coal',10,p,40,-1)).toBe(true);
    expect(s.inv.coal).toBe(89);
    fall(s,.2);
    expect(s.drops![0].alt).toBeLessThan(44);
    const copy=restore(s),d=copy.drops![0];
    expect(distance(p,d)).toBeGreaterThan(PICKUP_RANGE);
    for(let i=0;i<100;i++)fall(copy,.1);
    expect(d.alt).toBe(0);
    copy.time=12;
    expect(collect(copy,p,0)).toBe(0);
    expect(collect(copy,d,0)).toBe(5);
    expect(copy.kits?.sorter).toBe(5);
  }
});

it('gathers nearby grounded cargo into same-item piles and preserves inventory totals',()=>{
  const s=game();
  s.drops=[
    {id:'iron_ore',count:4,x:24,y:70,alt:0,vy:0,ready:0},
    {id:'iron_ore',count:3,x:25,y:70,alt:0,vy:0,ready:0},
    {id:'copper_ore',count:2,x:25,y:70,alt:0,vy:0,ready:0},
    {id:'iron_ore',count:5,x:80,y:70,alt:0,vy:0,ready:0}
  ];
  fall(s,.25);fall(s,.25);
  expect(s.drops).toHaveLength(3);
  expect(s.drops?.reduce((n,d)=>n+d.count,0)).toBe(14);
  expect(s.drops?.filter(d=>d.id==='iron_ore').map(d=>d.count).sort()).toEqual([5,7]);
  expect(s.drops?.find(d=>d.id==='copper_ore')?.count).toBe(2);
  s.inv={};s.kits={};s.time=2;
  expect(collect(s,{x:24,y:70},0)).toBe(9);
  expect(s.inv.iron_ore).toBe(7);
  expect(s.inv.copper_ore).toBe(2);
  expect(s.drops).toHaveLength(1);
  expect(restore(s).drops).toEqual(s.drops);
});

it('chooses the closest pile within 12 metres and leaves distant cargo in place',()=>{
  const s=game();
  spill(s,'wood',2,home,0);
  spill(s,'wood',4,offset(home,0,20),0);
  spill(s,'wood',1,offset(home,0,11),0);
  spill(s,'wood',8,offset(home,Math.PI,12.1),0);
  spill(s,'wood',16,offset(home,Math.PI/2,12),0);
  fall(s,.5);
  expect(s.drops?.map(d=>d.count)).toEqual([18,5,8]);
});

it('rebuilds an in-progress ground gather after a save round trip',()=>{
  const s=game();
  s.drops=[
    {id:'stone',count:2,x:24,y:70,alt:0,vy:0,ready:0},
    {id:'stone',count:3,x:25,y:70,alt:0,vy:0,ready:0}
  ];
  fall(s,.2);
  const copy=restore(s);
  for(let i=0;i<3;i++)fall(copy,.2);
  expect(copy.drops).toHaveLength(1);
  expect(copy.drops?.[0].count).toBe(5);
});

it('slides across the map seam and polar cap only after landing',()=>{
  for(const [a,b] of [
    [{x:MAP_W-1,y:70},{x:0,y:70}],
    [{x:0,y:0},{x:MAP_W/4,y:0}]
  ]){
    const s=game();
    spill(s,'coal',4,a,0);
    spill(s,'coal',3,b,100);
    fall(s,.1);
    const item=s.drops![1];
    expect(item.alt).toBeGreaterThan(0);
    expect(item.x).toBe(b.x);
    item.alt=.001;
    fall(s,.1);
    expect(item.alt).toBe(0);
    expect(distance(a,item)).toBeLessThan(distance(a,b));
    expect(distance(a,item)).toBeGreaterThan(0);
    fall(s,.4);
    expect(s.drops).toMatchObject([{count:7,...a}]);
  }
});

it('keeps the moving stack when its destination is picked up and replaced',()=>{
  const s=game();
  spill(s,'wood',4,home,0);
  s.time=2;
  spill(s,'wood',6,offset(home,0,10),0);
  fall(s,.2);
  expect(collect(s,home,0)).toBe(4);
  spill(s,'stone',1,home,0);
  fall(s,.6);
  expect(cargoCounts(s).loose).toEqual({wood:6,stone:1});
  expect(collect(s,home,0)).toBe(0);
  s.time=4;
  expect(collect(s,home,0)).toBe(7);
  expect(s.inv).toEqual({wood:10,stone:1});
});

it('leaves old piles available and preserves overflow when new cargo arrives',()=>{
  const s=game();
  spill(s,'wood',8,home,0);
  s.time=2;
  spill(s,'wood',6,offset(home,0,8),0);
  fall(s,.6);
  s.inv={coal:3900,wood:98};
  expect(collect(s,home,0)).toBe(2);
  s.time=4;
  fall(s,.1);
  expect(s.drops).toMatchObject([{count:12}]);
  expect(collect(s,home,0)).toBe(0);
  s.inv.coal=3800;
  expect(collect(s,home,0)).toBe(12);
});

it('keeps stacked kits in synchronous orbit for multiple revolutions, including partial retrieval',()=>{
  const s=game(),orbit={epoch:0,lon:.1,lat:.35,offset:0},profile=orbitalProfile(s);
  s.kits={wind:6};
  expect(discard(s,'wind',6,home,profile.altitude,0,orbit)).toBe(true);
  s.time=profile.period*9.23;
  const copy=restore(s),p=copy.parcels![0];
  expect(Math.hypot(...orbitPoint(p,s.time,profile))).toBeCloseTo(profile.radius);
  expect(parcelDistance(copy,orbit,p)).toBeGreaterThan(PICKUP_RANGE);
  expect(collect(copy,home,profile.altitude,orbit)).toBe(0);
  copy.kits={wind:98};copy.inv.coal=3900;
  expect(recoverParcel(copy,orbit,0)).toBe(true);
  expect(p.count).toBe(4);
  copy.inv.coal=0;
  const uv=dirToUV(...orbitPoint(p,s.time,profile));
  const flyBy={x:(1-uv.u)*MAP_W-.5,y:uv.v*MAP_H-.5};
  expect(collect(copy,flyBy,profile.altitude+30)).toBe(0);
  expect(collect(copy,flyBy,profile.altitude+5)).toBe(4);
  expect(copy.kits.wind).toBe(104);
  expect(copy.parcels).toHaveLength(0);
});

it('counts every transport level and keeps dismantled items separate from production',()=>{
  const s=game(),a:BeltTile={...home,type:'belt',dir:1,items:[{id:'coal',p:.1}]};
  a.decks=[{...a,level:2,items:[{id:'coal',p:.5},{id:'wood',p:.95}]}];
  s.tiles['24,70']=a;
  expect(cargoCounts(s).moving).toEqual({coal:2,wood:1});
  spill(s,'wood',3,home);
  expect(cargoCounts(s).loose).toEqual({wood:3});
  const env=makeEnvelope(s);
  env.game.drops![0].count=-1;
  expect(validateEnvelope(env).ok).toBe(false);
});

it('runs the mech and thermal plant on low-grade wood at the same energy value',()=>{
  const s=game(),t:BufferTile={...home,type:'thermal',stock:{},inbuf:{wood:1},outbuf:{}};
  s.tiles['24,70']=t;
  tick(s,1);
  expect(powerStats(s).supply).toBe(720);
  expect(t.fire?.mj).toBeCloseTo(2.4-.72);
  s.charge=0;s.inv.wood=1;
  expect(loadFuelChamber(s,'wood').ok).toBe(true);
  expect(burn(s,1,.15)).toBe(true);
  expect(s.core?.mj).toBeCloseTo(2.4-.15);
});
