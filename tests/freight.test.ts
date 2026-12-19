import {Vector3} from 'three';
import {orbitAt} from '../src/render3d/orbits';
import {expect,it} from 'vitest';
import {newGame,newMachine,remove,tick,serialize,loadFromJSON,powerStats} from '../src/game/sim';
import {configure,newTower,advanceFreight,fleetRate,launchMJ,localSeconds,deploy,scout,planetRoute,transferTower,specs} from '../src/game/freight';
import {makeEnvelope,validateEnvelope} from '../src/save/envelope';
import {relocate} from '../src/game/relocate';
import {installSorter} from '../src/game/logistics';
import {tripSeconds} from '../src/game/expedition';
import type {TowerTile} from '../src/game/types';
import {STEP} from '../src/game/rates';

function network(kind:TowerTile['type']='relay'){
  const s=newGame();
  s.kits={relay:2,tower:2};
  s.done=['fusion_propulsion','warp_engineering'];
  const a=s.tiles['10,80']=newTower(kind,10,80);
  const b=s.tiles['106,80']=newTower('tower',106,80);
  configure(a,0,'coal',specs[kind].capacity);
  configure(b,0,'coal',3000);
  a.bays[0].stock=3000;
  a.bays[0].local='supply';
  b.bays[0].local='demand';
  return {s,a,b};
}
for(const kind of ['tower','relay'] as const){
  it('honours full fleet limits, reserved stock and atomic saves on '+kind,()=>{
    const {s,a,b}=network(kind),spec=specs[kind];
    const count=kind==='tower'?25:50;
    s.inv={drone:80,freighter:15};
    expect(transferTower(s,'10,80','drone',true,true)).toBe(count);
    expect(transferTower(s,'10,80','freighter',true,true)).toBe(kind==='tower'?6:12);
    tick(s,STEP);
    expect(s.freight).toBeUndefined();
    a.energy=spec.mj;
    tick(s,1);
    expect(s.freight).toHaveLength(count);
    expect(a.energy).toBe(spec.mj-count*2);
    expect(transferTower(s,'10,80','drone',false,true)).toBe(0);
    expect(b.bays[0].incoming).toBe(50*count);
    expect(configure(b,0,'coal',10)).toBe(false);
    expect(configure(a,0,'stone',3000)).toBe(false);
    expect(remove(s,b.x,b.y).ok).toBe(false);
    expect(relocate(s,[a],1,0,true)).toBeTruthy();
    const env=makeEnvelope(s);
    expect(validateEnvelope(env).ok).toBe(true);
    const restored=loadFromJSON(serialize(s)).state!;
    const dst=restored.tiles['106,80'] as TowerTile;
    dst.bays[0].local='store';
    const sec=localSeconds(a,b);
    expect(sec).toBe(18);
    advanceFreight(restored,sec-.1);
    expect(dst.bays[0].stock).toBe(0);
    advanceFreight(restored,.11);
    expect(dst.bays[0]).toMatchObject({stock:count*50,incoming:0});
    expect(restored.freight).toHaveLength(0);
    s.freight![0].amount++;
    expect(validateEnvelope(makeEnvelope(s)).ok).toBe(false);
  });
  it('matches sustainable drone throughput at full charge power on '+kind,()=>{
    const {s,a,b}=network(kind);
    a.dock.drone=specs[kind].drone;
    s.galaxy!.systems[0].planets[0].windPercent=200;
    for(let x=0;x<20;x++)s.tiles[x+',78']={x,y:78,type:'wind'};
    const v=fleetRate(kind,'local',localSeconds(a,b));
    let sent=0;
    for(let i=0;i<240/STEP;i++){
      tick(s,STEP);
      if(i===60/STEP-1)sent=s.stats.delivered;
      a.bays[0].stock=3000;b.bays[0].stock=0;
    }
    expect(Math.abs((s.stats.delivered-sent)/3-v.rate)).toBeLessThanOrEqual(50);
  });
}
it('only charges with surplus, resumes from stored energy, and handles receipt from either end',()=>{
  const {s,a,b}=network('tower');
  s.galaxy!.systems[0].planets[0].windPercent=100;
  s.tiles['2,60']={type:'wind',x:2,y:60};
  s.tiles['3,60']=newMachine('smelter',3,60);
  for(const x of [9,26,43,60,77,94,106])s.tiles[x+',78']={type:'pylon',x,y:78};
  s.tiles['7,70']={type:'pylon',x:7,y:70};
  tick(s,10);
  expect(a.energy).toBeCloseTo(.6);
  expect(b.energy).toBeCloseTo(.6);
  expect(powerStats(s).eff).toBe(1);
  b.dock.drone=3;
  delete s.tiles['2,60'];
  tick(s,1);
  expect(s.freight).toBeUndefined();
  b.energy=3;
  tick(s,1);
  expect(s.freight).toHaveLength(1);
  expect(s.freight![0].owner).toBe('106,80');
  expect(b.energy).toBe(1);
  expect(localSeconds({...a,x:383},{...b,x:1})).toBe(3);
});
it('deploys a system tower and fetches a depleted final load without any warp cores',()=>{
  const {s,a}=network('tower');
  a.dock={freighter:1,rod:2};a.energy=120;
  s.done=['fusion_propulsion'];
  expect(deploy(s,0,1,'tower')).toBe('');
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
  expect(s.kits!.tower).toBe(1);
  const sec=planetRoute(s,0,1).seconds;
  advanceFreight(s,sec);
  const b=s.outposts!['@0,1'];
  configure(a,1,'stone',3000);
  configure(b,0,'stone',3000);
  b.bays[0].system='supply';b.bays[0].mine=true;
  s.galaxy!.systems[0].planets[1].resources.stone=12;
  advanceFreight(s,1);
  expect(s.freight).toBeUndefined();
  a.bays[1].system='demand';
  advanceFreight(s,1);
  expect(s.freight![0]).toMatchObject({range:'system',amount:12,total:sec});
  expect(a.energy).toBe(0);
  expect(a.dock.rod).toBe(0);
  advanceFreight(s,sec);
  expect(a.bays[1].stock).toBe(12);
  expect(s.galaxy!.systems[0].planets[1].resources.stone).toBe(0);
  expect(scout(s,1)).toBe(false);
});
it('exports, stores and returns interstellar goods with fresh fuel and both permissions',()=>{
  const {s,a}=network();
  a.energy=1200;a.dock={freighter:1,rod:4,warp:4};
  expect(deploy(s,1,0,'relay')).toBeTruthy();
  expect(scout(s,1)).toBe(true);
  const sec=Math.max(planetRoute(s,1,0).seconds,tripSeconds(s.galaxy!.systems[1]));
  advanceFreight(s,sec);
  expect(deploy(s,1,0,'relay')).toBe('');
  advanceFreight(s,sec);
  const remote=s.outposts!['@1,0'];
  configure(remote,0,'coal',600);
  remote.bays[0].inter='demand';
  a.bays[0].inter='supply';
  advanceFreight(s,1);
  expect(s.freight).toBeUndefined();
  a.dock.warp=4;
  advanceFreight(s,1);
  expect(remote.bays[0].incoming).toBe(600);
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
  advanceFreight(s,sec);
  expect(remote.bays[0].stock).toBe(600);
  remote.bays[0].inter='supply';
  a.bays[0].inter='demand';
  advanceFreight(s,1);
  advanceFreight(s,sec);
  expect(a.bays[0].stock).toBe(3000);
  expect(a.energy).toBe(1200-4*launchMJ.inter);
  expect(a.dock).toMatchObject({freighter:1,rod:0,warp:0});
});
it('uses the same physical orbits as the sky, and freezes the travel time at departure',()=>{
  const samples=new Set<string>(),periods=new Set<number>();
  for(let seed=1;seed<=24;seed++){
    const s=newGame(seed),systems=s.galaxy!.systems;
    const home=systems[0];
    const before=planetRoute(s,0,1);
    samples.add(before.distance.toFixed(6));
    periods.add(planetRoute(s,1,0).seconds);
    for(const time of [0,300,1200]){
      s.time=time;
      const origin=orbitAt(home.planets[0],s.time,new Vector3(),home);
      for(const [i,j] of [[0,1],[0,2],[0,3],[1,0],[2,1]]){
        const sys=systems[i];
        const dest=orbitAt(sys.planets[j],s.time,new Vector3(),sys).add(new Vector3().copy(sys.positionAU!));
        const route=planetRoute(s,i,j);
        expect(route.distance).toBeCloseTo(origin.distanceTo(dest),8);
        expect(route.seconds).toBe((i?20:8)+Math.ceil(2*route.distance/route.speed));
      }
    }
    expect(planetRoute(s,0,1).distance).not.toBeCloseTo(before.distance,6);
    s.time=0;
    expect(planetRoute(s,0,1)).toEqual(before);
    const t=s.tiles['10,80']=newTower('tower',10,80);
    s.done=['fusion_propulsion'];s.kits={tower:1};
    t.energy=100;t.dock={rod:1,freighter:1};
    expect(deploy(s,0,1,'tower')).toBe('');
    s.time=1200;
    advanceFreight(s,1);
    expect(s.deploying!.left).toBe(before.seconds-1);
  }
  expect(samples.size).toBe(24);
  expect(periods.size).toBeGreaterThan(5);
});

it('feeds tower stock through filtered sorters and refunds cargo on teardown',()=>{
  const {s,a}=network();
  s.tiles['11,80']={type:'belt',x:11,y:80,dir:1,items:[]};
    s.tiles['10,78']={type:'wind',x:10,y:78};
  s.kits!.sorter=1;
  s.inv={};a.bays[0].stock=2;a.dock.drone=1;a.bays[0].local='store';
  expect(installSorter(s,'10,80','11,80').ok).toBe(true);
  tick(s,STEP);
  expect(s.sorters![0].cargo?.id).toBe('coal');
  expect(remove(s,10,80).ok).toBe(true);
  expect(s.inv).toMatchObject({coal:2,drone:1});
});
