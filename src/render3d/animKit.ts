// Moving parts for Starloom's static building kit. All vertices are pivot-local.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAL } from './geoKit';

export type BuildingType = 'miner' | 'smelter' | 'assembler' | 'lab' | 'solar' | 'depot' | 'ejector';

export interface RotorPart {
  geometry: THREE.BufferGeometry;
  /** Bearing position in the unscaled building frame. */
  pivot: THREE.Vector3;
  axis: 'x' | 'y' | 'z';
  /** Signed radians per second at full speed. */
  speed: number;
  glow?: boolean;
  /** Initial phase in radians. */
  phase?: number;
  /** When present, the angle is sin(time * speed + phase) * pendulum. */
  pendulum?: number;
}

type V3 = [number, number, number];
const TAU = 2 * Math.PI;
const HALF_PI = Math.PI / 2;

function paint(geo: THREE.BufferGeometry, hex: number, boost = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const color = new THREE.Color(hex).multiplyScalar(boost);
  const rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(rgb, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

function rotor(pivot: V3, axis: RotorPart['axis'], speed: number, pieces: THREE.BufferGeometry[],
  options: Pick<RotorPart, 'glow' | 'phase' | 'pendulum'> = {}): RotorPart {
  const geometry = mergeGeometries(pieces, false);
  if (!geometry) throw new Error('animKit merge failed');
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return { geometry, pivot: new THREE.Vector3(...pivot), axis, speed, ...options };
}

function box(w: number, h: number, d: number, hex: number, pos: V3, boost = 1) {
  return paint(new THREE.BoxGeometry(w, h, d), hex, boost).translate(...pos);
}

function cyl(rt: number, rb: number, h: number, hex: number, y = 0, segments = 12) {
  return paint(new THREE.CylinderGeometry(rt, rb, h, segments), hex).translate(0, y, 0);
}

function ball(r: number, hex: number, pos: V3, boost = 1) {
  return paint(new THREE.SphereGeometry(r, 10, 6), hex, boost).translate(...pos);
}

/** Bend a subdivided strip around Y, with an optional rise from end to end. */
function arc(radius: number, depth: number, height: number, angle: number, hex: number, rise = 0, boost = 1) {
  const g = new THREE.BoxGeometry(1, height, depth, Math.ceil(angle * 6));
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i), a = t * angle, r = radius + p.getZ(i);
    p.setXYZ(i, r * Math.sin(a), p.getY(i) + rise * t, r * Math.cos(a));
  }
  return paint(g, hex, boost);
}

function miner() {
  // The diagonal braces pass within 1.96 of the shaft. Keep the cutters inside them.
  const collar = rotor([0, 4.4, 0], 'y', 2.2, [
    cyl(1.76, 1.76, 1.12, PAL.gunmetal, 0, 20),
    ...[0, 1, 2].flatMap(i => {
      const angle = i * TAU / 3;
      return [
        arc(1.82, 0.2, 0.32, 1.9, PAL.yellow, 0.93).rotateY(angle),
        arc(1.83, 0.2, 0.38, 0.34, PAL.silver, 0.17).rotateY(angle - 0.78).translate(0, -0.38, 0),
      ];
    }),
  ]);
  const beacon = rotor([0, 8.58, 0], 'y', -3.4, [
    arc(0.95, 0.24, 0.2, 1.5, PAL.amber, 0, 1.5),
    arc(0.95, 0.24, 0.2, 0.78, PAL.orange, 0, 1.4).rotateY(Math.PI),
  ], { glow: true, phase: 0.5 });
  return [collar, beacon];
}

function smelter() {
  // Let the orange vent show through the gaps between the pitched vanes.
  const fan = rotor([0, 6.88, 0.66], 'y', -4.2, [
    cyl(0.29, 0.35, 0.39, PAL.dark, -0.05),
    cyl(0.18, 0.21, 0.09, PAL.copper, 0.17, 8),
    ...Array.from({ length: 6 }, (_, i) => {
      const g = new THREE.BoxGeometry(0.4, 0.09, 0.79);
      const p = g.attributes.position;
      for (let j = 0; j < p.count; j++) {
        const z = p.getZ(j);
        p.setX(j, p.getX(j) * (0.8 + z) + 0.25 * z);
      }
      return paint(g, i === 0 ? PAL.orange : PAL.silver)
        .rotateZ(0.43).translate(0, 0, 0.61).rotateY(i * TAU / 6);
    }),
  ]);
  // The round face and bezel share the needle's pivot on the return pipe.
  const gauge = rotor([3.17, 7.22, 2.1], 'z', 1.35, [
    cyl(0.71, 0.48, 0.32, PAL.dark, -0.14, 24).rotateX(HALF_PI),
    cyl(0.65, 0.68, 0.09, PAL.copper, 0.05, 24).rotateX(HALF_PI),
    cyl(0.55, 0.55, 0.06, PAL.cream, 0.1, 24).rotateX(HALF_PI),
    box(0.115, 0.63, 0.05, PAL.red, [0, 0.13, 0.17]),
    cyl(0.11, 0.13, 0.08, PAL.charcoal, 0.2).rotateX(HALF_PI),
  ], { pendulum: 0.85, phase: 0.8 });
  return [fan, gauge];
}

/** A single toothed rim with an open centre and four inset spokes. */
function gear(teeth: number, pitch: number, hex: number) {
  const outline = new THREE.Shape();
  const bore = pitch * 0.72;
  for (let i = 0; i < teeth; i++) {
    for (const t of [-0.26, -0.16, 0.16, 0.26]) {
      const a = (i + t) * TAU / teeth;
      const r = pitch + (Math.abs(t) < 0.2 ? 0.13 : -0.17);
      const x = r * Math.cos(a), y = r * Math.sin(a);
      if (i === 0 && t === -0.26) outline.moveTo(x, y);
      else outline.lineTo(x, y);
    }
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, bore, 0, TAU, true);
  outline.holes.push(hole);
  const rim = new THREE.ExtrudeGeometry(outline, { depth: 0.32, bevelEnabled: false });
  return [
    paint(rim, hex).rotateX(-HALF_PI).translate(0, -0.16, 0),
    ...[0, 1, 2, 3].flatMap(i => [
      box(0.26, 0.22, bore, hex, [0, 0, bore / 2 + 0.06]).rotateY(i * HALF_PI),
      cyl(0.105, 0.105, 0.08, PAL.dark, 0.17, 6).translate(0, 0, bore + 0.14).rotateY(i * HALF_PI),
    ]),
  ];
}

function assembler() {
  // Pitch radii sum to the 3.8 axle spacing. Start the pinion half a tooth out.
  const wheel = rotor([-1.8, 6.02, 0.32], 'y', 1.2, [
    ...gear(20, 2.375, PAL.gold),
    cyl(0.82, 0.88, 0.37, PAL.copper),
  ]);
  const pinion = rotor([2, 6.02, 0.32], 'y', -2, [
    ...gear(12, 1.425, PAL.amber),
    cyl(0.44, 0.55, 0.7, PAL.dark, -0.13),
    cyl(0.29, 0.32, 0.14, PAL.gold, 0.26, 8),
    box(0.12, 0.05, 0.42, PAL.cobalt, [0, 0.34, 0]),
  ], { phase: Math.PI / 12 });
  const lamp = rotor([-1.8, 6.56, 0.32], 'y', 3.6, [
    arc(0.45, 0.1, 0.22, 1.85, PAL.cyan, 0, 1.55),
  ], { glow: true });
  return [wheel, pinion, lamp];
}

function lab() {
  const centre: V3 = [0, 7.74, 0];
  // Keep each orbit on its own spherical shell outside the three fixed hoops.
  function orbit(radius: number, tilt: number, hex: number, speed: number, phase: number) {
    const pieces = [0, Math.PI].flatMap(a => [
      paint(new THREE.TorusGeometry(radius, 0.09, 6, 14, 2.61), hex, 1.35).rotateZ(a),
      paint(new THREE.TorusGeometry(radius, 0.12, 6, 2, 0.34), PAL.white, 1.45).rotateZ(a + 2.61),
    ]);
    return rotor(centre, 'y', speed, pieces.map(g => g.rotateX(tilt)), { glow: true, phase });
  }
  return [
    orbit(2.94, 0.96, PAL.cyan, 0.83, 0),
    orbit(3.25, 2.2, PAL.purple, -0.56, 1.3),
    rotor(centre, 'y', 1.85, [
      ball(0.22, PAL.white, [0, 0, 3.68], 1.55),
      ball(0.13, PAL.cyan, [-0.42, 0, 3.66], 1.4),
      ball(0.08, PAL.teal, [-0.72, 0, 3.61], 1.3),
    ], { glow: true, phase: 2.4 }),
  ];
}

/** Azimuth bearing, shallow reflector and a separate luminous feed on the same shaft. */
function dish(pivot: V3, speed: number, trim: number, light: number, pendulum?: number) {
  const tilt = 0.88;
  const shell = new THREE.LatheGeometry([
    new THREE.Vector2(0.1, 0.23), new THREE.Vector2(0.5, 0.3),
    new THREE.Vector2(0.94, 0.53), new THREE.Vector2(0.94, 0.64),
    new THREE.Vector2(0.5, 0.41), new THREE.Vector2(0.1, 0.34),
  ], 16);
  return [
    rotor(pivot, 'y', speed, [
      cyl(0.16, 0.24, 1.58, PAL.slate, -0.73),
      cyl(0.31, 0.38, 0.21, trim, -1.29),
      cyl(0.3, 0.34, 0.19, trim, -0.09),
      cyl(0.2, 0.24, 0.42, PAL.dark, 0.16).rotateX(tilt),
      paint(shell, PAL.silver).rotateX(tilt),
      paint(new THREE.TorusGeometry(0.94, 0.065, 5, 16), trim)
        .rotateX(HALF_PI).translate(0, 0.59, 0).rotateX(tilt),
      cyl(0.06, 0.1, 0.76, PAL.dark, 0.7, 8).rotateX(tilt),
    ], { pendulum }),
    rotor(pivot, 'y', speed, [
      ball(0.16, light, [0, 1.1, 0], 1.5).rotateX(tilt),
    ], { glow: true, pendulum }),
  ];
}

function solar() {
  return dish([-4.05, 4.35, -3.02], 0.48, PAL.teal, PAL.amber);
}

function depot() {
  const hoist = rotor([1.94, 9.3, 0.6], 'z', 1.42, [
    cyl(0.36, 0.36, 0.6, PAL.dark).rotateX(HALF_PI),
    cyl(0.23, 0.23, 0.64, PAL.silver).rotateX(HALF_PI),
    ...[-1, 1].map(s => box(0.085, 1.46, 0.1, PAL.slate, [s * 0.25, -0.98, 0])),
    box(1.12, 0.48, 0.58, PAL.yellow, [0, -1.77, 0]),
    ...[-1, 0, 1].map(i => box(0.15, 0.46, 0.61, PAL.charcoal, [0, 0, 0])
      .rotateZ(-0.43).translate(i * 0.34, -1.77, 0)),
    paint(new THREE.TorusGeometry(0.28, 0.1, 6, 16, 1.6 * Math.PI), PAL.copper)
      .rotateZ(HALF_PI).translate(0, -2.28, 0),
  ], { pendulum: 0.3, phase: 0.65 });

  const mast: V3 = [-3.38, 7.66, 0.12];
  const scanner = rotor(mast, 'y', 2.35, [
    cyl(0.22, 0.36, 1.48, PAL.slate, -0.74),
    cyl(0.42, 0.46, 0.23, PAL.blue, -1.31),
    cyl(0.39, 0.39, 0.18, PAL.yellow, -0.23),
    box(2.02, 0.33, 0.43, PAL.dark, [0, 0, 0]),
    box(1.47, 0.12, 0.38, PAL.silver, [0, 0.2, 0]),
  ]);
  const lamps = rotor(mast, 'y', 2.35, [
    ...[-1, 1].map(s => box(0.32, 0.38, 0.48, PAL.amber, [s * 0.95, 0, 0], 1.55)),
  ], { glow: true });
  return [hoist, scanner, lamps];
}

function ejector() {
  // Horizontal rings follow the inclined centreline at their respective heights.
  function halo(y: number, radius: number, speed: number, hex: number, phase: number) {
    const z = (y - 8.7) * Math.tan(0.62);
    const pieces = [0, 1, 2].flatMap(i => [
      arc(radius, 0.14, 0.17, 1.46, hex, 0, 1.4).rotateY(i * TAU / 3),
      arc(radius, 0.23, 0.29, 0.22, PAL.white, 0, 1.55).rotateY(i * TAU / 3 + Math.sign(speed) * 0.93),
    ]);
    return rotor([0, y, z], 'y', speed, pieces, { glow: true, phase });
  }
  return [
    halo(11.9, 2.25, 1.7, PAL.cyan, 0),
    halo(13.4, 2.42, -2.25, PAL.amber, 0.9),
    ...dish([-3, 4.24, 0], 0.97, PAL.gold, PAL.cyan, 1.12),
  ];
}

let kitCache: Partial<Record<BuildingType, RotorPart[]>> | undefined;

export function getAnimKit(): Partial<Record<BuildingType, RotorPart[]>> {
  return kitCache ??= {
    miner: miner(),
    smelter: smelter(),
    assembler: assembler(),
    lab: lab(),
    solar: solar(),
    depot: depot(),
    ejector: ejector(),
  };
}
