import { describe, expect, it } from 'vitest';
import { generateGalaxy, newGame, loadFromJSON, serialize } from '../src/game/index.js';

describe('seeded galaxy generation', () => {
  it('keeps the same seed and settings deterministic', () => {
    const settings = { galaxySize: 'vast' as const, resourceMultiplier: 1.5, ecology: 'abundant' as const };
    expect(generateGalaxy(42, settings)).toEqual(generateGalaxy(42, settings));
    expect(generateGalaxy(42, settings)).not.toEqual(generateGalaxy(43, settings));
  });

  it('keeps the home system skeleton and places a remote black hole', () => {
    const galaxy = generateGalaxy(1234, { galaxySize: 'standard' });
    const home = galaxy.systems.find((system) => system.id === galaxy.homeSystemId)!;
    expect(home.starType).toBe('yellow');
    expect(home.planets.map((planet) => planet.type)).toEqual(['starter', 'lava', 'gas_giant', 'ice']);
    expect(galaxy.systems.filter((system) => system.starType === 'black_hole')).toHaveLength(1);
    const hole = galaxy.systems.find((system) => system.id === galaxy.blackHoleId)!;
    const holeDistance = Math.hypot(hole.position.x, hole.position.y, hole.position.z);
    expect(holeDistance).toBeGreaterThan(1750);
    expect(galaxy.systems.filter(system => system.id !== hole.id)
      .every(system => Math.hypot(system.position.x, system.position.y, system.position.z) < holeDistance)).toBe(true);
  });

  it('distributes seeded stars through three-dimensional space', () => {
    for (const size of ['compact','standard','vast'] as const) {
      for (const seed of [1, 42, 20261216, 2147483647]) {
        const galaxy = generateGalaxy(seed,{galaxySize:size});
        const stars = galaxy.systems.filter(system => system.id !== 'home');
        expect(stars.some(system=>system.position.x < -100)).toBe(true);
        expect(stars.some(system=>system.position.x > 100)).toBe(true);
        expect(stars.some(system=>system.position.y < -100)).toBe(true);
        expect(stars.some(system=>system.position.y > 100)).toBe(true);
        expect(stars.some(system=>system.position.z < -100)).toBe(true);
        expect(stars.some(system=>system.position.z > 100)).toBe(true);
      }
    }
  });

  it('gives ocean worlds coal and water resources', () => {
    const galaxy = generateGalaxy(20261216, { galaxySize: 'vast' });
    const ocean = galaxy.systems.flatMap((system) => system.planets).find((planet) => planet.type === 'ocean');
    expect(ocean).toBeDefined();
    expect(ocean!.resources.coal).toBeGreaterThan(0);
    expect(ocean!.resources.water).toBeUndefined();
    expect(ocean!.water).toBe(1);
  });

  it('migrates old saves without world or galaxy fields', () => {
    const old = JSON.parse(serialize(newGame(77))) as Record<string, unknown>;
    delete old.world;
    delete old.galaxy;
    const result = loadFromJSON(JSON.stringify(old));
    expect(result.ok).toBe(true);
    expect(result.state?.world?.galaxySize).toBe('standard');
    expect(result.state?.galaxy?.homeSystemId).toBe('home');
  });
});
