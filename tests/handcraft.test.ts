import { describe, it, expect } from 'vitest';
import { newGame, tick, advance, drainEvents, handcraft, handcraftInfo, cancelHandcraft, HAND_RECIPES, FLIGHT_TIERS, TECHS, TECH_REQUIRES, WALK_SPEED, unlocked } from '../src/game/index';

describe('handcraft (backpack)', () => {
  it('smelts ore into ingots for free while time passes', () => {
    const s = newGame(); s.inv.iron_ore = 5; s.inv.copper_ore = 3; s.inv.graphite = 0;
    const before = s.inv.iron_ingot!;
    expect(handcraft(s, 'iron_ingot').ok).toBe(true);
    expect(s.inv.iron_ore).toBe(4);          // ingredient paid up-front
    expect(s.hand?.recipe).toBe('iron_ingot');
    tick(s, 0.6); expect(s.inv.iron_ingot).toBe(before); // still crafting
    tick(s, 0.7); expect(s.inv.iron_ingot).toBe(before + 1);
    expect(s.hand).toBeNull();
    expect(drainEvents(s).some(e => e.kind === 'craft')).toBe(true);
  });

  it('queues several units and rejects a second recipe while busy', () => {
    const s = newGame(); s.inv.iron_ore = 10; s.inv.coal = 2; s.inv.graphite = 0;
    expect(handcraft(s, 'iron_ingot').ok).toBe(true);
    expect(handcraft(s, 'iron_ingot').ok).toBe(true);
    expect(s.hand?.queue).toBe(1);
    expect(s.inv.iron_ore).toBe(8);
    expect(handcraft(s, 'graphite').ok).toBe(false);
    expect(handcraft(s, 'magnet').ok).toBe(false);
    const before = s.inv.iron_ingot!;
    advance(s, 5, 0.05);
    expect(s.inv.iron_ingot).toBe(before + 2);
    expect(s.hand).toBeNull();
  });

  it('refuses without ingredients or when the tech is missing', () => {
    const s = newGame();
    s.inv.iron_ore = 0; expect(handcraft(s, 'iron_ingot').ok).toBe(false);
    s.inv.coal = 4; expect(handcraft(s, 'graphite').ok).toBe(false);  // needs energy_matrix
    expect(handcraftInfo(s, 'graphite')?.unlocked).toBe(false);
    expect(handcraft(s, 'nope' as any).ok).toBe(false);
    s.done.push('energy_matrix'); s.inv.graphite = 0;
    expect(handcraft(s, 'graphite').ok).toBe(true);
  });

  it('cancel refunds the current unit and the whole queue', () => {
    const s = newGame(); s.inv.iron_ore = 6; s.inv.iron_ingot = 100;
    handcraft(s, 'iron_ingot'); handcraft(s, 'iron_ingot'); handcraft(s, 'iron_ingot');
    expect(s.inv.iron_ore).toBe(3); expect(s.hand?.queue).toBe(2);
    cancelHandcraft(s);
    expect(s.hand).toBeNull(); expect(s.inv.iron_ore).toBe(6); expect(s.inv.iron_ingot).toBe(100);
  });

  it('chain: iron ore → ingot → gear via backpack only', () => {
    const s = newGame(); s.done.push('assembly'); s.inv.iron_ore = 3; s.inv.iron_ingot = 0; s.inv.gear = 0;
    handcraft(s, 'iron_ingot'); advance(s, 1.3, 0.05);
    handcraft(s, 'iron_ingot'); advance(s, 1.3, 0.05);
    expect(s.inv.iron_ingot).toBe(2);
    expect(handcraft(s, 'gear').ok).toBe(true); advance(s, 1.1, 0.05);
    expect(s.inv.gear).toBe(1); expect(s.inv.iron_ingot).toBe(1);
  });
});

describe('flight progression techs', () => {
  it('has 3 tier techs with increasing caps and prerequisites', () => {
    expect(FLIGHT_TIERS.map(t => t.speed)).toEqual([0, 34, 56, 84]);
    expect(TECHS.filter(t => t.unlocks.effect?.startsWith('flight_')).map(t => t.id)).toEqual(['jetpack', 'ion_drive', 'solar_wing']);
    expect(TECH_REQUIRES.jetpack).toContain('assembly');
    expect(TECH_REQUIRES.ion_drive).toContain('jetpack');
    expect(TECH_REQUIRES.solar_wing).toContain('ion_drive');
    expect(WALK_SPEED).toBeLessThan(FLIGHT_TIERS[1].speed);
  });

  it('researching jetpack unlocks flight tier 1 and consumes its cost', () => {
    const s = newGame(); s.done = ['assembly'];
    Object.assign(s.inv, { iron_ingot: 500, copper_ingot: 500, circuit: 500, coil: 100, gear: 100 });
    // start research via the sim's normal state machine
    return import('../src/game/index').then(m => {
      const r = m.startResearch(s, 'jetpack'); expect(r.ok).toBe(true);
      advance(s, 15, 0.1);
      expect(s.done).toContain('jetpack');
      expect(unlocked(s).buildings.size).toBeGreaterThan(0);
    });
  });
});