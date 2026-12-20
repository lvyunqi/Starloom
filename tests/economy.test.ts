import {describe,it,expect} from 'vitest';
import {newGame,getMap,newMachine,tick,unlocked,loadFromJSON,serialize} from '../src/game/sim';
import {expandWorld} from '../src/game/layout';
import {legacyMap} from '../src/game/mapgen';
import {harvest,extract} from '../src/game/mining';
import {reserves,initialStock,deposits} from '../src/game/deposits';
import {ITEMS,MAP_W,TECHS,RECIPES,TECH_REQUIRES,SAIL_GOAL} from '../src/game/data';
import {deliver,requirements,refuel,burn} from '../src/game/expedition';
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
    s.tiles['31,69']={type:'wind',x:31,y:69};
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
    s.inv.boost_cell=1;
    s.burstCell='boost_cell';s.burstCount=1;s.inv.boost_cell=0;
    expect(burn(s,10,3,true)).toBe(true);
    expect(s.charge).toBe(30);
    expect(burn(s,31,1)).toBe(false);
    s.done=[];
    s.inv.rod=2;
    expect(refuel(s,'rod')).toBe(true);
    expect(refuel(s,'rod')).toBe(false);
    expect(s.inv.rod).toBe(1);
  });
  it('budgets the two warp legs and fusion fuel',()=>{
    const bill=requirements({rod:1,warp:2});
    expect(bill.totals.lens).toBe(2);
    expect(Object.values(bill.raw).reduce((a,b)=>a+b,0)).toBeLessThan(600);
  });
});
describe('stellar engineering',()=>{
  it('can produce each research payment before unlocking its recipes',()=>{
    const s=world();
    const have=new Set([...Object.keys(reserves),'wood']);
    function learn(){
      for(let n=0;n<52;n++) for(const id of unlocked(s).recipes){
        if(s.done.includes('warp_engineering')&&have.has('warp')&&have.has('rod')){
          have.add('lodestone');have.add('prism_ore');
        }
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
    expect(unlocked(s).recipes.size).toBe(109);
    for(const id of Object.keys(ITEMS)) expect(have.has(id),id).toBe(true);
    const bill=requirements({solar_sail:100,rocket:40,panel:240});
    expect(bill.totals).toMatchObject({solar_sail:580,truss:320,cell:480,radiator:80});
    expect(bill.raw).toEqual({iron_ore:7320,copper_ore:3780,stone:10240,coal:10340,oil:2612,titanium_ore:4160,water:5250,lodestone:320,prism_ore:960});
    expect(bill.times).toEqual({exchange:0,smelter:53652,assembler:24856,lab:0,refinery:5224,chemical:28535,separator:640});
    expect(bill).toMatchObject({refine:973,treat:333,split:0,excess:{hydrogen:0,naphtha:0}});
    expect(bill.totals).toMatchObject({sulfuric:2850,graphene:2420,hydrogen:640,flux_core:80,spectral:480});
    for(const [k,v] of Object.entries(bill.raw)) if(!['water','lodestone','prism_ore'].includes(k)) expect(initialStock(123,1)[k as ItemId]).toBeGreaterThan(v);
    expect(requirements({panel:0}).raw).toEqual({});
  });
  it('requires 100 sails, then one rocket per six panels and caps delivery',()=>{
    const s=world();
    s.inv={panel:250,rocket:1};
    s.done=['orbital','launch_vehicle'];
    const pad=s.tiles['20,70']=newMachine('launchpad',20,70);
    s.galaxy!.systems[0].planets[0].windPercent=200;
    for(const x of [22,23,24,25])s.tiles[x+',70']={type:'wind',x,y:70};
    expect(deliver(s)).toBe(0);
    s.dyson.sails=SAIL_GOAL;
    expect(deliver(s)).toBe(1);
    expect(deliver(s)).toBe(0);
    expect(s.inv.panel).toBe(244);
    tick(s,12);
    expect(s.project).toBeUndefined();
    expect(s.rocketsInFlight).toHaveLength(1);
    expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
    s.inv.rocket=40;
    for(let n=0;n<39;n++){deliver(s);tick(s,12);}
    expect(pad.inbuf.panel).toBe(0);
    expect(s.project!.rockets).toBeLessThan(40);
    tick(s,30);
    expect(s.project).toEqual({rockets:40,panels:240});
    expect(s.inv).toEqual({panel:10,rocket:1});
    s.project!.panels++;
    expect(validateEnvelope(makeEnvelope(s)).ok).toBe(false);
  });
});
