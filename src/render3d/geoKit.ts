// Procedural low-poly building geometries. Pure three.js, no other deps except BufferGeometryUtils.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const TILE_ALT = 0.35;

function paint(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const color = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = color.r; arr[i * 3 + 1] = color.g; arr[i * 3 + 2] = color.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

function box(w: number, h: number, d: number, hex: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  if (ry) g.rotateY(ry);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return paint(g, hex);
}

function cyl(rTop: number, rBot: number, h: number, hex: number, seg = 10, x = 0, y = 0, z = 0, rx = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return paint(g, hex);
}

function cone(r: number, h: number, hex: number, seg = 8, x = 0, y = 0, z = 0, rx = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg);
  if (rx) g.rotateX(rx);
  if (rz) g.rotateZ(rz);
  g.translate(x, y, z);
  return paint(g, hex);
}

function sph(r: number, hex: number, x = 0, y = 0, z = 0, ws = 12, hs = 8): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, ws, hs);
  g.translate(x, y, z);
  return paint(g, hex);
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  if (!g) throw new Error('merge failed');
  g.computeBoundingSphere();
  return g;
}

export interface BuildingKit {
  /** static body parts, local +Y up, origin at tile centre on the surface */
  bodies: Record<string, THREE.BufferGeometry>;
  /** for wind turbines: rotating blades in a separate instanced mesh (pivot at local origin = hub) */
  blades: THREE.BufferGeometry;
  /** blade hub position in local/building space */
  bladeHub: THREE.Vector3;
}

let kitCache: BuildingKit | null = null;

export function getBuildingKit(): BuildingKit {
  if (kitCache) return kitCache;
  const bodies: Record<string, THREE.BufferGeometry> = {};

  // miner: steel base, drill cone, amber tip
  bodies['miner'] = merge([
    box(9, 1.6, 9, 0x4b5a70, 0, 0.8, 0),
    box(6.4, 1.4, 6.4, 0x8296ac, 0, 2.3, 0),
    cyl(1.0, 2.6, 4.2, 0xb4c4d6, 8, 0, 5.0, 0),
    cone(1.0, 1.6, 0xffb347, 8, 0, 7.9, 0),
    box(1.2, 2.6, 1.2, 0x64758c, 3.2, 3.4, -3.2),
  ]);

  // smelter: brick body, chimney, glowing core
  bodies['smelter'] = merge([
    box(9.5, 3.6, 9.5, 0x5d4a47, 0, 1.8, 0),
    box(7.6, 1.2, 7.6, 0x7c625d, 0, 4.0, 0),
    box(4.4, 1.2, 4.4, 0xff8a3d, 0, 4.7, 0),
    cyl(1.5, 1.8, 6.2, 0x8a726c, 10, 3.0, 6.4, 2.6),
    cyl(1.9, 1.9, 0.8, 0x4a3a38, 10, 3.0, 9.7, 2.6),
  ]);

  // assembler: slate body with two gear discs
  bodies['assembler'] = merge([
    box(9.6, 2.8, 9.6, 0x3b4d66, 0, 1.4, 0),
    box(8.4, 1.6, 8.4, 0x516885, 0, 3.6, 0),
    cyl(2.4, 2.4, 1.0, 0xf0c75a, 10, -2.3, 5.2, 0),
    cyl(1.9, 1.9, 1.0, 0x6fa8dc, 8, 2.4, 4.9, 0.5),
    cyl(0.9, 0.9, 1.6, 0x2a3648, 8, -2.3, 6.0, 0),
  ]);

  // lab: teal body with glowing purple dome
  bodies['lab'] = merge([
    box(8.6, 3.4, 8.6, 0x2f4b55, 0, 1.7, 0),
    box(7.0, 1.1, 7.0, 0x3d6673, 0, 3.9, 0),
    sph(2.7, 0x9b7bff, 0, 5.6, 0, 10, 6),
    cyl(3.1, 3.1, 0.5, 0x6b52c7, 10, 0, 4.6, 0),
    cyl(0.5, 0.5, 2.6, 0xd8d0ff, 6, 2.9, 4.6, 2.6),
  ]);

  // wind turbine: tower only (blades a separate instanced mesh)
  bodies['wind'] = merge([
    cyl(0.7, 1.3, 12.5, 0xd9dee6, 8, 0, 6.25, 0),
    box(2.6, 1.4, 2.6, 0x8892a3, 0, 0.7, 0),
    box(1.2, 1.2, 2.2, 0x59657a, 0, 12.6, 0.7),
  ]);
  const bladeParts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const b = box(0.7, 6.2, 0.18, 0xf2f5fa, 0, 3.2, 0);
    b.rotateZ((i * 2 * Math.PI) / 3);
    bladeParts.push(b);
  }
  bladeParts.push(cyl(0.7, 0.7, 0.7, 0x9aa5b5, 8, 0, 0, 0, Math.PI / 2));
  const blades = merge(bladeParts);

  // solar panel: tilted dark blue panel on stand
  bodies['solar'] = merge([
    box(9.0, 0.5, 7.0, 0x1d3f7a, 0, 4.2, 0, -0.42),
    box(9.0, 0.22, 7.0, 0x2f6fc4, 0, 4.45, 0.05, -0.42),
    cyl(0.5, 0.7, 3.2, 0x6f7c8f, 6, 0, 1.6, 0),
    box(3.6, 0.6, 3.6, 0x39495e, 0, 0.3, 0),
  ]);

  // depot: cargo box with orange roof
  bodies['depot'] = merge([
    box(10.2, 3.0, 10.2, 0x37526a, 0, 1.5, 0),
    box(9.0, 1.4, 9.0, 0x4b6e8c, 0, 3.7, 0),
    box(9.8, 0.6, 9.8, 0xffb14d, 0, 4.7, 0),
    box(2.2, 1.2, 2.2, 0xffd58a, -3.6, 5.4, -3.6),
    box(2.2, 1.2, 2.2, 0xffd58a, 3.6, 5.4, 3.6),
  ]);

  // ejector: base + upward tilted launch tube
  bodies['ejector'] = merge([
    box(9.0, 2.2, 9.0, 0x3a3f5c, 0, 1.1, 0),
    box(6.4, 2.0, 6.4, 0x555e85, 0, 3.2, 0),
    cyl(1.5, 1.9, 11.0, 0xc8d4e8, 10, 0, 7.4, 0, 0.55),
    cyl(1.7, 1.7, 1.2, 0xffa64d, 10, 0, 9.4, 3.6, 0.55),
    cyl(1.4, 1.4, 1.2, 0x7fe3ff, 10, 0, 7.6, 1.0, 0.55),
  ]);

  kitCache = { bodies, blades, bladeHub: new THREE.Vector3(0, 12.6, 2.0) };
  return kitCache;
}

/** Inverted-hull style outline geometry helper: returns scaled-back geometry for a silhouette. Skipped in v1. */
