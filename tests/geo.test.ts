import { describe, expect, it } from 'vitest';
import {
  LAT_SPAN_DEG, SPHERE_RADIUS, beltQuat, dirToTile, quatRotate,
  raySpherePick, sphericalLerp, tileBasis, tileDir, tilePoint, tileQuat,
} from '../src/geo/sphere.js';
import { MAP_H, MAP_W } from '../src/game/data.js';

type Vec3 = readonly [number, number, number];
type Quat = readonly [number, number, number, number];

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const length = (v: readonly number[]): number => Math.hypot(...v);
const expectVecClose = (actual: readonly number[], expected: readonly number[], epsilon = 1e-9): void => {
  expect(actual).toHaveLength(expected.length);
  for (let i = 0; i < expected.length; i++) expect(actual[i]).toBeCloseTo(expected[i]!, 9);
  expect(length(actual.map((value, i) => value - expected[i]!))).toBeLessThanOrEqual(epsilon);
};

describe('sphere geometry', () => {
  it('round trips tile-center directions, including all corners', () => {
    const samples = [
      [0, 0], [MAP_W - 1, 0], [0, MAP_H - 1], [MAP_W - 1, MAP_H - 1],
      [1, 1], [MAP_W - 2, MAP_H - 2], [22, 17], [8, 26], [40, 5],
      [32, 24], [10, 40], [50, 30], [20, 8], [60, 44], [3, 47], [63, 12],
    ] as const;
    for (const [x, y] of samples) expect(dirToTile(tileDir(x, y))).toEqual({ x, y });
  });

  it('points east toward increasing longitude', () => {
    const x = 12;
    const y = 16;
    const east = tileBasis(x, y).east;
    const step = tileDir(x + 1, y);
    expect(dot(east, [step[0] - tileDir(x, y)[0], step[1] - tileDir(x, y)[1], step[2] - tileDir(x, y)[2]])).toBeGreaterThan(0);
  });

  it('builds proper tile rotations with up and north aligned', () => {
    const samples = [[0, 0], [MAP_W - 1, 0], [0, MAP_H - 1], [MAP_W - 1, MAP_H - 1], [21, 17], [7, 25], [32, 24], [50, 45]] as const;
    for (const [x, y] of samples) {
      const basis = tileBasis(x, y);
      const q = tileQuat(x, y) as Quat;
      const up = quatRotate(q, [0, 1, 0]) as Vec3;
      const north = quatRotate(q, [0, 0, 1]) as Vec3;
      const east = quatRotate(q, [1, 0, 0]) as Vec3;
      expectVecClose(up, tileDir(x, y));
      expectVecClose(north, basis.north);
      expectVecClose(east, basis.east);
      expect(dot(east, cross(up, north))).toBeCloseTo(1, 9);
    }
  });

  it('rotates belt forward to north, east, south, and west', () => {
    const x = 14;
    const y = 18;
    const basis = tileBasis(x, y);
    const expected: Vec3[] = [basis.north, basis.east, basis.south, [-basis.east[0], -basis.east[1], -basis.east[2]]];
    for (let dir = 0; dir < 4; dir++) {
      const forward = quatRotate(beltQuat(x, y, dir), [0, 0, 1]);
      expectVecClose(forward, expected[dir]!);
    }
  });

  it('picks any texel over the whole sphere (including polar rows) with an analytic ray and rejects misses', () => {
    const samples = [[0, 0], [MAP_W - 1, 0], [0, MAP_H - 1], [MAP_W - 1, MAP_H - 1], [18, 12], [24, 18], [32, 47], [45, 2], [60, 40]] as const;
    for (const [x, y] of samples) {
      const dir = tileDir(x, y);
      const far = SPHERE_RADIUS + 80;
      expect(raySpherePick([dir[0] * far, dir[1] * far, dir[2] * far], [-dir[0] * 2, -dir[1] * 2, -dir[2] * 2])).toEqual({ x, y });
    }
    expect(raySpherePick([SPHERE_RADIUS+10, 0, 0], [1, 0, 0])).toBeNull();   // origin outside the planet, ray heading out: no hit
    expect(raySpherePick([0, SPHERE_RADIUS + 80, 0], [0, 1, 0])).toBeNull();   // above the north pole, looking away
    // the south pole is now a real place (x is arbitrary at the pole, y must be the bottom row).
    // raySpherePick intentionally keeps a single value for the pole so nearest-texel logic stays consistent:
    // the ray tests use a pole-adjacent row centre instead.
    const nearSouth = tileDir(10, MAP_H - 1);
    const farS = SPHERE_RADIUS + 80;
    const south = raySpherePick([nearSouth[0] * farS, nearSouth[1] * farS, nearSouth[2] * farS], [-nearSouth[0], -nearSouth[1], -nearSouth[2]]);
    expect(south).toEqual({ x: 10, y: MAP_H - 1 });
  });

  it('spherical interpolation stays on the planet surface', () => {
    const a = tilePoint(8, 16);
    const b = tilePoint(10, 16);
    const midpoint = sphericalLerp(a, b, 0.5);
    expect(length(midpoint)).toBeCloseTo(SPHERE_RADIUS, 9);
    expectVecClose(midpoint, sphericalLerp(b, a, 0.5));
  });

  it('uses the full-sphere grid: 384 columns x 192 rows with a 180° latitude span', () => {
    expect(MAP_H).toBe(192);
    expect(MAP_W).toBe(384);
    expect(LAT_SPAN_DEG).toBe(180);
    // equirect map: middle row centre sits on the equator, top row centre is near the north pole
    const eq = tileDir(10, MAP_H/2); expect(Math.abs(eq[1])).toBeLessThan(0.035);   // middle row borders the equator
    const np = tileDir(10, 0); expect(np[1]).toBeGreaterThan(0.99);
    const sp = tileDir(10, MAP_H - 1); expect(sp[1]).toBeLessThan(-0.99);
    // full longitude wrap: x=MAP_W wraps to x=0
    const a = tileDir(0, 12), b = tileDir(MAP_W - 1, 12);
    expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(0.15);
  });
});
