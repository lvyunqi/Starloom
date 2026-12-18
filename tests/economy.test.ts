import {describe,it,expect} from 'vitest';
import {newGame,getMap,newMachine,tick,unlocked,loadFromJSON,serialize} from '../src/game/sim';
import {expandWorld} from '../src/game/layout';
import {legacyMap} from '../src/game/mapgen';
import {harvest,extract} from '../src/game/mining';
import {reserves,initialStock,deposits} from '../src/game/deposits';
import {ITEMS,MAP_W,TECHS,RECIPES,TECH_REQUIRES,SAIL_GOAL} from '../src/game/data';
import {deliver,requirements,refuel,burn,advanceVoyage,dispatch,cargoLimit} from '../src/game/expedition';
import {makeEnvelope,validateEnvelope} from '../src/save/envelope';
import type {ItemId} from '../src/game/types';

function world(factor=1) {
  const s=newGame(20261216,{resourceMultiplier:factor});
  expandWorld(s,undefined,true);
  return s;
}
describe('finite deposits',()=>{
  it('grows connected seams across both hemispheres without isolated cells',()=>{
    for(const seed of [1,24680,20261216,2147483647]) {
      const sites=deposits(seed);
      const keys=new Map(sites.map(s=>[s.y*MAP_W+s.x,s.type]));
      expect(keys.size).toBeGreaterThan(900);
      for(const {x,y,type} of sites) {
        const k=y*MAP_W+x;
        expect([1,-1,MAP_W,-MAP_W].some(d=>keys.get(k+d)===type)).toBe(true);
      }
    }
  });
  it('keeps the remaining balance of an old outer-ring deposit',()=>{
    const s=world(),old=deposits(s.seed,1,true)[1],key=old.y*MAP_W+old.x;
    s.geology={spent:{[key]:old.amount-3}};
    delete s._map;
    const saved=loadFromJSON(serialize(s));
    if(!saved.ok||!saved.state) throw Error(saved.reason);
    const map=getMap(saved.state);
    expect(map.res[key]).toBe(old.type);
    expect(map.amounts![key]).toBe(3);
  });
  it('matches seed preview at every richness',()=>{
    for(const f of [.5,1,1.5,3]){
      const s=world(f),stock={...s.galaxy!.systems[0].planets[0].resources},m=getMap(s);
      expect(m.res.filter(Boolean).length).toBeGreaterThan(80);
      expect(m.resourceTotals).toEqual(stock);
      expect(stock).toEqual(initialStock(s.seed,f));
      expect(legacyMap(s.seed).res.filter(Boolean).length).toBeGreaterThan(2800);
    }
  });
  it('debits one site and the planet together without respawning on load',()=>{
    const s=world(),m=getMap(s),t={x:29,y:69},key=t.y*MAP_W+t.x;
    const n=m.amounts![key],before=m.resourceTotals!.iron_ore!;
    for(let i=0;i<n;i++) extract(s,m,t,'iron_ore');
    expect(extract(s,m,t,'iron_ore')).toBe(false);
    expect(harvest(m,t).depleted).toBe(true);
    expect(s.galaxy!.systems[0].planets[0].resources.iron_ore).toBe(before-n);
    const result=loadFromJSON(serialize(s));
    if(!result.ok||!result.state) throw Error(result.reason);
    expect(getMap(result.state).amounts![key]).toBe(0);
    expect(getMap(result.state).resourceTotals).toEqual(m.resourceTotals);
  });
  it('retains legacy ore under the miner but discards unused fields',()=>{
    const s=world(),old=legacyMap(s.seed);
    delete s.geology;
    const i=old.res.findIndex(Boolean), t=newMachine('miner',i%MAP_W,Math.floor(i/MAP_W));
    s.tiles[t.x+','+t.y]=t;
    expect(harvest(getMap(s),t).ore).toBe(old.res[i]);
    expect(getMap(s).patches.length).toBeGreaterThan(80);
  });
  it('never mines when unpowered or blocked',()=>{
    const s=world(),m=getMap(s),t=newMachine('miner',29,69);
    s.tiles['29,69']=t;
    tick(s,3);
    expect(s.geology!.spent).toEqual({});
    s.tiles['40,70']={type:'wind',x:40,y:70};
    t.outbuf.iron_ore=16;
    tick(s,3);
    expect(s.geology!.spent).toEqual({});
    t.outbuf={};
    tick(s,1);
    expect(m.amounts![69*MAP_W+29]).toBeDefined();
    expect(s.geology!.spent[69*MAP_W+29]).toBe(1);
  });
});
describe('energy and voyages',()=>{
  it('burns, clamps and refuses to refuel a full battery',()=>{
    const s=world();
    s.done.push("jetpack");
    expect(burn(s,10,true)).toBe(true);
    expect(s.charge).toBe(30);
    expect(burn(s,31,false)).toBe(false);
    s.done=[];
    s.inv.rod=2;
    expect(refuel(s,'rod')).toBe(true);
    expect(refuel(s,'rod')).toBe(false);
    expect(s.inv.rod).toBe(1);
  });
  it('charges for both warp legs, reserves stock and waits for free slots',()=>{
    const s=world(),p=s.galaxy!.systems[1].planets[0],n=p.resources.oil!;
    s.inv={rod:1,warp:2,stone:3500};
    expect(dispatch(s,1,0,'oil')).toBe(false);
    s.done=['fusion'];
    expect(dispatch(s,1,0,'oil')).toBe(false);
    s.done.push('curvature');
    expect(dispatch(s,1,0,'oil')).toBe(false);
    s.visitedSystems=[s.galaxy!.systems[1].id];
    expect(dispatch(s,1,0,'oil')).toBe(true);
    expect(dispatch(s,1,0,'oil')).toBe(false);
    expect(p.resources.oil).toBe(n-cargoLimit);
    expect(s.inv.warp).toBe(0);
    expect(s.inv.rod).toBe(0);
    advanceVoyage(s,500);
    expect(s.voyage?.left).toBe(0);
    expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
    s.inv.stone=0;
    advanceVoyage(s,1);
    expect(s.inv.oil).toBe(cargoLimit);
    expect(s.voyage).toBeUndefined();
    const bill=requirements({rod:1,warp:2});
    expect(bill.totals.lens).toBe(2);
    expect(Object.values(bill.raw).reduce((a,b)=>a+b,0)).toBeLessThan(cargoLimit);
  });
  it('limits local trips to available reserves and persists depletion',()=>{
    const s=world(),p=s.galaxy!.systems[0].planets[1];
    p.resources.stone=12;s.done=['fusion'];s.inv.rod=2;
    expect(dispatch(s,0,1,'stone')).toBe(true);
    tick(s,20);
    expect(s.inv.stone).toBe(12);
    expect(dispatch(s,0,1,'stone')).toBe(false);
  });
});
describe('stellar engineering',()=>{
  it('can produce each research payment before unlocking its recipes',()=>{
    const s=world();
    const have=new Set(Object.keys(reserves));
    function learn(){
      for(let n=0;n<52;n++) for(const id of unlocked(s).recipes){
        const r=RECIPES[id];
        if(Object.keys(r.in).every(k=>have.has(k))) Object.keys(r.out).forEach(k=>have.add(k));
      }
    }
    for(const t of TECHS){
      learn();
      expect(TECH_REQUIRES[t.id].every(id=>s.done.includes(id)),t.name).toBe(true);
      for(const id of Object.keys(t.cost)) expect(have.has(id),t.name+' '+id).toBe(true);
      s.done.push(t.id);
    }
    learn();
    expect(unlocked(s).recipes.size).toBe(60);
    for(const id of Object.keys(ITEMS)) expect(have.has(id),id).toBe(true);
    const bill=requirements({solar_sail:100,rocket:40,panel:240});
    expect(bill.totals).toMatchObject({solar_sail:580,truss:320,cell:480,radiator:80});
    expect(bill.raw).toEqual({iron_ore:8420,copper_ore:3460,stone:12320,coal:9800,oil:8720,titanium_ore:4000,water:2440});
    expect(bill.times).toEqual({smelter:71336,assembler:41576,lab:0});
    for(const [k,v] of Object.entries(bill.raw)) if(k!=='water') expect(initialStock(123,1)[k as ItemId]).toBeGreaterThan(v);
    expect(requirements({panel:0}).raw).toEqual({});
  });
  it('requires 100 sails, then one rocket per six panels and caps delivery',()=>{
    const s=world();
    s.inv={panel:250,rocket:1};
    s.done=['orbital'];
    expect(deliver(s)).toBe(0);
    s.dyson.sails=SAIL_GOAL;
    expect(deliver(s)).toBe(7);
    expect(deliver(s)).toBe(0);
    expect(s.inv.panel).toBe(244);
    s.inv.rocket=40;deliver(s);
    expect(s.project).toEqual({rockets:40,panels:240});
    expect(s.inv).toEqual({panel:10,rocket:1});
    s.project!.panels++;
    expect(validateEnvelope(makeEnvelope(s)).ok).toBe(false);
  });
});
