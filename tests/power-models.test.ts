import { describe, expect, it } from 'vitest';
import { lineMast, orbitalRelay } from '../src/render3d/powerModels';

function bounds(parts: ReturnType<typeof lineMast>) {
  return parts.map((geometry) => {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    return { height: box.max.y - box.min.y, width: box.max.x - box.min.x, depth: box.max.z - box.min.z };
  });
}

describe('power structure geometry', () => {
  it('builds a taller braced transmission pylon with the same centered footprint', () => {
    const pole = lineMast(false);
    const pylon = lineMast(true);
    const poleBounds = bounds(pole);
    const pylonBounds = bounds(pylon);

    expect(pylonBounds[0].height).toBeGreaterThan(poleBounds[0].height * 1.7);
    expect(pylonBounds[0].width).toBeLessThan(10);
    expect(pylonBounds[0].depth).toBeLessThan(10);
    expect(poleBounds[0].width).toBeLessThan(10);
    expect(poleBounds[0].depth).toBeLessThan(10);
    for (const geometry of [...pole, ...pylon]) {
      expect(geometry.attributes.position.count).toBeGreaterThan(0);
      expect([...geometry.attributes.position.array].every(Number.isFinite)).toBe(true);
      geometry.dispose();
    }
  });

  it('keeps the space relay clearly taller than ground power structures', () => {
    const relay = orbitalRelay();
    const relayBounds = bounds(relay);
    const poleHeight = bounds(lineMast(false))[0].height;
    expect(relayBounds[0].height).toBeGreaterThan(poleHeight * 2);
    for (const geometry of relay) {
      expect([...geometry.attributes.position.array].every(Number.isFinite)).toBe(true);
      geometry.dispose();
    }
  });
});
