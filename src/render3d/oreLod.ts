// Low-poly ore silhouettes used for tiles far from the robot (LOD). ~80 triangles per tile.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { OreId } from './oreKit';

const PALETTE: Record<OreId, [number, number, number, number]> = {
  titanium_ore: [0x463960,0x7166a1,0xbfa8e7,0xa592cd],
  oil: [0x191225,0x51307c,0x9454bd,0x431558],
  water: [0x236b8c,0x60cce0,0x3ab3cb,0x88ebff],
  iron_ore: [0x33404f, 0x7f95b0, 0xa8bcd3, 0x8ea3bd],
  copper_ore: [0x33423d, 0xb85b2e, 0xe88a45, 0xd9783a],
  coal: [0x11161d, 0x262e3a, 0x3d4858, 0x2f3846],
  stone: [0x5f584c, 0x9b917f, 0xc4bcaa, 0xb8b0a0],
};

function colored(geo: THREE.BufferGeometry, hex: number, gain: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex).multiplyScalar(gain);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

function lump(geo: THREE.BufferGeometry, hex: number, pos: [number, number, number], rot: [number, number, number], scale: [number, number, number], gain = 1): THREE.BufferGeometry {
  geo.scale(scale[0], scale[1], scale[2]);
  geo.rotateX(rot[0]); geo.rotateY(rot[1]); geo.rotateZ(rot[2]);
  geo.translate(pos[0], pos[1], pos[2]);
  return colored(geo, hex, gain);
}

let cache: Record<OreId, THREE.BufferGeometry> | null = null;
export function getFarOreGeometry(): Record<OreId, THREE.BufferGeometry> {
  if (cache) return cache;
  const build = (id: OreId): THREE.BufferGeometry => {
    const [host, a, b, c] = PALETTE[id];
    const parts: THREE.BufferGeometry[] = [];
    // flattened dark host shelf so the vein reads as continuous tiled ground
    parts.push(lump(new THREE.IcosahedronGeometry(1, 0), host, [0.3, -0.35, 0.1], [0.2, 0.4, 0.1], [8.2, 1.15, 7.8], 0.86));
    parts.push(lump(new THREE.IcosahedronGeometry(1, 0), host, [-5.6, 0.0, 3.8], [0.4, 1.2, 0.2], [3.4, 1.5, 3.1], 0.95));
    parts.push(lump(new THREE.DodecahedronGeometry(1, 0), a, [-2.0, 1.1, -0.9], [0.5, 0.3, 0.25], [3.5, 2.6, 3.0], 1.0));
    parts.push(lump(new THREE.IcosahedronGeometry(1, 0), b, [2.9, 1.0, -2.4], [0.3, 1.1, 0.4], [2.7, 2.1, 2.4], 0.96));
    parts.push(lump(new THREE.DodecahedronGeometry(1, 0), c, [2.2, 0.9, 3.4], [0.7, 0.2, 0.15], [2.4, 1.8, 2.2], 0.92));
    parts.push(lump(new THREE.IcosahedronGeometry(1, 0), a, [-5.6, 1.0, 3.6], [0.2, 0.9, 0.3], [1.6, 1.4, 1.5], 1.04));
    const g = mergeGeometries(parts, false)!;
    g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  };
  cache = { oil:build('oil'),water:build('water'),titanium_ore:build('titanium_ore'),iron_ore: build('iron_ore'), copper_ore: build('copper_ore'), coal: build('coal'), stone: build('stone') };
  return cache;
}
