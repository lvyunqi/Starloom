import { describe, expect, it } from 'vitest';
import { generateGalaxy } from '../src/game/galaxy';
import { newGame } from '../src/game/sim';
import { chargeBatteries, dischargeBatteries, BATTERY_CAPACITY_MJ } from '../src/game/energy';
import { drainLiquid, makeLiquidTank, transferLiquid } from '../src/game/liquids';

describe('cosmology and portable utilities', () => {
  it('keeps the home system authored while remote worlds vary by type', () => {
    const galaxy = generateGalaxy(20261218, { galaxySize: 'vast', resourceMultiplier: 1, ecology: 'varied' });
    expect(galaxy.systems[0].planets.map(p => p.type)).toEqual(['starter', 'lava', 'gas_giant', 'ice']);
    const gas = galaxy.systems.flatMap(s => s.planets).find(p => p.type === 'gas_giant');
    const rocky = galaxy.systems.flatMap(s => s.planets).find(p => ['forest', 'desert', 'barren', 'ice'].includes(p.type));
    expect(gas?.radius).toBeGreaterThan(rocky?.radius ?? 0);
    expect(galaxy.systems.slice(1).every(s => s.positionAU && Number.isFinite(s.positionAU.x))).toBe(true);
  });

  it('moves portable cells between empty and full inventory states', () => {
    const state = newGame();
    state.inv.battery_pack = 3;
    expect(chargeBatteries(state, 2, 450).charged).toBe(0);
    expect(chargeBatteries(state, 2250, 450).charged).toBe(3);
    expect(state.inv.battery_charge).toBe(3);
    expect(dischargeBatteries(state, 2).energyMJ).toBe(2 * BATTERY_CAPACITY_MJ);
    expect(state.inv.battery_pack).toBe(2);
  });

  it('allows one fluid per tank and clears its type when empty', () => {
    const tank = makeLiquidTank(100);
    expect(transferLiquid(tank, 'water', 70)).toBe(70);
    expect(transferLiquid(tank, 'hydrogen', 10)).toBe(0);
    expect(drainLiquid(tank, 70)).toBe(70);
    expect(tank.fluid).toBeNull();
  });
});
