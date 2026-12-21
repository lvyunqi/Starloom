// Moving parts for Starloom's static building kit. All vertices are pivot-local.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PAL } from './geoKit';

export type BuildingType = 'miner' | 'smelter' | 'assembler' | 'well' | 'solar' | 'tower'|'relay' | 'ejector';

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

function rod(a: V3, b: V3, radius: number, hex: number) {
  const start = new THREE.Vector3(...a);
  const axis = new THREE.Vector3(...b).sub(start);
  const mid = start.clone().addScaledVector(axis, .5);
  return paint(new THREE.CylinderGeometry(radius, radius, axis.length(), 8), hex)
    .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize()))
    .translate(mid.x, mid.y, mid.z);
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
  const beacon = rotor([0, 5.36, 0], 'y', -3.4, [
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

function assembler() {
  // Two opposing heads sweep the work surface under a rotating scan arc.
  const parts=[cyl(1.18,1.4,.66,PAL.copper,0,12)];
  for(const s of [-1,1]) parts.push(
    box(4.7,.58,.85,PAL.silver,[s*3,0,0]),
    box(1.26,1.1,1.35,PAL.amber,[s*5.48,-.23,0]),
    cyl(.37,.28,.86,PAL.gunmetal,-1.1).translate(s*5.48,0,0));
  return [rotor([0,7.86,0],'y',.86,parts),
    rotor([0,6.28,0],'y',-1.4,[arc(4.67,.18,.3,1.86,PAL.cyan,0,2.1)],{glow:true})];
}

/** Large articulated pumpjack. The beam rocks slowly and the two crank
 * counterweights rotate independently around the drive shaft. */
function well() {
  const beam = rotor([0,7.65,0], 'z', .68, [
    box(7.45,.72,1.05,PAL.gunmetal,[0,0,0]),
    box(6.9,.13,1.12,PAL.dark,[0,.39,0]),
    box(6.85,.14,.12,PAL.silver,[0,.43,-.58]),
    box(6.85,.14,.12,PAL.silver,[0,.43,.58]),
    rod([-2.3,-.34,-.62],[2.15,-.34,-.62],.08,PAL.silver),
    rod([-2.3,-.34,.62],[2.15,-.34,.62],.08,PAL.silver),
    box(1.12,2.05,1.3,PAL.orange,[-3.55,-.62,0]),
    box(.18,1.72,1.42,PAL.silver,[-3.02,-.74,0]),
    box(.76,1.12,1.02,PAL.silver,[-3.55,-1.97,0]),
    rod([-3.55,-2.0,0],[-3.55,-4.05,0],.11,PAL.silver),
    rod([2.45,-.15,.68],[2.45,-5.05,.68],.12,PAL.silver),
    rod([2.45,-.15,-.68],[2.45,-5.05,-.68],.12,PAL.silver),
  ], { pendulum:.14, phase:.3 });
  const beamGlow = rotor([0,7.65,0], 'z', .68, [
    box(5.65,.07,.055,PAL.cyan,[.1,.39,-.55],1.7),
    box(.62,.48,.06,PAL.amber,[-3.55,-.65,-.67],1.45),
  ], { glow:true, pendulum:.14, phase:.3 });
  const crank = rotor([2.65,2.8,0], 'z', -1.15, [
    paint(new THREE.CylinderGeometry(.88,.88,.25,20),PAL.dark).rotateX(HALF_PI),
    paint(new THREE.TorusGeometry(.78,.08,8,20),PAL.silver),
    box(1.42,.62,.38,PAL.orange,[0,.6,0]),
    box(1.42,.62,.38,PAL.orange,[0,-.6,0]),
    box(.22,1.75,.42,PAL.silver,[0,0,0]),
  ]);
  return [beam,beamGlow,crank];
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

function trafficBeacon(h:number,tint:number){
  return [rotor([0,h,0],'y',.65,[
    ...[0,1,2].map(i=>arc(3.2,.14,.16,.68,tint,0,1.6).rotateY(i*TAU/3))
  ],{glow:true})];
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
    well: well(),
    solar: solar(),
    tower:trafficBeacon(14,PAL.cyan),relay:trafficBeacon(22,PAL.amber),
    ejector: ejector(),
  };
}
