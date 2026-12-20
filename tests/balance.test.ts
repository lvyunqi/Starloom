import {expect,it} from 'vitest';
import {newGame,newMachine,setRecipe,tick} from '../src/game/sim';
import {campaign,shell,planLine,addOrder} from '../src/game/balance';
import {ITEMS,TECHS,RECIPES,INDUSTRY_RECIPE_TIER,INDUSTRY_UPGRADE_COST} from '../src/game/data';
import {recipeRate,tiers,STEP,logisticsRates} from '../src/game/rates';
import {equipment} from '../src/game/inventory';
import {fuelMJ,requirements} from '../src/game/expedition';
import type {ItemId,RecipeId,Inventory} from '../src/game/types';

it('runs every allowed process and rejects every under-tier process at 30 Hz',()=>{
  for(const t of tiers){
    const s=newGame();
    s.done=TECHS.map(k=>k.id);
    s.galaxy!.systems[0].planets[0].windPercent=200;
    for(let x=1;x<=10;x++)s.tiles[x+',60']={type:'wind',x,y:60};
    for(const id of Object.keys(RECIPES) as RecipeId[]){
      const r=RECIPES[id],rate=recipeRate(id,t);
      const m=s.tiles['12,60']=newMachine(r.building,12,60);
      m.tier=t;
      expect(setRecipe(s,12,60,id).ok,id).toBe(rate.allowed);
      if(!rate.allowed)continue;
      m.inbuf={...r.in};
      if(id==='discharge'){
        s.tiles['9,62']={type:'pole',x:9,y:62};
        for(let x=1;x<=10;x++)s.tiles[x+',60']=newMachine('launchpad',x,60);
      }
      const steps=Math.ceil(rate.seconds/STEP-1e-9);
      for(let i=1;i<steps;i++)tick(s,STEP);
      expect(m.outbuf,id).toEqual({});
      tick(s,STEP);
      expect(m.outbuf,id+' '+t).toEqual(r.out);
      expect(Object.values(m.inbuf).every(n=>n===0)).toBe(true);
      if(id==='discharge'){
        for(let x=1;x<=10;x++)s.tiles[x+',60']={type:'wind',x,y:60};
      }
    }
  }
});

it('assigns every item a consumer and a source, with no unused parts',()=>{
  const uses=new Set<string>(['rocket','panel','solar_sail','warp','rod','fission_cell','boost_cell','drone','freighter',...Object.keys(fuelMJ)]);
  for(const k of Object.keys(equipment))uses.add('kit_'+k);
  for(const k of ['belt','sorter','assembler','smelter'])for(const grade of [2,3])uses.add(k+'_'+grade);
  const sources=new Set(['iron_ore','copper_ore','stone','oil','coal','wood','water','lodestone','prism_ore','titanium_ore']);
  for(const bag of [...TECHS.map(t=>t.cost),...Object.values(equipment).map(b=>b.cost),...Object.values(INDUSTRY_UPGRADE_COST),...Object.values(RECIPES).map(r=>r.in)]){
    for(const key of Object.keys(bag))uses.add(key);
  }
  for(const r of Object.values(RECIPES))for(const key of Object.keys(r.out))sources.add(key);
  expect([...uses].sort()).toEqual(Object.keys(ITEMS).sort());
  expect([...sources].sort()).toEqual(Object.keys(ITEMS).sort());
});

function verify(order:Inventory){
  const bill=requirements(order);
  const stock=addOrder({...bill.raw},order,-1);
  for(const [id,n] of Object.entries(bill.batches)){
    const r=RECIPES[id as RecipeId];
    addOrder(stock,r.in,-n);addOrder(stock,r.out,n);
  }
  for(const [key,v] of Object.entries(stock))expect(v,key).toBeGreaterThanOrEqual(0);
  expect(stock.naphtha).toEqual(bill.excess.naphtha);
  expect(stock.hydrogen).toEqual(bill.excess.hydrogen);
  return bill;
}

it('balances net material flows for every item, mixed oil loads, and the complete campaign',()=>{
  for(const k of Object.keys(ITEMS))verify({[k]:17});
  for(let n=0;n<50;n++)verify({hydrogen:n,naphtha:50-n});
  const c=campaign();
  expect(c.fuel).toEqual({warp:14,rod:7});
  expect(c.bill.raw).toMatchObject({lodestone:380,prism_ore:972});
  expect(c.bill.totals.warp).toBe(18);
  verify(c.order);
  for(const t of tiers){
    const plan=planLine(shell,40,t);
    expect(plan.counts.launchpad).toBe(1);
    expect(plan.counts.solar!*600).toBeGreaterThanOrEqual(plan.power);
    for(const r of plan.rows){
      expect(r.tier).toBeGreaterThanOrEqual(INDUSTRY_RECIPE_TIER[r.id]??1);
      expect(r.machines*2400).toBeGreaterThanOrEqual(r.seconds-1e-8);
      expect((r.machines-1)*2400).toBeLessThan(r.seconds);
    }
    for(const feed of plan.feeds)expect(feed.belts*logisticsRates(t).belt).toBeGreaterThanOrEqual(feed.perMinute);
    const total=verify(campaign(plan.cost).order);
    expect(total.raw.lodestone).toBe(380);
  }
});

it('can afford the critical path before using any rare mineral',()=>{
  const order:Inventory=addOrder({warp:8,rod:4},campaign().fleet);
  for(const t of TECHS){
    if(t.id==='rare_materials')break;
    addOrder(order,t.cost);
  }
  const bill=verify(order);
  expect(bill.raw.lodestone).toBeUndefined();
  expect(bill.raw.prism_ore).toBeUndefined();
  for(let seed=0;seed<50;seed++){
    const stock=newGame(seed,{resourceMultiplier:.25}).galaxy!.systems[0].planets[0].resources;
    for(const [k,n] of Object.entries(bill.raw))if(k!=='water')expect(stock[k as ItemId],k+' '+seed).toBeGreaterThanOrEqual(n);
  }
});
