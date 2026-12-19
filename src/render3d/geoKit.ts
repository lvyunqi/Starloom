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

  bodies.launchpad=merge([
    rbox(9.6,1.3,9.6,PAL.charcoal,[0,.7,0]),
    cyl(3.2,3.6,1,PAL.steel,[0,1.6,0]),
    cyl(1.24,1.4,9,PAL.cream,[0,6.6,0]),cone(1.23,3.2,PAL.orange,[0,12.7,0]),
    ...sides.flatMap(s=>[
      cyl(.57,.72,5,PAL.steel,[s*1.85,4.6,0]),cone(.6,1.5,PAL.cream,[s*1.85,7.85,0]),
      box(.54,12,.54,PAL.copper,[s*1.4,7.1,-2.9]),
      ...[2,5,8,11].map(y=>strut([s*1.4,y,-2.9],[-s*1.4,y+2.9,-2.9],.13,PAL.silver))
    ])
  ]);
  lights.launchpad=merge([torus(3.26,.15,PAL.cyan,[0,2,0],horizontal),torus(1.27,.14,PAL.amber,[0,10,0],horizontal)]);
  bodies.exchange=merge([
    rbox(9.5,1.4,9.5,PAL.charcoal,[0,.8,0]),cyl(1.7,2,6,PAL.slate,[0,4,0]),
    ...radial(6,3,()=>cyl(.85,.85,4.6,PAL.steel,[0,3.6,0])),
    cyl(1.9,2.3,.5,PAL.cream,[0,7,0])
  ]);
  lights.exchange=merge([torus(1.92,.15,PAL.green,[0,6.6,0],horizontal),
    ...radial(6,3,()=>torus(.87,.12,PAL.cyan,[0,5.3,0],horizontal))]);
  bodies.well=merge([
    rbox(8.5,1,8.5,PAL.charcoal,[0,.65,0]),cyl(1.1,1.5,10,PAL.steel,[0,5,0]),
    ...sides.flatMap(x=>sides.flatMap(z=>[
      strut([x*3.4,1,z*3.4],[x,12,z],.32,PAL.copper),
      strut([x*3,2,z*3],[-x*2,7,z*2],.16,PAL.cream)
    ])),
    rbox(3.2,1.7,3.2,PAL.orange,[0,12,0]),rbox(4,2,2.6,PAL.slate,[0,1.8,3.6]),
    box(3,1.4,.2,PAL.dark,[0,1.7,4.95])
  ]);
  lights.well=merge([torus(1.48,.16,PAL.amber,[0,11,0],horizontal,1.6),box(3,.24,.3,PAL.cyan,[0,2.65,4.9])]);

  // Shared insulated deck, separate tower profiles and pipework. Merge
  // static parts by material for the construction preview and instancing.
  for(const kind of ['refinery','chemical','separator'] as const){
    const accent=kind==='refinery'?PAL.amber:kind==='chemical'?PAL.green:PAL.cyan;
    const towers=kind==='refinery'?[10,6,8]:kind==='chemical'?[5,5]:[8,8,8];
    const deck=[rbox(9.7,.8,9.7,PAL.charcoal,[0,.5,0]),rbox(9,.8,9,PAL.slate,[0,1.25,0])];
    const lamps=[box(7,.16,.16,accent,[0,1.46,4.5])];
    for(const [i,h] of towers.entries()){
      const x=(i-(towers.length-1)/2)*(towers.length===2?4:3),z=i%2?-1:1;
      const r=kind==='chemical'?1.83:1.22;
      deck.push(cyl(r,r,h,PAL.gunmetal,[x,1.5+h/2,z]),cyl(r*.7,r,.72,PAL.silver,[x,1.85+h,z]),
        ...[.12,.52,.9].map(u=>cyl(r+.12,r+.12,.32,PAL.steel,[x,1.5+h*u,z])),
        strut([x,h+2,z],[x,h+2,-3.6],.23,PAL.copper),strut([x,h+2,-3.6],[x,1.5,-3.6],.23,PAL.copper));
      lamps.push(torus(r+.03,.09,accent,[x,h+1.35,z],horizontal,1.3));
      if(kind==='separator')for(let k=0;k<4;k++)lamps.push(torus(r+.08,.08,accent,[x,3+k*1.4,z],horizontal));
      if(kind==='chemical')deck.push(sph(r*.91,PAL.teal,[x,h+1.5,z]));
    }
    for(const side of sides)deck.push(rbox(1.8,1.5,1.6,PAL.cream,[3*side,2.2,3.6]));
    bodies[kind]=merge(deck);
    lights[kind]=merge(lamps);
  }

  bodies.pump=merge([
    rbox(6.6,1,7.8,PAL.charcoal,[0,.65,0]),
    cyl(2.45,2.8,3.1,PAL.slate,[0,2.4,0]),
    cyl(2.5,2.5,.6,PAL.cream,[0,4,0]),
    cyl(1.6,1.95,.7,PAL.dark,[0,4.7,0]),
    ...sides.map(s=>rbox(.7,3.2,3.6,PAL.white,[s*2.55,2.5,0])),
    cyl(.87,.87,9,PAL.slate,[0,2.7,-4.6],horizontal),
    cyl(.96,1.32,3.3,PAL.charcoal,[0,1.45,-9]),
    sph(.98,PAL.cream,[0,2.7,-9]),
    ...[3,5,7].map(z=>torus(.94,.16,PAL.white,[0,2.7,-z],horizontal)),
    rbox(3.8,2.8,2.7,PAL.cream,[0,1.7,3.26]),
    box(2.9,1.95,.2,PAL.dark,[0,1.65,4.62]),
  ]);
  lights.pump=merge([
    torus(1.63,.18,0x56e7fc,[0,5,0],horizontal,1.5),
    torus(1.24,.13,0x56e7fc,[0,.53,-9],horizontal,1.5),
    box(2.8,.26,.25,0x6bf6fc,[0,2.85,4.58],undefined,1.5),
  ]);
  // ---------------------------------------------------------------- miner
  // Local -Z spans the ore field. Only the +Z end carries a discharge throat.
  bodies.miner = merge([
    rbox(5.5,1.2,7.4,PAL.charcoal,[0,0.65,0.7]),
    rbox(5.8,1,6.8,PAL.cream,[0,1.45,0.4]),
    cyl(2.6,2.85,1.7,PAL.slate,[0,2.6,0],undefined,24),
    cyl(2.25,2.6,0.5,PAL.orange,[0,3.65,0],undefined,24),
    cyl(1.5,1.7,1.4,PAL.dark,[0,4.4,0]),
    cyl(1.55,1.65,0.32,PAL.white,[0,5.1,0]),
    ...sides.flatMap(s=>[
      rbox(0.92,2.2,5.9,PAL.orange,[s*2.45,2.3,1]),
      box(0.94,0.3,3.2,PAL.white,[s*2.45,3.42,1.7]),
      ...place([
        rbox(1.7,1.6,4.7,PAL.white,[0,2.4,-2]),
        box(1.76,0.6,2.6,PAL.cobalt,[0,2.45,-2.7]),
        cyl(1,1.2,1.7,PAL.gunmetal,[0,1.45,-3.8]),
        cyl(0.79,0.79,0.38,PAL.amber,[0,3.3,-3.8]),
        ...[-1,0,1].map(j=>box(0.26,0.8,0.64,PAL.steel,[j*0.6,0.67,-4.64]))
      ],[s*1.6,0,-0.8],[0,-s*0.83,0]),
      box(0.48,2.2,1.8,PAL.light,[s*1.5,1.1,4.45]),
      ...[0,1,2].map(i=>box(0.9,0.16,0.18,PAL.dark,[s*2.45,3.63,1+i*0.65]))
    ]),
    box(3.5,0.42,1.8,PAL.amber,[0,2.26,4.45]),
    box(2.55,0.25,2,PAL.slate,[0,0.38,4.44]),
    box(2.5,1.35,0.15,PAL.charcoal,[0,1.27,4.14])
  ]);
  lights.miner = merge([
    box(2.3,0.23,0.12,PAL.amber,[0,2.25,5.38]),
    cyl(0.64,0.64,0.15,PAL.cyan,[0,5.33,0]),
    ...sides.map(s=>box(0.96,0.27,0.14,PAL.cyan,[s*4.53,2.83,-3.86],[0,-s*0.83,0]))
  ]);

  // ---------------------------------------------------------------- smelter
  bodies.smelter = merge([
    rbox(8.18, 0.56, 8.18, PAL.gunmetal, [0, 0.28, 0]),
    rbox(8, 2.02, 8, PAL.rust, [0, 1.42, 0]),
    rbox(7.48, 0.52, 7.48, PAL.copper, [0, 2.64, 0]),
    rbox(5.6, 2.6, 5.6, PAL.brick, [0, 4.18, 0]),
    rbox(5.98, 0.48, 5.98, PAL.cream, [0, 5.46, 0]),
    rbox(5.48, 0.44, 5.48, PAL.gunmetal, [0, 5.87, 0]),
    // Front firebox, hot roof vent and tapping apron.
    rbox(3.72, 2.16, 0.46, PAL.dark, [0, 4.1, 2.88]),
    rbox(3.22, 1.72, 0.25, PAL.copper, [0, 4.1, 3.17]),
    ...[-0.91, 0, 0.91].map(x => box(0.14, 1.45, 0.15, PAL.charcoal, [x, 4.1, 3.43])),
    cyl(1.4, 1.64, 0.46, PAL.rust, [0, 6.24, 0.66]),
    torus(1.08, 0.2, PAL.dark, [0, 6.46, 0.66], horizontal, 1, 6, 16),
    ...[-0.5, 0, 0.5].map(x => box(0.16, 0.14, 1.99, PAL.gunmetal, [x, 6.62, 0.66])),
    rbox(2.74, 1.52, 0.35, PAL.charcoal, [0, 1.54, 4]),
    ...place([
      box(2.25, 0.25, 1.56, PAL.dark),
      ...sides.map(s => box(0.22, 0.44, 1.56, PAL.copper, [s, 0.15, 0])),
    ], [0, 1.32, 4.34], [0.38, 0, 0]),
    ...sides.flatMap(s => [
      rbox(0.56, 1.74, 3.3, PAL.gunmetal, [s * 4.12, 1.48, 1.35]),
      ...[0.92, 1.28, 1.64, 2].map(y => box(0.26, 0.14, 2.75, PAL.steel, [s * 4.4, y, 1.35])),
      ...sides.map(t => rbox(0.62, 2.45, 0.62, PAL.rust, [s * 2.61, 4.08, t * 2.61])),
      ...[-1.38, 0, 1.38].map(z => box(0.28, 2.42, 0.24, PAL.copper, [s * 2.87, 4.05, z])),
    ]),
    // Banded stack with a recessed throat and a return pipe on the far side.
    cyl(1.01, 1.33, 6.5, PAL.gunmetal, [-2.2, 8.4, -2.2], undefined, 16),
    ...[6.45, 9.72, 10.92].map(y => cyl(1.36, 1.36, 0.34, PAL.rust, [-2.2, y, -2.2], undefined, 16)),
    cyl(1.34, 1.1, 0.5, PAL.copper, [-2.2, 11.62, -2.2], undefined, 16),
    cyl(1.19, 1.19, 0.12, PAL.charcoal, [-2.2, 11.89, -2.2], undefined, 16),
    torus(1.2, 0.17, PAL.steel, [-2.2, 11.96, -2.2], horizontal, 1, 6, 16),
    ...[-1.89, 1.6].flatMap(z => [
      cyl(0.42, 0.42, 4.45, PAL.copper, [3.17, 5.01, z]),
      sph(0.43, PAL.copper, [3.17, 7.22, z], 10, 6),
      ...[3.05, 6.57].map(y => cyl(0.55, 0.55, 0.24, PAL.steel, [3.17, y, z])),
    ]),
    cyl(0.42, 0.42, 3.49, PAL.copper, [3.17, 7.22, -0.145], horizontal),
  ]);
  lights.smelter = merge([
    ...sides.flatMap(s => [
      ...[3.44, 4.67].map(y => box(0.12, 0.23, 4.65, 0xff631d, [s * 2.81, y, 0], undefined, 3.9)),
      box(4.6, 0.25, 0.14, PAL.orange, [0, 4.05 + s * 0.64, -2.82], undefined, 3.3),
    ]),
    box(2.78, 1.26, 0.1, 0xff5b18, [0, 4.1, 3.3], undefined, 3.6),
    box(2.75, 0.42, 0.08, PAL.amber, [0, 3.83, 3.36], undefined, 3),
    box(1.86, 0.36, 0.08, PAL.orange, [0, 1.86, 4.18], undefined, 3.6),
    cyl(0.94, 0.94, 0.12, PAL.orange, [0, 6.47, 0.66], undefined, 16, 3.2),
    torus(0.89, 0.08, 0xff541c, [-2.2, 11.96, -2.2], horizontal, 3.2, 5, 16),
  ]);

  // ---------------------------------------------------------------- assembler
  bodies.assembler = merge([
    rbox(8.2, 0.56, 8.2, PAL.dark, [0, 0.28, 0]),
    rbox(8.2, 1.7, 8.2, PAL.navy, [0, 1.34, 0]),
    rbox(7.62, 0.44, 7.62, PAL.cobalt, [0, 2.42, 0]),
    rbox(7.25, 0.18, 7.25, PAL.gold, [0, 2.72, 0]),
    rbox(7.05, 1.46, 7.05, PAL.cream, [0, 3.52, 0]),
    rbox(6.66, 0.2, 6.66, PAL.cobalt, [0, 4.33, 0]),
    ...sides.flatMap(s => [
      rbox(0.34, 1.5, 3.7, PAL.slate, [s * 3.8, 2.0, 0]),
      ...[-1.24, 1.24].map(z => rbox(0.12, 1.04, 1.65, PAL.silver, [s * 3.99, 2.03, z])),
      ...sides.map(t => rbox(1.2, 0.45, 0.7, PAL.gunmetal, [s * 2.95, 2.0, t * 2.9])),
    ]),
    ...[-1.8, 2].flatMap((x, i): THREE.BufferGeometry[] => [
      cyl(i ? 1.72 : 2.28, i ? 1.72 : 2.28, 0.65, PAL.dark, [x, 5.06, i ? -0.35 : 0.32], undefined, 16),
      cyl(i ? 1.94 : 2.46, i ? 1.94 : 2.46, 0.26, i ? PAL.cobalt : PAL.copper, [x, 5.44, i ? -0.35 : 0.32], undefined, 16),
      torus(i ? 1.28 : 1.79, 0.11, PAL.gold, [x, 5.61, i ? -0.35 : 0.32], horizontal, 1, 8, 20),
      ...Array.from({ length: 8 }, (_, j) => {
        const a = j * Math.PI / 4;
        return cyl(0.12, 0.12, 0.16, PAL.silver, [x + Math.sin(a) * (i ? 1.57 : 1.99), 5.59, (i ? -0.35 : 0.32) + Math.cos(a) * (i ? 1.57 : 1.99)], undefined, 8);
      }),
    ]),
    cyl(0.73, 0.82, 0.94, PAL.slate, [-1.8, 5.75, 0.32], undefined, 12),
    cyl(0.44, 0.44, 0.52, PAL.gold, [-1.8, 6.45, 0.32], undefined, 12),
    // Shoulder plates and cable loops on the articulated arm.
    ...place([
      rbox(0.78, 2.7, 0.78, PAL.silver, [0, 1.35, 0]),
      cyl(0.52, 0.52, 0.38, PAL.gold, [0, 0.22, 0], horizontal),
      cyl(0.48, 0.48, 0.24, PAL.dark, [0, 2.5, 0], horizontal),
    ], [0.38, 5.65, -2.2], [0, 0, 0.28]),
    ...place([
      rbox(0.66, 2.52, 0.68, PAL.copper, [0, 1.26, 0]),
      box(0.14, 1.88, 0.7, PAL.gold, [0, 1.28, 0]),
      torus(0.45, 0.12, PAL.silver, [0, 0.23, 0], horizontal, 1, 6, 12),
    ], [1.36, 6.95, -1.74], [0, 0, -0.45]),
    sph(0.56, PAL.charcoal, [2.45, 6.34, -1.74], 12, 8),
    cyl(0.52, 0.52, 0.2, PAL.copper, [2.45, 6.36, -1.74], horizontal, 12),
    ...sides.flatMap((s): THREE.BufferGeometry[] => [
      rbox(0.9, 2.3, 3.1, PAL.gunmetal, [s * 4.33, 1.88, 0]),
      ...[-1.2, -0.6, 0, 0.6, 1.2].map(z => rbox(0.16, 1.94, 0.22, PAL.silver, [s * 4.82, 1.91, z])),
      box(0.64, 0.3, 0.22, PAL.cobalt, [s * 4.34, 3.14, 1.2]),
    ]),
    ...[-2.4, 2.4].flatMap(x => [-2.4, 2.4].map(z => sph(0.12, PAL.gold, [x, 4.52, z], 8, 5))),
  ]);
  lights.assembler = merge([
    torus(1.88, 0.12, PAL.cyan, [2, 5.68, -0.35], horizontal, 3, 6, 20),
    ...sides.flatMap(s => [
      box(5.3, 0.2, 0.22, PAL.cyan, [0, 4.17, s * 3.6], undefined, 3),
      ...[-1.2, 0, 1.2].map(x => sph(0.16, PAL.amber, [x, 2.55, s * 3.94], 8, 6, 3.2)),
    ]),
    sph(0.32, PAL.cyan, [2.45, 6.36, -2.05], 8, 6, 3.6),
    sph(0.2, PAL.amber, [2.7, 5.72, -1.74], 8, 6, 3.2),
  ]);

  // ---------------------------------------------------------------- lab
  bodies.lab = merge([
    rbox(8, 0.54, 8, PAL.navy, [0, 0.27, 0]),
    rbox(8, 1.18, 8, PAL.dark, [0, 1.13, 0]),
    rbox(7.38, 0.25, 7.38, PAL.cobalt, [0, 1.8, 0]),
    ...sides.flatMap(s => [
      rbox(6.8, 0.28, 0.52, PAL.silver, [0, 2.0, s * 3.31]),
      ...sides.map(t => cyl(0.3, 0.36, 0.26, PAL.gold, [s * 3.43, 2.1, t * 3.43], undefined, 10)),
    ]),
    cyl(3.3, 3.54, 0.72, PAL.teal, [0, 2.36, 0], undefined, 20),
    cyl(3.12, 3.3, 1.78, PAL.gunmetal, [0, 3.62, 0], undefined, 20),
    cyl(3.38, 3.38, 0.2, PAL.silver, [0, 4.57, 0], undefined, 20),
    cyl(2.88, 2.88, 0.54, PAL.navy, [0, 4.92, 0], undefined, 20),
    cyl(2.56, 2.62, 0.48, PAL.violet, [0, 5.34, 0], undefined, 20),
    torus(2.8, 0.08, PAL.copper, [0, 5.26, 0], horizontal, 1, 8, 28),
    // Raised pylon stems and illuminated instrument sockets.
    ...[[-3.2, -3.2], [3.2, -3.2], [-3.2, 3.2], [3.2, 3.2]].flatMap(([x, z]) => [
      rbox(0.96, 0.24, 0.96, PAL.steel, [x, 0.66, z]),
      rbox(0.72, 3.32, 0.72, PAL.silver, [x, 4.58, z]),
      box(0.16, 2.5, 0.16, PAL.violet, [x, 4.62, z]),
      sph(0.18, PAL.gold, [x, 6.34, z], 8, 6),
    ]),
    // Three interleaved, broad alloy hoops around the floating core.
    torus(2.6, 0.15, PAL.copper, [0, 7.74, 0], [1.15, 0.3, 0], 1, 8, 36),
    torus(2.6, 0.13, PAL.violet, [0, 7.74, 0], [1.15, 1.9, 0.4], 1, 8, 36),
    torus(2.35, 0.09, PAL.teal, [0, 7.74, 0], [0.35, 0.8, 0.2], 1, 8, 32),
    ...radial(8, 2.95, () => box(0.28, 1.1, 0.4, PAL.dark, [0, 3.4, 0])),
    ...radial(8, 3.1, () => cyl(0.1, 0.1, 0.12, PAL.silver, [0, 2.44, 0], undefined, 8)),
    box(0.12, 2.1, 0.12, PAL.copper, [3.68, 4.25, 1.85]),
    box(0.12, 0.9, 0.12, PAL.copper, [3.68, 5.72, 1.85]),
    cyl(0.25, 0.25, 0.38, PAL.slate, [3.68, 6.29, 1.85]),
  ]);
  lights.lab = merge([
    sph(1.76, PAL.violet, [0, 7.74, 0], 20, 14, 2.55),
    sph(0.62, 0xe6f5ff, [0.45, 8.17, 0.86], 12, 8, 2.8),
    torus(0.9, 0.085, PAL.pink, [0, 7.74, 0], [1.2, 0.4, 0], 2.8, 6, 22),
    ...sides.map(s => box(6.05, 0.08, 0.08, PAL.cyan, [0, 2.32, s * 3.93], undefined, 2.7)),
    ...[[-3.2, -3.2], [3.2, -3.2], [-3.2, 3.2], [3.2, 3.2]].map(([x, z]) => sph(0.22, PAL.cyan, [x, 6.45, z], 8, 6, 3)),
    sph(0.16, PAL.cyan, [3.68, 6.58, 1.85], 8, 6, 2.8),
  ]);

  // ---------------------------------------------------------------- wind turbine (tower only)
  bodies.wind = merge([
    cyl(1.9, 2.3, 1.2, PAL.slate, [0, 0.6, 0], undefined, 16),
    cyl(1.08, 1.9, 1.6, PAL.silver, [0, 1.94, 0], undefined, 16),
    cyl(1.96, 1.96, 0.2, PAL.teal, [0, 1.15, 0], undefined, 16),
    ...radial(8, 1.96, () => box(0.4, 0.66, 0.42, PAL.light, [0, 0.4, 0])),
    rbox(1.04, 1.64, 0.85, PAL.white, [0, 1.75, 1.42]),
    rbox(0.72, 1.2, 0.14, PAL.navy, [0, 1.77, 1.84]),
    cyl(0.62, 0.95, 13, PAL.white, [0, 8.6, 0], undefined, 16),
    ...[3.4, 7.2, 11.4].flatMap((y, i) => [
      cyl(1 - i * 0.1, 1 - i * 0.1, 0.46, PAL.teal, [0, y, 0], undefined, 16),
      cyl(0.99 - i * 0.1, 0.99 - i * 0.1, 0.12, PAL.slate, [0, y - 0.27, 0], undefined, 16),
    ]),
    // The ladder follows the taper on the service side of the tower.
    ...sides.map(s => strut([s * 0.3, 2.45, -1.04], [s * 0.3, 14.9, -0.73], 0.055, PAL.steel)),
    ...Array.from({ length: 22 }, (_, i) => box(0.66, 0.085, 0.1, PAL.slate, [0, 2.7 + i * 0.56, -1.03 + i * 0.014])),
    cyl(1, 0.8, 0.72, PAL.slate, [0, 14.7, 0]),
    rbox(1.98, 1.74, 3.5, PAL.white, [0, 15.6, 0.34], undefined, 1, 0.36),
    rbox(1.74, 1.52, 1.45, PAL.teal, [0, 15.6, -1.38]),
    ...sides.flatMap(s => [
      box(0.12, 0.32, 2.56, PAL.teal, [s * 0.96, 15.44, 0.28]),
      ...[-1.83, -1.57, -1.31].map(z => box(0.14, 0.74, 0.14, PAL.navy, [s * 0.86, 15.57, z], [0.2, 0, 0])),
    ]),
    cyl(0.61, 0.74, 0.9, PAL.dark, [0, 15.6, 2.28], horizontal),
    cyl(0.32, 0.38, 0.24, PAL.slate, [0, 16.5, 0.3]),
  ]);
  lights.wind = merge([
    sph(0.32, PAL.orange, [0, 16.75, 0.3], 8, 6, 3.2),
    box(0.44, 0.14, 0.08, PAL.cyan, [0, 2.08, 1.92], undefined, 2.8),
    ...sides.map(s => box(0.08, 0.14, 1.38, PAL.cyan, [s * 1.02, 15.44, 0.62], undefined, 2.9)),
    torus(0.91, 0.064, PAL.cyan, [0, 7.2, 0], horizontal, 2.4, 5, 16),
  ]);

  // Sweep and narrow each blade continuously through the painted tip bands.
  function bladeSection(start: number, end: number, hex: number) {
    const g = box(1, end - start, 0.22, hex, [0, (start + end) / 2, 0]);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = (p.getY(i) - 1.2) / 5.25;
      const chord = 1.12 - t * 0.74;
      const offset = p.getX(i) * chord;
      p.setX(i, offset + t * 0.54);
      p.setZ(i, p.getZ(i) + offset * 0.24);
    }
    g.computeVertexNormals();
    return g;
  }
  const blades = merge([
    ...[0, 1, 2].flatMap(i => place([
      cyl(0.34, 0.24, 0.98, PAL.steel, [0, 1, 0]),
      cyl(0.39, 0.39, 0.22, PAL.teal, [0, 1.13, 0]),
      bladeSection(1.22, 5.14, PAL.white),
      bladeSection(5.14, 5.92, PAL.teal),
      bladeSection(5.92, 6.14, PAL.white),
      bladeSection(6.14, 6.45, PAL.orange),
    ], [0, 0, 0], [0, 0, i * 2 * Math.PI / 3])),
    cyl(0.88, 1, 0.84, PAL.orange, [0, 0, 0], horizontal, 16),
    cyl(0.42, 0.7, 0.34, PAL.white, [0, 0, 0.56], horizontal, 16),
    cyl(0.27, 0.27, 0.1, PAL.teal, [0, 0, 0.74], horizontal, 12),
  ]);

  // ---------------------------------------------------------------- solar panel
  const panelCenter: V3 = [0, 4.6, 0];
  const panelTilt: V3 = [-0.45, 0, 0];
  const cells: THREE.BufferGeometry[] = [];
  for (let col = 0; col < 8; col++) {
    for (let row = 0; row < 4; row++) {
      const x = (col - 3.5) * 1.15;
      const z = (row - 1.5) * 1.56;
      const blue = [0x143979, 0x214995, 0x173572, 0x1e418b][(col + row * 3) % 4];
      cells.push(rbox(1.1, 0.1, 1.49, blue, [x, 0.213, z]));
    }
  }
  bodies.solar = merge([
    rbox(3.2, 0.6, 3.2, PAL.navy, [0, 0.3, 0]),
    cyl(1.04, 1.3, 0.35, PAL.slate, [0, 0.74, 0]),
    cyl(0.42, 0.66, 3.3, PAL.silver, [0, 2.47, 0]),
    cyl(0.72, 0.72, 0.24, PAL.orange, [0, 1.1, 0]),
    ...sides.map(s => strut([0, 1.8, 0], [s * 1.75, 4.02, 0], 0.13, PAL.steel)),
    rbox(1.06, 0.54, 0.6, PAL.light, [0.84, 0.82, 1.16]),
    ...place([
      // Drive axle and underside spars support the two banks of cells.
      cyl(0.45, 0.45, 4.4, PAL.dark, [0, -0.55, 0], [0, 0, Math.PI / 2]),
      rbox(10, 0.34, 7.2, PAL.silver),
      box(9.46, 0.07, 6.52, PAL.navy, [0, 0.16, 0]),
      ...cells,
      ...Array.from({ length: 8 }, (_, i) => box(0.029, 0.018, 6.15, 0x78a3d0, [(i - 3.5) * 1.15, 0.267, 0])),
      ...[-2.3, 0, 2.3].map(x => box(0.085, 0.14, 6.48, PAL.light, [x, 0.225, 0])),
      ...sides.flatMap(s => [
        rbox(0.32, 0.4, 5.86, PAL.slate, [s * 1.9, -0.32, 0]),
        box(9.44, 0.16, 0.14, PAL.steel, [0, 0.2, s * 3.22]),
        rbox(0.4, 0.44, 1.26, PAL.teal, [s * 4.83, 0, 0]),
        ...sides.map(t => box(0.75, 0.1, 0.34, PAL.orange, [s * 4.47, 0.18, t * 3.39])),
      ]),
    ], panelCenter, panelTilt),
  ]);
  lights.solar = merge([
    box(0.58, 0.16, 0.08, PAL.green, [0.84, 0.83, 1.46], undefined, 2.5),
    ...place(sides.flatMap(s => [
      box(5.85, 0.075, 0.11, PAL.cyan, [0, 0.18, s * 3.42], undefined, 2.1),
      box(0.14, 0.08, 0.86, PAL.cyan, [s * 4.84, 0.22, 0], undefined, 2.6),
    ]), panelCenter, panelTilt),
  ]);

  for(const kind of ['tower','relay'] as const){
    const large=kind==='relay',h=large?20:12,tint=large?PAL.amber:PAL.cyan;
    const decks=large?[6,12,18]:[5,10];
    bodies[kind]=merge([
      cyl(4.6,5.4,1.7,PAL.gunmetal,[0,.85,0],undefined,8),
      cyl(1.38,2.4,h,PAL.slate,[0,1+h/2,0]),
      ...radial(6,2.25,()=>rbox(.78,h-1,.68,PAL.cream,[0,h/2+.45,0])),
      ...radial(6,4,()=>rbox(2.4,2.6,1.5,PAL.steel,[0,2.4,0])),
      ...decks.flatMap(y=>[
        cyl(4.2,3.2,.82,PAL.dark,[0,y,0]),
        cyl(3.9,4.25,.46,PAL.cream,[0,y+.6,0]),
        ...radial(6,3.3,()=>rbox(1.8,1.28,1.5,large?PAL.copper:PAL.teal,[0,y+1.1,0]))
      ]),
      cyl(.75,1.8,2,PAL.silver,[0,h+1,0]),
      cyl(.12,.18,3,PAL.gunmetal,[0,h+3.1,0]),
      ...radial(3,3.65,()=>cyl(.18,.32,2.3,PAL.steel,[0,h+.5,0]))
    ]);
    lights[kind]=merge([
      ...decks.map(y=>torus(4.13,.12,tint,[0,y+.34,0],horizontal,2.4)),
      ...radial(6,4.76,()=>box(1.44,.18,.08,tint,[0,2.8,0],undefined,2.1)),
      sph(.26,tint,[0,h+4.65,0],8,5,3)
    ]);
  }
  bodies.storage=merge([
    rbox(8.4,4.3,8.4,PAL.slate,[0,2.3,0]),
    rbox(8.8,.6,8.8,PAL.steel,[0,.35,0]),
    rbox(8.8,.7,8.8,PAL.cream,[0,4.55,0]),
    rbox(6,.25,6,PAL.cobalt,[0,4.95,0]),
    ...[-1,1].flatMap(side=>[-1,1].flatMap(lane=>[
      rbox(2.4,2.5,.5,PAL.orange,[lane*2,2.1,side*4.2]),
      rbox(1.78,1.82,.58,PAL.charcoal,[lane*2,2.1,side*4.23]),
      rbox(.22,1.42,.64,PAL.slate,[lane*2,2.1,side*4.26]),
      rbox(.5,2.5,2.4,PAL.orange,[side*4.2,2.1,lane*2]),
      rbox(.58,1.82,1.78,PAL.charcoal,[side*4.23,2.1,lane*2]),
      rbox(.64,1.42,.22,PAL.slate,[side*4.26,2.1,lane*2]),
    ])),
    ...[-1,1].flatMap(side=>[-1,1].map(lane=>rbox(.68,4,.68,PAL.cream,[lane*4,2.5,side*4])))
  ]);
  lights.storage=merge([
    ...[-1,1].flatMap(side=>[-1,1].flatMap(lane=>[
      box(1.4,.12,.08,PAL.cyan,[lane*2,2.62,side*4.55],undefined,2.4),
      box(.08,.12,1.4,PAL.cyan,[side*4.55,2.62,lane*2],undefined,2.4),
    ]))
  ]);
  bodies.thermal=merge([
    rbox(8.8,1.1,8.8,PAL.gunmetal,[0,.55,0]),
    cyl(3.8,4.3,3.2,PAL.slate,[0,2.7,0],undefined,12),
    cyl(3.15,3.7,3.4,PAL.steel,[0,5.9,0],undefined,12),
    ...radial(8,3.9,()=>rbox(.7,2.2,.7,PAL.copper,[0,6.4,0])),
    rbox(5.4,2.2,5.4,PAL.navy,[0,8.4,0]),
    cyl(1.25,1.45,4.2,PAL.silver,[0,11.2,0],undefined,12),
    ...radial(6,3.4,()=>box(.65,1.8,.72,PAL.slate,[0,3.2,0]))
  ]);
  lights.thermal=merge([sph(1.7,PAL.orange,[0,8.3,0],12,8,2.4),...radial(8,3.9,()=>box(.22,1.8,.22,PAL.amber,[0,6.3,0],undefined,2.2))]);
  bodies.nuclear=merge([
    rbox(10,1.1,10,PAL.gunmetal,[0,.55,0]),
    cyl(4.5,5.3,2.1,PAL.silver,[0,2.1,0],undefined,16),
    cyl(4.1,4.4,3.2,PAL.slate,[0,4.7,0],undefined,16),
    torus(4.4,.28,PAL.copper,[0,3.1,0],horizontal,1,8,24),
    torus(4.25,.18,PAL.teal,[0,5.4,0],horizontal,1,8,24),
    cyl(3.4,3.8,1.2,PAL.steel,[0,6.9,0],undefined,16),
    ...radial(6,3.7,()=>rbox(.72,2,.72,PAL.silver,[0,4.2,0]))
  ]);
  lights.nuclear=merge([sph(1.3,PAL.green,[0,6.9,0],12,8,2.8),torus(4.4,.12,PAL.cyan,[0,3.1,0],horizontal,2.5,6,24)]);
  bodies.fusionPlant=merge([
    rbox(12,1.1,12,PAL.gunmetal,[0,.55,0]),
    cyl(5,5.8,2,PAL.silver,[0,2.2,0],undefined,20),
    cyl(4.45,4.9,3.2,PAL.slate,[0,4.8,0],undefined,20),
    ...radial(4,4.6,()=>cyl(.48,.7,4.2,PAL.steel,[0,5.1,0],undefined,12)),
    torus(4.8,.42,PAL.silver,[0,5.2,0],[1.08,.35,0],1,8,32),
    torus(4.8,.38,PAL.copper,[0,5.2,0],[.32,1.1,.42],1,8,32),
    sph(2.45,PAL.navy,[0,7,0],20,14),
    ...radial(8,3.6,()=>box(.34,1.5,.4,PAL.teal,[0,7.2,0]))
  ]);
  lights.fusionPlant=merge([sph(2.1,PAL.cyan,[0,7,0],20,14,3.2),torus(5,.16,PAL.amber,[0,5.2,0],[1.08,.35,0],2.6,6,32),torus(5,.14,PAL.violet,[0,5.2,0],[.32,1.1,.42],2.3,6,32)]);
  bodies.tank=merge([
    rbox(8.8,.9,8.8,PAL.gunmetal,[0,.45,0]),
    rbox(7.2,5.8,7.2,PAL.slate,[0,3.8,0]),
    rbox(7.5,.55,7.5,PAL.silver,[0,6.9,0]),
    ...[-1,1].flatMap(d=>[
      rbox(7.6,.28,.38,PAL.copper,[0,1.1,d*3.62]),rbox(.38,.28,7.6,PAL.copper,[d*3.62,1.1,0]),
      cyl(.3,.38,1.2,PAL.teal,[d*3.2,4.2,0],[Math.PI/2,0,0],10)
    ]),
    cyl(2.6,3,.3,PAL.teal,[0,7.2,0],undefined,16)
  ]);
  lights.tank=merge([rbox(5.4,.12,5.4,PAL.cyan,[0,6.99,0],undefined,2),...[-1,1].flatMap(d=>[box(.14,.12,6.4,PAL.cyan,[d*3.64,1.25,0],undefined,2),box(6.4,.12,.14,PAL.cyan,[0,1.25,d*3.64],undefined,2)])]);
  // ---------------------------------------------------------------- ejector
  bodies.ejector = merge([
    cyl(4.9, 5.1, 1.3, PAL.charcoal, [0, 0.65, 0], undefined, 8),
    cyl(4.4, 4.4, 0.16, PAL.gold, [0, 1.35, 0], undefined, 8),
    rbox(5.2, 2.0, 5.2, PAL.gunmetal, [0, 2.3, 0]),
    rbox(4.0, 1.0, 4.0, PAL.navy, [0, 3.8, 0]),
    rbox(3.4, 0.16, 3.4, PAL.copper, [0, 4.38, 0]),
    // rail cannon tube tilted up toward +Z
    cyl(1.45, 1.65, 13.0, PAL.silver, [0, 8.7, 0], [0.62, 0, 0], 14),
    cyl(1.62, 1.62, 0.8, PAL.gold, [0, 13.42, 3.37], [0.62, 0, 0], 14),
    cyl(1.08, 1.08, 0.5, PAL.charcoal, [0, 13.95, 3.75], [0.62, 0, 0], 14),
    // paired accelerator rails and barrel heat fins
    box(0.18, 10.8, 0.2, PAL.gold, [-1.4, 8.7, 0], [0.62, 0, 0]),
    box(0.18, 10.8, 0.2, PAL.gold, [1.4, 8.7, 0], [0.62, 0, 0]),
    ...[-1.0, -0.35, 0.35, 1.0].map((y) => rbox(3.35, 0.14, 0.18, PAL.gunmetal, [0, y + 8.7, y * 0.714], [0.62, 0, 0], 1, 0.06)),
    ...[-1.5, 1.5].flatMap((x) => [
      cyl(0.22, 0.22, 0.24, PAL.silver, [x, 5.1, -0.2], undefined, 8),
      cyl(0.22, 0.22, 0.24, PAL.silver, [x, 5.1, 0.9], undefined, 8),
    ]),
    // recoil pistons
    cyl(0.3, 0.3, 5.2, PAL.silver, [-1.7, 5.4, 0.3], [0.62, 0, 0], 8),
    cyl(0.3, 0.3, 5.2, PAL.silver, [1.7, 5.4, 0.3], [0.62, 0, 0], 8),
    ...[-1.7, 1.7].flatMap((x) => [
      cyl(0.46, 0.46, 0.2, PAL.gold, [x, 3.2, 0.3], [0.62, 0, 0], 8),
      cyl(0.46, 0.46, 0.2, PAL.gold, [x, 7.6, 0.3], [0.62, 0, 0], 8),
    ]),
    // side stabilizers
    rbox(1.2, 2.4, 3.0, PAL.gunmetal, [-3.0, 1.6, 0]), rbox(1.2, 2.4, 3.0, PAL.gunmetal, [3.0, 1.6, 0]),
    box(1.5, 0.16, 0.3, PAL.gold, [-3.0, 2.6, 0]), box(1.5, 0.16, 0.3, PAL.gold, [3.0, 2.6, 0]),
    ...[-3.7, 3.7].map((x) => box(0.14, 1.0, 0.14, PAL.silver, [x, 3.6, 0.8])),
  ]);
  lights.ejector = merge([
    torus(1.48, 0.16, PAL.cyan, [0, 6.6, -1.5], [0.62 + Math.PI / 2, 0, 0], 3.4, 8, 22),
    torus(1.48, 0.16, PAL.cyan, [0, 9.4, 0.5], [0.62 + Math.PI / 2, 0, 0], 3.4, 8, 22),
    torus(1.5, 0.18, PAL.amber, [0, 13.48, 3.41], [0.62 + Math.PI / 2, 0, 0], 3.8, 8, 22),
    box(0.2, 9.4, 0.12, PAL.cyan, [-1.45, 8.7, 0], [0.62, 0, 0], 2.8),
    box(0.2, 9.4, 0.12, PAL.cyan, [1.45, 8.7, 0], [0.62, 0, 0], 2.8),
    box(0.3, 1.2, 0.3, PAL.red, [-3.0, 3.3, 1.2], undefined, 2.8),
    box(0.3, 1.2, 0.3, PAL.red, [3.0, 3.3, 1.2], undefined, 2.8),
    ...[-1.35, 1.35].map((x) => sph(0.2, PAL.cyan, [x, 4.0, 1.9], 8, 6, 3.0)),
  ]);

  kitCache = { bodies, lights, blades, bladeHub: new THREE.Vector3(0, 15.6, 2.9) };
  return kitCache;
}

/** 阦╜绰口盘 */
