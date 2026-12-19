// Planet geometry math for Starloom. Pure functions, no three.js import.
// Right-handed, +Y = north pole. Longitude goes around Y. A texel/grid x increases with longitude
// ONLY for raw sphere functions; the renderer mirrors x so that "east" is on the screen-right.
import { MAP_H, MAP_W } from '../game/data.js';

// Larger playable globe. Tile angular coordinates stay unchanged, so old
// saves keep their positions while the world gains room for denser fields.
export const SPHERE_RADIUS = MAP_W * 2;
export const LAT_SPAN_DEG = 180;   // whole sphere: rows span -90..+90 degrees latitude

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type TileCoordinate = { x: number; y: number };
export type TileBasis = { up: Vec3; east: Vec3; south: Vec3; north: Vec3 };

const DEG_TO_RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;
const NORTH_POLE: Vec3 = [0, 1, 0];

function normalize3(v: readonly number[]): Vec3 {
  const length = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
  if (length === 0 || !Number.isFinite(length)) return [0, 0, 0];
  return [(v[0] ?? 0) / length, (v[1] ?? 0) / length, (v[2] ?? 0) / length];
}
function cross(a: readonly number[], b: readonly number[]): Vec3 {
  return [
    (a[1] ?? 0) * (b[2] ?? 0) - (a[2] ?? 0) * (b[1] ?? 0),
    (a[2] ?? 0) * (b[0] ?? 0) - (a[0] ?? 0) * (b[2] ?? 0),
    (a[0] ?? 0) * (b[1] ?? 0) - (a[1] ?? 0) * (b[0] ?? 0),
  ];
}
function dot(a: readonly number[], b: readonly number[]): number {
  return (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);
}

/** Unit direction from the planet center to the center of texel (x, y) on the equirectangular map.
 *  A texel is a longitude/latitude band of the image: y=0 is the north pole row, v=0.5 is the equator. */
export function tileDir(x: number, y: number): Vec3 {
  const lon = ((x + 0.5) / MAP_W) * TWO_PI;
  const lat = Math.PI * 0.5 - ((y + 0.5) / MAP_H) * Math.PI;   // y=0 -> nearly +90°, y=H-1 -> nearly -90°
  const cosLat = Math.cos(lat);
  return [cosLat * Math.cos(lon), Math.sin(lat), cosLat * Math.sin(lon)];
}

export function tilePoint(x: number, y: number, altitude = 0): Vec3 {
  const d = tileDir(x, y);
  return [d[0] * (SPHERE_RADIUS + altitude), d[1] * (SPHERE_RADIUS + altitude), d[2] * (SPHERE_RADIUS + altitude)];
}

/** Orthonormal frame at texel center. Near the poles fall back to a fixed tangent to avoid NaN. */
export function tileBasis(x: number, y: number): TileBasis {
  const up = tileDir(x, y);
  let east = cross(up, NORTH_POLE);
  if (Math.hypot(east[0], east[1], east[2]) < 1e-4) east = [1, 0, 0]; // poles
  east = normalize3(east);
  const south = normalize3(cross(up, east));
  const north: Vec3 = [-south[0], -south[1], -south[2]];
  return { up, east, south, north };
}

export function multiplyQuat(a: readonly number[], b: readonly number[]): Quat {
  const ax = a[0] ?? 0, ay = a[1] ?? 0, az = a[2] ?? 0, aw = a[3] ?? 1;
  const bx = b[0] ?? 0, by = b[1] ?? 0, bz = b[2] ?? 0, bw = b[3] ?? 1;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}
export function quatRotate(q: readonly number[], v: readonly number[]): Vec3 {
  const qx = q[0] ?? 0, qy = q[1] ?? 0, qz = q[2] ?? 0, qw = q[3] ?? 1;
  const vx = v[0] ?? 0, vy = v[1] ?? 0, vz = v[2] ?? 0;
  const ix = qw * vx + qy * vz - qz * vy;
  const iy = qw * vy + qz * vx - qx * vz;
  const iz = qw * vz + qx * vy - qy * vx;
  const iw = -qx * vx - qy * vy - qz * vz;
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
}

/** Proper rotation: local +X = east, +Y = up, +Z = north. */
export function tileQuat(x: number, y: number): Quat {
  const { east, up, north } = tileBasis(x, y);
  const m00 = east[0], m01 = up[0], m02 = north[0];
  const m10 = east[1], m11 = up[1], m12 = north[1];
  const m20 = east[2], m21 = up[2], m22 = north[2];
  const trace = m00 + m11 + m22;
  let qx: number, qy: number, qz: number, qw: number;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2; qw = 0.25 * s; qx = (m21 - m12) / s; qy = (m02 - m20) / s; qz = (m10 - m01) / s;
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2; qw = (m21 - m12) / s; qx = 0.25 * s; qy = (m01 + m10) / s; qz = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2; qw = (m02 - m20) / s; qx = (m01 + m10) / s; qy = 0.25 * s; qz = (m12 + m21) / s;
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2; qw = (m10 - m01) / s; qx = (m02 + m20) / s; qy = (m12 + m21) / s; qz = 0.25 * s;
  }
  const norm = Math.hypot(qx, qy, qz, qw) || 1;
  return [qx / norm, qy / norm, qz / norm, qw / norm];
}

/** Rotation whose local +Z points along grid direction dir (0=north,1=east,2=south,3=west). */
export function beltQuat(x: number, y: number, dir: number): Quat {
  const angle = dir * Math.PI / 2;
  const localYRotation: Quat = [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];
  const result = multiplyQuat(tileQuat(x, y), localYRotation);
  const norm = Math.hypot(result[0], result[1], result[2], result[3]) || 1;
  return [result[0] / norm, result[1] / norm, result[2] / norm, result[3] / norm];
}

/** Point/direction on the sphere → fractional texel coordinates (lon fraction 0..1, lat fraction 0..1 top-down). */
export function dirToUV(px: number, py: number, pz: number): { u: number; v: number } {
  const len = Math.hypot(px, py, pz);
  const nx = px / len, ny = py / len, nz = pz / len;
  let lon = Math.atan2(nz, nx); if (lon < 0) lon += TWO_PI;
  const lat = Math.asin(Math.max(-1, Math.min(1, ny)));
  return { u: lon / TWO_PI, v: 0.5 - lat / Math.PI };
}

/** Direction (or point) on the sphere → grid texel. Works over the whole sphere; near poles x is still defined. */
export function dirToTile(direction: readonly number[]): TileCoordinate | null;
export function dirToTile(px: number, py: number, pz: number): TileCoordinate | null;
export function dirToTile(pxOrDirection: number | readonly number[], py?: number, pz?: number): TileCoordinate | null {
  const vector = typeof pxOrDirection === 'number' ? [pxOrDirection, py ?? 0, pz ?? 0] : pxOrDirection;
  const len = Math.hypot(vector[0] ?? 0, vector[1] ?? 0, vector[2] ?? 0);
  if (len === 0 || !Number.isFinite(len)) return null;
  const nx = (vector[0] ?? 0) / len, ny = (vector[1] ?? 0) / len, nz = (vector[2] ?? 0) / len;
  const lat = Math.asin(Math.max(-1, Math.min(1, ny))); // -π/2..π/2
  const rowPos = (0.5 - lat / Math.PI) * MAP_H;       // 0 at north pole .. H at south pole
  let y = Math.floor(rowPos);
  if (y === MAP_H) y = MAP_H - 1; if (y < 0) y = 0;
  let lon = Math.atan2(nz, nx); if (lon < 0) lon += TWO_PI;
  const x = Math.min(MAP_W - 1, Math.floor((lon / TWO_PI) * MAP_W));
  return { x, y };
}

/** Ray–sphere intersection; returns the texel at the nearest forward hit on the planet surface. */
export function raySpherePick(origin: readonly number[], dir: readonly number[], R = SPHERE_RADIUS): TileCoordinate | null {
  const ox = origin[0] ?? 0, oy = origin[1] ?? 0, oz = origin[2] ?? 0;
  const dx = dir[0] ?? 0, dy = dir[1] ?? 0, dz = dir[2] ?? 0;
  const a = dx * dx + dy * dy + dz * dz;
  if (!(a > 0) || !Number.isFinite(a)) return null;
  const b = ox * dx + oy * dy + oz * dz;
  const c = ox * ox + oy * oy + oz * oz - R * R;
  const disc = b * b - a * c;
  if (disc < 0) return null;
  const root = Math.sqrt(disc);
  const t = (-b - root) / a;
  const tt = t > 0 ? t : ((-b + root) / a > 0 ? (-b + root) / a : null);
  if (tt === null) return null;
  return dirToTile(ox + tt * dx, oy + tt * dy, oz + tt * dz);
}

/** Spherical linear interpolation between two points, preserving radius. */
export function sphericalLerp(a: readonly number[], b: readonly number[], t: number): Vec3 {
  const ra = Math.hypot(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0), rb = Math.hypot(b[0] ?? 0, b[1] ?? 0, b[2] ?? 0);
  const radius = ra + (rb - ra) * t;
  if (ra === 0 || rb === 0) return [(a[0] ?? 0) + ((b[0] ?? 0) - (a[0] ?? 0)) * t, (a[1] ?? 0) + ((b[1] ?? 0) - (a[1] ?? 0)) * t, (a[2] ?? 0) + ((b[2] ?? 0) - (a[2] ?? 0)) * t];
  const ua = normalize3([a[0] / ra, a[1] / ra, a[2] / ra]), ub = normalize3([b[0] / rb, b[1] / rb, b[2] / rb]);
  const cosine = Math.max(-1, Math.min(1, dot(ua, ub)));
  let direction: Vec3;
  if (cosine > 0.99995) direction = normalize3([ua[0] + (ub[0] - ua[0]) * t, ua[1] + (ub[1] - ua[1]) * t, ua[2] + (ub[2] - ua[2]) * t]);
  else if (cosine < -0.99995) {
    let axis = cross(ua, [0, 1, 0]); if (Math.hypot(axis[0], axis[1], axis[2]) < 1e-4) axis = cross(ua, [1, 0, 0]);
    axis = normalize3(axis); const perp = normalize3(cross(ua, axis)); const ang = Math.PI * t;
    direction = [ua[0] * Math.cos(ang) + perp[0] * Math.sin(ang), ua[1] * Math.cos(ang) + perp[1] * Math.sin(ang), ua[2] * Math.cos(ang) + perp[2] * Math.sin(ang)];
  } else {
    const angle = Math.acos(cosine), sinAngle = Math.sin(angle);
    const wa = Math.sin((1 - t) * angle) / sinAngle, wb = Math.sin(t * angle) / sinAngle;
    direction = normalize3([ua[0] * wa + ub[0] * wb, ua[1] * wa + ub[1] * wb, ua[2] * wa + ub[2] * wb]);
  }
  return [direction[0] * radius, direction[1] * radius, direction[2] * radius];
}

export function tileSizeDeg(): { lon: number; lat: number } { return { lon: 360 / MAP_W, lat: LAT_SPAN_DEG / MAP_H }; }
