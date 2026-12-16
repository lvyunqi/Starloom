import { MAP_H, MAP_W } from '../game/data.js'

export const SPHERE_RADIUS = 100
export const LAT_SPAN_DEG = 96

export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]
export type TileCoordinate = { x: number; y: number }
export type TileBasis = { up: Vec3; east: Vec3; south: Vec3; north: Vec3 }

const DEG_TO_RAD = Math.PI / 180
const TWO_PI = 2 * Math.PI
const NORTH_POLE: Vec3 = [0, 1, 0]

function normalize3(v: readonly number[]): Vec3 {
  const length = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0)
  if (length === 0 || !Number.isFinite(length)) return [0, 0, 0]
  return [(v[0] ?? 0) / length, (v[1] ?? 0) / length, (v[2] ?? 0) / length]
}

function cross(a: readonly number[], b: readonly number[]): Vec3 {
  return [
    (a[1] ?? 0) * (b[2] ?? 0) - (a[2] ?? 0) * (b[1] ?? 0),
    (a[2] ?? 0) * (b[0] ?? 0) - (a[0] ?? 0) * (b[2] ?? 0),
    (a[0] ?? 0) * (b[1] ?? 0) - (a[1] ?? 0) * (b[0] ?? 0),
  ]
}

function dot(a: readonly number[], b: readonly number[]): number {
  return (a[0] ?? 0) * (b[0] ?? 0)
    + (a[1] ?? 0) * (b[1] ?? 0)
    + (a[2] ?? 0) * (b[2] ?? 0)
}

/** Returns the unit direction from the planet center to the tile center. */
export function tileDir(x: number, y: number): Vec3 {
  const lon = ((x + 0.5) / MAP_W) * TWO_PI
  const lat = (((y + 0.5) / MAP_H) - 0.5) * LAT_SPAN_DEG * DEG_TO_RAD
  const cosLat = Math.cos(lat)
  return [cosLat * Math.cos(lon), Math.sin(lat), cosLat * Math.sin(lon)]
}

/** Returns the tile center on the sphere, offset outward by altitude. */
export function tilePoint(x: number, y: number, altitude = 0): Vec3 {
  const direction = tileDir(x, y)
  const radius = SPHERE_RADIUS + altitude
  return [direction[0] * radius, direction[1] * radius, direction[2] * radius]
}

/** Returns an orthonormal local frame for the tile. */
export function tileBasis(x: number, y: number): TileBasis {
  const up = tileDir(x, y)
  const east = normalize3(cross(up, NORTH_POLE))
  const south = normalize3(cross(up, east))
  const north: Vec3 = [-south[0], -south[1], -south[2]]
  return { up, east, south, north }
}

/** Multiplies two quaternions in [x, y, z, w] order. */
export function multiplyQuat(a: readonly number[], b: readonly number[]): Quat {
  const ax = a[0] ?? 0
  const ay = a[1] ?? 0
  const az = a[2] ?? 0
  const aw = a[3] ?? 1
  const bx = b[0] ?? 0
  const by = b[1] ?? 0
  const bz = b[2] ?? 0
  const bw = b[3] ?? 1
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}

/** Rotates a vector by a unit quaternion in [x, y, z, w] order. */
export function quatRotate(q: readonly number[], v: readonly number[]): Vec3 {
  const qx = q[0] ?? 0
  const qy = q[1] ?? 0
  const qz = q[2] ?? 0
  const qw = q[3] ?? 1
  const vx = v[0] ?? 0
  const vy = v[1] ?? 0
  const vz = v[2] ?? 0

  // q * [v, 0] * conjugate(q), expanded to avoid temporary arrays.
  const ix = qw * vx + qy * vz - qz * vy
  const iy = qw * vy + qz * vx - qx * vz
  const iz = qw * vz + qx * vy - qy * vx
  const iw = -qx * vx - qy * vy - qz * vz
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ]
}

/** Returns a proper rotation with local +X=east, +Y=up, and +Z=north. */
export function tileQuat(x: number, y: number): Quat {
  const { east, up, north } = tileBasis(x, y)
  // The rotation matrix is assembled from the requested basis columns.
  const m00 = east[0]
  const m01 = up[0]
  const m02 = north[0]
  const m10 = east[1]
  const m11 = up[1]
  const m12 = north[1]
  const m20 = east[2]
  const m21 = up[2]
  const m22 = north[2]
  const trace = m00 + m11 + m22
  let qx: number
  let qy: number
  let qz: number
  let qw: number

  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2
    qw = 0.25 * s
    qx = (m21 - m12) / s
    qy = (m02 - m20) / s
    qz = (m10 - m01) / s
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2
    qw = (m21 - m12) / s
    qx = 0.25 * s
    qy = (m01 + m10) / s
    qz = (m02 + m20) / s
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2
    qw = (m02 - m20) / s
    qx = (m01 + m10) / s
    qy = 0.25 * s
    qz = (m12 + m21) / s
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2
    qw = (m10 - m01) / s
    qx = (m02 + m20) / s
    qy = (m12 + m21) / s
    qz = 0.25 * s
  }

  const norm = Math.hypot(qx, qy, qz, qw)
  return [qx / norm, qy / norm, qz / norm, qw / norm]
}

/** Rotates a tile's local frame so local +Z follows the selected belt direction. */
export function beltQuat(x: number, y: number, dir: number): Quat {
  const angle = dir * Math.PI / 2
  const localYRotation: Quat = [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)]
  const result = multiplyQuat(tileQuat(x, y), localYRotation)
  const norm = Math.hypot(result[0], result[1], result[2], result[3])
  return [result[0] / norm, result[1] / norm, result[2] / norm, result[3] / norm]
}

/** Converts a direction or point on the sphere to its grid tile. */
export function dirToTile(direction: readonly number[]): TileCoordinate | null
export function dirToTile(px: number, py: number, pz: number): TileCoordinate | null
export function dirToTile(
  pxOrDirection: number | readonly number[],
  py?: number,
  pz?: number,
): TileCoordinate | null {
  const vector = typeof pxOrDirection === 'number'
    ? [pxOrDirection, py ?? 0, pz ?? 0]
    : pxOrDirection
  const length = Math.hypot(vector[0] ?? 0, vector[1] ?? 0, vector[2] ?? 0)
  if (length === 0 || !Number.isFinite(length)) return null

  const nx = (vector[0] ?? 0) / length
  const ny = (vector[1] ?? 0) / length
  const nz = (vector[2] ?? 0) / length
  const latitude = Math.asin(Math.max(-1, Math.min(1, ny)))
  const halfSpan = (LAT_SPAN_DEG / 2) * DEG_TO_RAD
  if (latitude > halfSpan + 1e-12 || latitude < -halfSpan - 1e-12) return null

  let longitude = Math.atan2(nz, nx)
  if (longitude < 0) longitude += TWO_PI
  const x = Math.min(MAP_W - 1, Math.floor((longitude / TWO_PI) * MAP_W))
  const rowPosition = (latitude / (LAT_SPAN_DEG * DEG_TO_RAD) + 0.5) * MAP_H
  const y = Math.max(0, Math.min(MAP_H - 1, Math.floor(rowPosition)))
  return { x, y }
}

/** Intersects a ray with a sphere and returns the tile at its nearest forward hit. */
export function raySpherePick(
  origin: readonly number[],
  dir: readonly number[],
  R = SPHERE_RADIUS,
): TileCoordinate | null {
  const ox = origin[0] ?? 0
  const oy = origin[1] ?? 0
  const oz = origin[2] ?? 0
  const dx = dir[0] ?? 0
  const dy = dir[1] ?? 0
  const dz = dir[2] ?? 0
  const a = dx * dx + dy * dy + dz * dz
  if (a === 0 || !Number.isFinite(a) || !Number.isFinite(R) || R < 0) return null

  const b = ox * dx + oy * dy + oz * dz
  const c = ox * ox + oy * oy + oz * oz - R * R
  const discriminant = b * b - a * c
  if (discriminant < 0) return null

  const root = Math.sqrt(discriminant)
  const tNear = (-b - root) / a
  const tFar = (-b + root) / a
  const t = tNear > 0 ? tNear : tFar > 0 ? tFar : null
  if (t === null) return null
  return dirToTile(ox + t * dx, oy + t * dy, oz + t * dz)
}

/** Spherically interpolates two points while preserving their radius. */
export function sphericalLerp(a: readonly number[], b: readonly number[], t: number): Vec3 {
  const radiusA = Math.hypot(a[0] ?? 0, a[1] ?? 0, a[2] ?? 0)
  const radiusB = Math.hypot(b[0] ?? 0, b[1] ?? 0, b[2] ?? 0)
  const radius = radiusA + (radiusB - radiusA) * t
  if (radiusA === 0 || radiusB === 0) {
    const lerped = [
      (a[0] ?? 0) + ((b[0] ?? 0) - (a[0] ?? 0)) * t,
      (a[1] ?? 0) + ((b[1] ?? 0) - (a[1] ?? 0)) * t,
      (a[2] ?? 0) + ((b[2] ?? 0) - (a[2] ?? 0)) * t,
    ]
    const direction = normalize3(lerped)
    return [direction[0] * radius, direction[1] * radius, direction[2] * radius]
  }

  const unitA = normalize3(a)
  const unitB = normalize3(b)
  const cosine = Math.max(-1, Math.min(1, dot(unitA, unitB)))
  let direction: Vec3
  if (cosine > 1 - 1e-12) {
    direction = normalize3([
      unitA[0] + (unitB[0] - unitA[0]) * t,
      unitA[1] + (unitB[1] - unitA[1]) * t,
      unitA[2] + (unitB[2] - unitA[2]) * t,
    ])
  } else if (cosine < -1 + 1e-12) {
    const axis: Vec3 = Math.abs(unitA[0]) < Math.abs(unitA[1])
      ? (Math.abs(unitA[0]) < Math.abs(unitA[2]) ? [1, 0, 0] : [0, 0, 1])
      : (Math.abs(unitA[1]) < Math.abs(unitA[2]) ? [0, 1, 0] : [0, 0, 1])
    const perpendicular = normalize3(cross(unitA, axis))
    const angle = Math.PI * t
    direction = [
      unitA[0] * Math.cos(angle) + perpendicular[0] * Math.sin(angle),
      unitA[1] * Math.cos(angle) + perpendicular[1] * Math.sin(angle),
      unitA[2] * Math.cos(angle) + perpendicular[2] * Math.sin(angle),
    ]
  } else {
    const angle = Math.acos(cosine)
    const sinAngle = Math.sin(angle)
    const weightA = Math.sin((1 - t) * angle) / sinAngle
    const weightB = Math.sin(t * angle) / sinAngle
    direction = normalize3([
      unitA[0] * weightA + unitB[0] * weightB,
      unitA[1] * weightA + unitB[1] * weightB,
      unitA[2] * weightA + unitB[2] * weightB,
    ])
  }
  return [direction[0] * radius, direction[1] * radius, direction[2] * radius]
}

export function tileSizeDeg(): { lon: number; lat: number } {
  return { lon: 360 / MAP_W, lat: LAT_SPAN_DEG / MAP_H }
}
