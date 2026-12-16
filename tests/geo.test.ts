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
    const samples = [[0, 0], [43, 0], [0, 33], [43, 33], [21, 17], [7, 25]] as const;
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

  it('picks tile centers with an analytic ray and rejects misses and polar hits', () => {
    const samples = [[0, 0], [43, 0], [0, 33], [43, 33], [18, 12], [24, 18]] as const;
    for (const [x, y] of samples) {
      const dir = tileDir(x, y);
      expect(raySpherePick([dir[0] * 300, dir[1] * 300, dir[2] * 300], [-dir[0] * 2, -dir[1] * 2, -dir[2] * 2])).toEqual({ x, y });
    }
    expect(raySpherePick([300, 300, 300], [1, 0, 0])).toBeNull();
    expect(raySpherePick([0, 300, 0], [0, -1, 0])).toBeNull();
  });

  it('spherical interpolation stays on the planet surface', () => {
    const a = tilePoint(8, 16);
    const b = tilePoint(10, 16);
    const midpoint = sphericalLerp(a, b, 0.5);
    expect(length(midpoint)).toBeCloseTo(SPHERE_RADIUS, 9);
    expectVecClose(midpoint, sphericalLerp(b, a, 0.5));
  });

  it('uses the configured latitude span for the 34 simulation rows', () => {
    expect(MAP_H).toBe(34);
    expect(MAP_W).toBe(44);
    expect(LAT_SPAN_DEG).toBe(96);
  });
});
