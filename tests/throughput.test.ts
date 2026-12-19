import {describe,it,expect} from 'vitest';
import {newGame,newMachine,tick,powerStats,serialize,loadFromJSON} from '../src/game/sim';
import {BUILDINGS,INDUSTRY_RATE,RECIPES,TECHS,SAIL_GOAL} from '../src/game/data';
import type {ItemId,RecipeId,MachineTile,GameState} from '../src/game/types';
import {tiers,STEP,logisticsRates,recipeRate,PAD_TIME,capacityMJ,chargeEfficiency} from '../src/game/rates';
import {newTower,configure} from '../src/game/freight';
import {installSorter} from '../src/game/logistics';
import {requirements} from '../src/game/expedition';

function power(s:GameState){
  s.galaxy!.systems[0].planets[0].windPercent=200;
  for(let i=0;i<10;i++)s.tiles[i+',60']={type:'wind',x:i,y:60};
}
describe('rated throughput at the game tick rate',()=>{
  for(const tier of tiers){
    it('checks clear belt and sorter capacity at tier '+tier,()=>{
      const s=newGame();
      const source=s.tiles['10,10']={type:'storage' as const,x:10,y:10,pulse:0,slots:{iron_ore:2200},capacity:24};
      for(let i=12;i<=18;i++)s.tiles[i+',10']={type:'belt',x:i,y:10,tier,dir:1,items:[]};
      const target=s.tiles['20,10']={type:'storage' as const,x:20,y:10,pulse:0,slots:{iron_ore:0},capacity:24};
      const machine=s.tiles['10,15']=newMachine('smelter',10,15,'smelt_iron');
      s.tiles['10,18']={type:'wind',x:10,y:18};
      const tower=s.tiles['11,15']=newTower('tower',11,15);
      configure(tower,0,'iron_ingot',3000);
      expect(installSorter(s,'10,15','11,15').ok).toBe(true);
      s.sorters![0].tier=tier;
      let belt=0,arm=0;
      for(let i=0;i<70/STEP;i++){
        machine.outbuf.iron_ingot=10;
        tick(s,STEP);
        if(i===10/STEP-1){belt=target.slots.iron_ore;arm=tower.bays[0].stock;}
      }
      expect(source.slots.iron_ore).toBeLessThan(2200);
      const rates=logisticsRates(tier);
      expect(Math.abs(tower.bays[0].stock-arm-rates.sorter)).toBeLessThanOrEqual(1);
      expect(Math.abs(target.slots.iron_ore-belt-rates.belt)).toBeLessThanOrEqual(1);
    });
    it('runs a minute of powered launches at tier '+tier,()=>{
      const s=newGame();power(s);
      s.dyson.sails=SAIL_GOAL;
      const pad=s.tiles['10,60']=newMachine('launchpad',10,60);
      pad.tier=tier;
      for(let i=0;i<60/STEP;i++){
        pad.inbuf={rocket:1,panel:6};
        tick(s,STEP);
      }
      expect((s.project?.rockets??0)+s.rocketsInFlight!.length).toBe(Math.floor(60/PAD_TIME*INDUSTRY_RATE[tier]));
      const restored=loadFromJSON(serialize(s)).state!;
      const copy=restored.tiles['10,60'] as MachineTile;
      copy.inbuf={};tick(restored,30);
      expect(restored.project!.rockets*6).toBe(restored.project!.panels);
    });
    it('conserves battery energy at tier '+tier+' even after changing grid load',()=>{
      const s=newGame();power(s);
      const hub=s.tiles['12,60']=newMachine('exchange',12,60,'battery_charge');
      hub.tier=tier;hub.inbuf.battery_pack=1;
      const r=recipeRate('battery_charge',tier);
      expect(r.energyMJ*chargeEfficiency).toBeCloseTo(capacityMJ);
      tick(s,r.seconds-.1);expect(hub.outbuf.battery_charge).toBeUndefined();
      tick(s,.11);expect(hub.outbuf.battery_charge).toBe(1);
      hub.outbuf={};hub.recipe='discharge';hub.progress=0;hub.inbuf={battery_charge:1};
      tick(s,3);expect(hub.inbuf.battery_charge).toBe(1);
      for(let i=0;i<10;i++)delete s.tiles[i+',60'];
      s.tiles['11,60']=newMachine('smelter',11,60,'smelt_iron');
      expect(powerStats(s).supply).toBe(180);
      tick(s,100);
      expect(hub.progress).toBeCloseTo(.06);
      expect(hub.inbuf.battery_charge).toBe(0);
      tick(s,1600);
      expect(hub.outbuf.battery_pack).toBe(1);
      expect(powerStats(s).supply).toBe(0);
    });
  }
  it('verifies every recipe and construction cost',()=>{
    const all=new Set(TECHS.flatMap(t=>t.unlocks.recipes??[]));
    for(const [key,r] of Object.entries(RECIPES)){
      const id=key as RecipeId;
      expect(all.has(id)||id.startsWith('smelt_'),id).toBe(true);
      for(const t of tiers){
        const rate=recipeRate(id,t);
        if(!rate.allowed)continue;
        expect(rate.feeds+rate.exits).toBeLessThanOrEqual(12);
        expect(rate.perMinute*rate.seconds).toBeCloseTo(60);
        for(const [item,n] of Object.entries(r.out))
          expect(rate.output[item as ItemId]).toBeCloseTo(n*rate.perMinute);
      }
    }
    for(const b of Object.values(BUILDINGS))
      expect(Object.values(requirements(b.cost).raw).every(n=>n>0&&Number.isSafeInteger(n)),b.name).toBe(true);
  });
});
