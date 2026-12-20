import { describe, expect, it } from 'vitest';
import { newGame, place, powerStats, setRecipe, upgradeIndustry } from '../src/game';
import { INDUSTRY_POWER, INDUSTRY_RATE } from '../src/game/data';

describe('industry equipment tiers', () => {
  it('uses legacy-compatible tier I defaults and increases power faster than throughput', () => {
    const s = newGame();
    expect(place(s,'miner',17,20).ok).toBe(true);
    const miner = Object.values(s.tiles).find(t => t.type === 'miner')!;
    if(miner.type!=='miner') throw new Error('expected miner');
    delete miner.tier;
    const before = powerStats(s).demand;
    s.done.push('industrial_2');
    s.inv.steel = 2; s.inv.circuit = 2; s.inv.coil = 1;
    expect(upgradeIndustry(s, miner).ok).toBe(true);
    expect(miner.tier).toBe(2);
    expect(INDUSTRY_POWER[2] / INDUSTRY_RATE[2]).toBeGreaterThan(INDUSTRY_POWER[1] / INDUSTRY_RATE[1]);
    expect(powerStats(s).demand).toBeGreaterThan(before);
  });

  it('requires the equipment tier for advanced recipes and enforces research and upgrade materials', () => {
    const s = newGame();
    expect(place(s,'smelter',20,20).ok).toBe(true);
    const smelter = Object.values(s.tiles).find(t => t.type === 'smelter')!;
    if(smelter.type!=='smelter') throw new Error('expected smelter');
    s.done.push('chemistry','industrial_2');
    expect(setRecipe(s, smelter.x, smelter.y, 'titanium').ok).toBe(false);
    s.done.pop();
    expect(upgradeIndustry(s, smelter).ok).toBe(false);
    s.done.push('industrial_2');
    s.inv.steel=0; s.inv.circuit=0; s.inv.coil=0;
    expect(upgradeIndustry(s, smelter).ok).toBe(false);
    s.inv.steel = 2; s.inv.circuit = 2; s.inv.coil = 1;
    s.done.push('forge_2');
    expect(upgradeIndustry(s, smelter).ok).toBe(false);
    s.inv.smelter_2=1;
    expect(upgradeIndustry(s, smelter).ok).toBe(true);
    expect(s.inv.smelter_2).toBe(0);
    expect(setRecipe(s, smelter.x, smelter.y, 'titanium').ok).toBe(true);
  });

  it('requires industrial III and its upgrade parts for the final equipment step', () => {
    const s = newGame();
    expect(place(s,'miner',17,20).ok).toBe(true);
    const miner = Object.values(s.tiles).find(t => t.type === 'miner')!;
    if(miner.type!=='miner') throw new Error('expected miner');
    s.done.push('industrial_2');
    s.inv.steel = 2; s.inv.circuit = 2; s.inv.coil = 1;
    expect(upgradeIndustry(s, miner).ok).toBe(true);
    expect(upgradeIndustry(s, miner).ok).toBe(false);
    s.done.push('industrial_3');
    s.inv.alloy = 2; s.inv.processor = 1; s.inv.diamond = 2;
    expect(upgradeIndustry(s, miner).ok).toBe(true);
    expect(miner.tier).toBe(3);
  });

  it('rejects stale sorter selections without upgrading the inspected building', () => {
    const s = newGame();
    expect(place(s, 'miner', 17, 20).ok).toBe(true);
    const miner = Object.values(s.tiles).find(t => t.type === 'miner')!;
    if (miner.type !== 'miner') throw new Error('expected miner');
    s.done.push('industrial_2');
    s.inv.steel = 2; s.inv.circuit = 2; s.inv.coil = 1;

    expect(upgradeIndustry(s, miner, 999).ok).toBe(false);
    expect(miner.tier).toBe(1);
    expect(s.inv.steel).toBe(2);
  });

  it('puts conveyor and sorter tiers on the construction logistics branch',()=>{
    const s=newGame();
    expect(place(s,'belt',22,20,{dir:1}).ok).toBe(true);
    const belt=Object.values(s.tiles).find(t=>t.type==='belt')!;
    s.done.push('industrial_2');
    s.inv.steel=4;s.inv.circuit=4;s.inv.coil=2;
    expect(upgradeIndustry(s,belt).reason).toContain('高速物流');
    s.done.push('logistics_2');s.inv.belt_2=1;
    expect(upgradeIndustry(s,belt).ok).toBe(true);
    expect(belt.tier).toBe(2);
  });
});
