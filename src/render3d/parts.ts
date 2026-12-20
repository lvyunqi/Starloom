// Procedural low-poly building and robot geometries for Starloom. Pure three.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const TILE_ALT = 0.35;

/** Palette shared by all buildings (DSP-ish bright sci-fi colours). */
export const PAL = {
  white: 0xe9eef4, light: 0xbfcbd9, steel: 0x8899ad, slate: 0x51627a, dark: 0x263244,
  blue: 0x2f7bf0, cobalt: 0x1f4fa8, teal: 0x24b6c9, cyan: 0x53e6ff, orange: 0xff9a3c, amber: 0xffc457,
  red: 0xff5a4d, green: 0x4be08f, purple: 0x9b7bff, pink: 0xff6b9a, gold: 0xf2c14e, brick: 0x7b5148,
  cream: 0xf2e4c8, rust: 0x994d38, navy: 0x152c55, gunmetal: 0x34404d, yellow: 0xf2bd38,
  olive: 0x829b58, copper: 0xc87842, violet: 0x7655c7, silver: 0xd6e0e9, charcoal: 0x202933,
};

function setColor(g: THREE.BufferGeometry, hex: number, boost = 1): THREE.BufferGeometry {
  const color = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = color.r * boost; arr[i * 3 + 1] = color.g * boost; arr[i * 3 + 2] = color.b * boost; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

export function paint(geo: THREE.BufferGeometry, hex: number, boost = 1): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  setColor(g, hex, boost);
  return g;
}

type V3 = [number, number, number];
function tf(g: THREE.BufferGeometry, pos: V3, rot?: V3): THREE.BufferGeometry {
  if (rot) { if (rot[0]) g.rotateX(rot[0]); if (rot[1]) g.rotateY(rot[1]); if (rot[2]) g.rotateZ(rot[2]); }
  g.translate(pos[0], pos[1], pos[2]);
  return g;
}
function box(w: number, h: number, d: number, hex: number, pos: V3 = [0, 0, 0], rot?: V3, boost = 1): THREE.BufferGeometry {
  return paint(tf(new THREE.BoxGeometry(w, h, d), pos, rot), hex, boost);
}
/** Rounded box (bevelled style) for a softer, manufactured look. */
function rbox(w: number, h: number, d: number, hex: number, pos: V3 = [0, 0, 0], rot?: V3, boost = 1, r = 0.26): THREE.BufferGeometry {
  const radius = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  return paint(tf(new RoundedBoxGeometry(w, h, d, 1, radius), pos, rot), hex, boost);
}
function cyl(rt: number, rb: number, h: number, hex: number, pos: V3 = [0, 0, 0], rot?: V3, seg = 12, boost = 1): THREE.BufferGeometry {
  return paint(tf(new THREE.CylinderGeometry(rt, rb, h, seg), pos, rot), hex, boost);
}
function cone(r: number, h: number, hex: number, pos: V3 = [0, 0, 0], rot?: V3, seg = 10, boost = 1): THREE.BufferGeometry {
  return paint(tf(new THREE.ConeGeometry(r, h, seg), pos, rot), hex, boost);
}
function sph(r: number, hex: number, pos: V3 = [0, 0, 0], ws = 14, hs = 10, boost = 1): THREE.BufferGeometry {
  return paint(tf(new THREE.SphereGeometry(r, ws, hs), pos), hex, boost);
}
function torus(R: number, r: number, hex: number, pos: V3 = [0, 0, 0], rot?: V3, boost = 1, rs = 8, ts = 20): THREE.BufferGeometry {
  return paint(tf(new THREE.TorusGeometry(R, r, rs, ts), pos, rot), hex, boost);
}

const sides = [-1, 1];
const horizontal: V3 = [Math.PI / 2, 0, 0];

/** Keep the trim and lamps in the same local frame as a moving or tilted assembly. */
function place(parts: THREE.BufferGeometry[], pos: V3, rot: V3) {
  return parts.map(g => tf(g, pos, rot));
}

function strut(a: V3, b: V3, radius: number, hex: number) {
  const start = new THREE.Vector3(...a);
  const axis = new THREE.Vector3(...b).sub(start);
  const mid = start.addScaledVector(axis, 0.5);
  return cyl(radius, radius, axis.length(), hex, undefined, undefined, 8)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()))
    .translate(mid.x, mid.y, mid.z);
}

/** Repeat a detail facing outwards from a vertical axis. */
function radial(count: number, radius: number, detail: () => THREE.BufferGeometry) {
  return Array.from({ length: count }, (_, i) => detail().translate(0, 0, radius).rotateY(i * 2 * Math.PI / count));
}

function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(list, false);
  if (!g) throw new Error('geoKit merge failed');
  g.computeBoundingSphere();
  return g;
}

export {box,rbox,cyl,cone,sph,torus,sides,horizontal,place,strut,radial,merge,type V3};
