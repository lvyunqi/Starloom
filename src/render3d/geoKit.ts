// Procedural low-poly building and robot geometries for Starloom. Pure three.js.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const TILE_ALT = 0.35;

/** Palette shared by all buildings (DSP-ish bright sci-fi colours). */
export const PAL = {
  white: 0xe9eef4, light: 0xbfcbd9, steel: 0x8899ad, slate: 0x51627a, dark: 0x263244,
  blue: 0x2f7bf0, cobalt: 0x1f4fa8, teal: 0x24b6c9, cyan: 0x53e6ff, orange: 0xff9a3c, amber: 0xffc457,
  red: 0xff5a4d, green: 0x4be08f, purple: 0x9b7bff, pink: 0xff6b9a, gold: 0xf2c14e, brick: 0x7b5148,
};

function setColor(g: THREE.BufferGeometry, hex: number, boost = 1): THREE.BufferGeometry {
  const color = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = color.r * boost; arr[i * 3 + 1] = color.g * boost; arr[i * 3 + 2] = color.b * boost; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function paint(geo: THREE.BufferGeometry, hex: number, boost = 1): THREE.BufferGeometry {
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
function rbox(w: number, h: number, d: number, hex: number, pos: V3 = [0, 0, 0], rot?: V3, boost = 1, r = 0.35, seg = 2): THREE.BufferGeometry {
  return paint(tf(new THREE.BoxGeometry(w, h, d), pos, rot), hex, boost);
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

export interface BuildingKit {
  /** solid parts (lit by scene lights), vertex coloured */
  bodies: Record<string, THREE.BufferGeometry>;
  /** glowing parts (unlit, HDR colours for bloom) */
  lights: Record<string, THREE.BufferGeometry>;
  /** wind turbine blades (separate instanced mesh, rotating) */
  blades: THREE.BufferGeometry;
  bladeHub: THREE.Vector3;
}

function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(list, false);
  if (!g) throw new Error('geoKit merge failed');
  g.computeBoundingSphere();
  return g;
}

let kitCache: BuildingKit | null = null;

export function getBuildingKit(): BuildingKit {
  if (kitCache) return kitCache;
  const bodies: Record<string, THREE.BufferGeometry> = {};
  const lights: Record<string, THREE.BufferGeometry> = {};

  // ---------------------------------------------------------------- miner
  bodies.miner = merge([
    cyl(5.0, 5.4, 1.1, PAL.slate, [0, 0.55, 0], undefined, 10),
    cyl(4.2, 4.6, 0.7, PAL.steel, [0, 1.45, 0], undefined, 10),
    // drill tower with four struts
    box(0.55, 5.6, 0.55, PAL.light, [-1.9, 4.3, -1.9]), box(0.55, 5.6, 0.55, PAL.light, [1.9, 4.3, -1.9]),
    box(0.55, 5.6, 0.55, PAL.light, [-1.9, 4.3, 1.9]), box(0.55, 5.6, 0.55, PAL.light, [1.9, 4.3, 1.9]),
    box(4.6, 0.7, 4.6, PAL.blue, [0, 7.1, 0]),
    cyl(1.35, 1.0, 6.2, PAL.dark, [0, 4.4, 0], undefined, 10),
    // helical bit rings
    cyl(2.05, 1.25, 0.5, PAL.steel, [0, 2.0, 0], undefined, 10),
    cyl(1.85, 1.1, 0.5, PAL.steel, [0, 3.1, 0], undefined, 10),
    cyl(1.6, 0.95, 0.5, PAL.steel, [0, 4.2, 0], undefined, 10),
    cone(1.05, 2.4, PAL.orange, [0, 8.6, 0], undefined, 10),
    // ore chute toward +Z
    box(2.2, 0.5, 3.4, PAL.dark, [0, 2.2, 4.2], [0.42, 0, 0]),
    box(2.6, 1.9, 0.9, PAL.steel, [3.6, 1.6, 3.4], [0, 0.5, 0]),
  ]);
  lights.miner = merge([
    box(0.35, 2.2, 0.35, PAL.cyan, [2.45, 4.4, 0], undefined, 3.2),
    box(0.35, 1.2, 0.35, PAL.cyan, [-2.45, 3.6, 0], undefined, 3.2),
    torus(1.12, 0.14, PAL.amber, [0, 6.3, 0], undefined, 3.0, 6, 16),
  ]);

  // ---------------------------------------------------------------- smelter
  bodies.smelter = merge([
    rbox(8.0, 2.4, 8.0, PAL.brick, [0, 1.2, 0]),
    box(7.2, 0.5, 7.2, PAL.steel, [0, 2.65, 0]),
    // upper furnace housing
    rbox(5.6, 2.6, 5.6, PAL.light, [0, 4.2, 0]),
    box(5.0, 0.5, 5.0, PAL.blue, [0, 5.75, 0]),
    // chimney
    cyl(1.05, 1.3, 6.4, PAL.steel, [-2.2, 8.4, -2.2], undefined, 12),
    torus(1.15, 0.28, PAL.dark, [-2.2, 11.4, -2.2], undefined, 1, 6, 16),
    // pipes
    cyl(0.42, 0.42, 4.2, PAL.orange, [2.9, 5.4, -2.0], [0, 0, 0], 8),
    cyl(0.42, 0.42, 3.2, PAL.orange, [2.9, 7.1, -0.6], [Math.PI / 2, 0, 0], 8),
    // side vents
    box(0.5, 1.8, 2.2, PAL.slate, [-4.15, 1.5, 1.6]), box(0.5, 1.8, 2.2, PAL.slate, [4.15, 1.5, 1.6]),
    // output ramp
    box(1.9, 0.4, 2.8, PAL.dark, [0, 1.9, 5.1], [0.40, 0, 0]),
  ]);
  lights.smelter = merge([
    box(4.6, 0.42, 0.3, PAL.orange, [0, 3.5, 2.83], undefined, 4.5),
    box(4.6, 0.42, 0.3, PAL.orange, [0, 3.5, -2.83], undefined, 4.5),
    box(0.3, 0.42, 4.6, PAL.orange, [2.83, 3.5, 0], undefined, 4.5),
    box(0.3, 0.42, 4.6, PAL.orange, [-2.83, 3.5, 0], undefined, 4.5),
    cyl(0.75, 0.75, 0.25, PAL.red, [0, 6.05, 0], undefined, 10, 3.6),
  ]);

  // ---------------------------------------------------------------- assembler
  bodies.assembler = merge([
    rbox(8.2, 2.2, 8.2, PAL.slate, [0, 1.1, 0]),
    rbox(7.2, 0.9, 7.2, PAL.steel, [0, 2.65, 0]),
    rbox(6.4, 1.5, 6.4, PAL.light, [0, 3.85, 0]),
    // gear housing + gears
    cyl(2.5, 2.5, 0.8, PAL.dark, [-1.8, 5.3, 0.4], undefined, 16),
    cyl(2.15, 2.15, 0.5, PAL.gold, [-1.8, 5.85, 0.4], undefined, 16),
    cyl(0.75, 0.75, 0.7, PAL.dark, [-1.8, 6.1, 0.4], undefined, 10),
    cyl(1.75, 1.75, 0.8, PAL.dark, [2.0, 5.05, -0.2], undefined, 16),
    cyl(1.45, 1.45, 0.5, PAL.cyan, [2.0, 5.55, -0.2], undefined, 16),
    // robotic arm
    box(0.6, 3.4, 0.6, PAL.light, [0.4, 6.1, -2.3], [0.35, 0, 0.3]),
    box(2.4, 0.55, 0.55, PAL.orange, [1.5, 7.7, -1.7], [0, 0, -0.45]),
    sph(0.55, PAL.dark, [2.65, 7.15, -1.7], 10, 8),
    // side cooler fins
    box(0.9, 2.2, 3.0, PAL.steel, [-4.4, 2.0, 0]), box(0.9, 2.2, 3.0, PAL.steel, [4.4, 2.0, 0]),
  ]);
  lights.assembler = merge([
    torus(1.75, 0.13, PAL.cyan, [2.0, 5.85, -0.2], [-Math.PI / 2, 0, 0], 3.0, 6, 20),
    box(5.2, 0.22, 0.25, PAL.cyan, [0, 4.65, 3.25], undefined, 3.0),
    sph(0.35, PAL.amber, [2.75, 7.15, -1.7], 8, 6, 3.2),
  ]);

  // ---------------------------------------------------------------- lab
  bodies.lab = merge([
    rbox(8.0, 2.0, 8.0, PAL.slate, [0, 1.0, 0]),
    rbox(6.8, 1.2, 6.8, PAL.light, [0, 2.6, 0]),
    cyl(3.0, 3.3, 2.0, PAL.steel, [0, 4.1, 0], undefined, 20),
    cyl(2.6, 2.6, 0.5, PAL.cobalt, [0, 5.35, 0], undefined, 20),
    // orbit rings (two tilted)
    torus(2.6, 0.22, PAL.gold, [0, 7.8, 0], [1.15, 0.3, 0], 1, 8, 28),
    torus(2.6, 0.22, PAL.cyan, [0, 7.8, 0], [1.15, 1.9, 0.4], 1, 8, 28),
    // corner pylons
    box(0.8, 3.8, 0.8, PAL.steel, [-3.2, 4.3, -3.2]), box(0.8, 3.8, 0.8, PAL.steel, [3.2, 4.3, -3.2]),
    box(0.8, 3.8, 0.8, PAL.steel, [-3.2, 4.3, 3.2]), box(0.8, 3.8, 0.8, PAL.steel, [3.2, 4.3, 3.2]),
  ]);
  lights.lab = merge([
    sph(1.95, PAL.purple, [0, 7.8, 0], 18, 12, 2.2),
    sph(0.7, 0xcfe6ff, [0.5, 8.3, 1.1], 10, 8, 2.6),
    box(0.3, 1.5, 0.3, PAL.purple, [0, 4.6, 3.3], undefined, 2.6),
    torus(3.05, 0.12, PAL.cyan, [0, 3.15, 0], [Math.PI / 2, 0, 0], 2.6, 6, 24),
  ]);

  // ---------------------------------------------------------------- wind turbine (tower only)
  bodies.wind = merge([
    cyl(1.9, 2.3, 1.2, PAL.slate, [0, 0.6, 0], undefined, 12),
    cyl(1.1, 1.9, 1.6, PAL.light, [0, 1.9, 0], undefined, 12),
    cyl(0.62, 0.95, 13.0, PAL.white, [0, 8.6, 0], undefined, 12),
    cyl(0.75, 0.75, 0.5, PAL.blue, [0, 7.2, 0], undefined, 12),
    cyl(0.75, 0.75, 0.5, PAL.teal, [0, 3.4, 0], undefined, 12),
    rbox(1.9, 1.7, 3.4, PAL.light, [0, 15.6, 0.4], undefined, 1, 0.3),
    rbox(1.6, 1.4, 1.2, PAL.blue, [0, 15.6, -1.4], undefined, 1, 0.3),
    cyl(0.6, 0.6, 1.3, PAL.dark, [0, 15.6, 2.3], [Math.PI / 2, 0, 0], 12),
  ]);
  lights.wind = merge([
    sph(0.32, PAL.red, [0, 16.75, 0.3], 8, 6, 3.2),
    box(0.22, 1.6, 0.22, PAL.cyan, [0, 12.4, 0.7], undefined, 2.4),
  ]);
  const bladeParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const b = merge([
      box(0.85, 6.6, 0.22, PAL.white, [0, 3.6, 0]),
      box(0.5, 2.0, 0.3, PAL.blue, [0, 6.6, 0]),
    ]);
    b.rotateZ((i * 2 * Math.PI) / 3);
    bladeParts.push(b);
  }
  bladeParts.push(cyl(0.95, 0.95, 0.9, PAL.steel, [0, 0, 0], [Math.PI / 2, 0, 0], 12));
  const blades = merge(bladeParts);

  // ---------------------------------------------------------------- solar panel
  bodies.solar = merge([
    rbox(3.2, 0.6, 3.2, PAL.slate, [0, 0.3, 0]),
    cyl(0.42, 0.6, 3.2, PAL.light, [0, 1.8, 0], undefined, 10),
    // panel frame (tilted toward +Z)
    rbox(10.0, 0.35, 7.2, PAL.light, [0, 4.6, 0], [-0.45, 0, 0]),
    rbox(9.2, 0.2, 6.4, PAL.cobalt, [0, 4.85, 0.12], [-0.45, 0, 0]),
    // grid lines on panel
    box(0.14, 0.16, 6.2, PAL.cyan, [-3.2, 4.96, 0.17], [-0.45, 0, 0]),
    box(0.14, 0.16, 6.2, PAL.cyan, [0, 4.96, 0.17], [-0.45, 0, 0]),
    box(0.14, 0.16, 6.2, PAL.cyan, [3.2, 4.96, 0.17], [-0.45, 0, 0]),
    box(0.2, 0.2, 3.6, PAL.dark, [0, 3.3, 1.3], [0.6, 0, 0]),
  ]);
  lights.solar = merge([
    box(8.2, 0.08, 0.2, PAL.teal, [0, 5.2, 2.8], [-0.45, 0, 0], 1.8),
    sph(0.2, PAL.green, [0.9, 0.65, 1.3], 6, 5, 2.6),
  ]);

  // ---------------------------------------------------------------- depot
  bodies.depot = merge([
    rbox(10.6, 1.2, 10.6, PAL.slate, [0, 0.6, 0]),
    rbox(9.4, 3.6, 9.4, PAL.steel, [0, 3.0, 0]),
    rbox(9.8, 0.8, 9.8, PAL.blue, [0, 5.2, 0]),
    rbox(8.4, 0.6, 8.4, PAL.light, [0, 5.9, 0]),
    // cargo crates on roof
    box(2.2, 1.4, 2.2, PAL.orange, [-2.6, 6.9, -2.4]), box(1.7, 1.0, 1.7, PAL.amber, [2.4, 6.7, -2.0]),
    box(2.0, 1.2, 2.0, PAL.teal, [2.6, 6.8, 2.4]), box(1.5, 0.9, 1.5, PAL.white, [-2.2, 6.65, 2.4]),
    // front loading bay
    box(5.2, 0.5, 1.9, PAL.dark, [0, 1.3, 5.4], [0.3, 0, 0]),
    box(5.6, 2.6, 0.4, PAL.cobalt, [0, 2.9, 4.75]),
    // gantry crane
    cyl(0.22, 0.22, 5.6, PAL.gold, [3.9, 6.7, 0.6], [0, 0, 0], 8),
    box(4.4, 0.3, 0.3, PAL.gold, [1.9, 9.3, 0.6]), box(0.3, 1.2, 0.3, PAL.dark, [-0.1, 8.6, 0.6]),
    box(1.2, 0.7, 0.7, PAL.orange, [-0.1, 7.8, 0.6]),
  ]);
  lights.depot = merge([
    box(4.6, 0.28, 0.2, PAL.amber, [0, 1.75, 5.98], undefined, 3.0),
    sph(0.3, PAL.amber, [-4.3, 5.7, -4.3], 8, 6, 3.0),
    sph(0.3, PAL.amber, [4.3, 5.7, -4.3], 8, 6, 3.0),
    sph(0.3, PAL.amber, [-4.3, 5.7, 4.3], 8, 6, 3.0),
    sph(0.3, PAL.amber, [4.3, 5.7, 4.3], 8, 6, 3.0),
  ]);

  // ---------------------------------------------------------------- ejector
  bodies.ejector = merge([
    cyl(5.0, 5.6, 1.3, PAL.slate, [0, 0.65, 0], undefined, 8),
    rbox(5.4, 2.0, 5.4, PAL.steel, [0, 2.3, 0]),
    rbox(4.0, 1.0, 4.0, PAL.blue, [0, 3.8, 0]),
    // rail cannon tube tilted up toward +Z
    cyl(1.45, 1.9, 13.0, PAL.light, [0, 8.7, 1.9], [0.62, 0, 0], 14),
    cyl(1.6, 1.6, 0.8, PAL.orange, [0, 12.4, 5.9], [0.62, 0, 0], 14),
    cyl(1.0, 1.0, 0.5, PAL.dark, [0, 12.78, 6.6], [0.62, 0, 0], 14),
    // recoil pistons
    cyl(0.3, 0.3, 5.2, PAL.steel, [-1.7, 5.4, 0.3], [0.62, 0, 0], 8),
    cyl(0.3, 0.3, 5.2, PAL.steel, [1.7, 5.4, 0.3], [0.62, 0, 0], 8),
    // side stabilizers
    box(1.2, 2.4, 3.0, PAL.steel, [-3.0, 1.6, 0]), box(1.2, 2.4, 3.0, PAL.steel, [3.0, 1.6, 0]),
  ]);
  lights.ejector = merge([
    torus(1.62, 0.2, PAL.cyan, [0, 6.6, 1.36], [0.62 + Math.PI / 2, 0, 0], 3.2, 8, 22),
    torus(1.55, 0.18, PAL.cyan, [0, 9.4, 3.35], [0.62 + Math.PI / 2, 0, 0], 3.2, 8, 22),
    torus(1.62, 0.22, PAL.amber, [0, 12.05, 5.35], [0.62 + Math.PI / 2, 0, 0], 3.4, 8, 22),
    box(0.3, 1.2, 0.3, PAL.red, [-3.0, 3.3, 1.2], undefined, 2.8),
    box(0.3, 1.2, 0.3, PAL.red, [3.0, 3.3, 1.2], undefined, 2.8),
  ]);

  kitCache = { bodies, lights, blades, bladeHub: new THREE.Vector3(0, 15.6, 2.9) };
  return kitCache;
}

/** 阦╜绰口盘 */