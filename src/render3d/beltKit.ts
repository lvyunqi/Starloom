// Seamless conveyor-belt tiles: one flat textured deck per tile (full tile footprint, no gaps) + steel side rails.
// The deck texture is a flowing chevron pattern; stage.ts animates texture.offset.y every frame toward travel direction.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SPHERE_RADIUS } from '../geo/sphere';
import { MAP_W } from '../game/data';

/** World-space arc length of one tile along a meridian (also the equatorial east-west arc). */
export const BELT_TILE = (Math.PI * 2 * SPHERE_RADIUS) / MAP_W;   // ≈ 20.6 units
const HALF = BELT_TILE * 0.5 + 0.09;                                // slight overlap so neighbouring decks meet seamlessly

function paint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const gg = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex); const n = gg.attributes.position.count; const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  gg.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!gg.attributes.uv) gg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return gg;
}

/** Flat deck quad at y=0, local +Z = travel direction, UV: u across (x), v along travel (v increases with +Z). */
export function makeBeltDeckGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array([-HALF, 0, -HALF,  HALF, 0, -HALF,  HALF, 0, HALF,  -HALF, 0, -HALF,  HALF, 0, HALF,  -HALF, 0, HALF]);
  const uv = new Float32Array([0, 0,  1, 0,  1, 1,  0, 0,  1, 1,  0, 1]);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Low side rails that visually tie adjacent belt tiles together. */
export function makeBeltRailGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const railX = HALF - 0.55;
  for (const s of [-1, 1]) {
    const r = new THREE.BoxGeometry(1.0, 0.62, BELT_TILE + 0.3);
    r.translate(s * railX, 0.3, 0);
    parts.push(paint(r, s < 0 ? 0x5e7d9c : 0x53708d));
    const cap = new THREE.BoxGeometry(1.25, 0.16, BELT_TILE + 0.34);
    cap.translate(s * railX, 0.63, 0);
    parts.push(paint(cap, 0x93b9d6));
  }
  // cross ties at the tile boundary (pairs across tiles make a continuous ladder)
  for (const z of [-BELT_TILE / 2, BELT_TILE / 2]) {
    const t = new THREE.BoxGeometry(railX * 2, 0.22, 0.75); t.translate(0, 0.05, z);
    parts.push(paint(t, 0x36536e));
  }
  const g = mergeGeometries(parts, false)!;
  g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}

/** 256px procedural belt deck texture: dark steel plate, side frames, rivets, and three glowing chevrons pointing toward +V. */
export function makeBeltTexture(): THREE.CanvasTexture {
  const S = 256;
  const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
  const g = cv.getContext('2d')!;
  // base plate gradient (vertical bands for a subtle brushed feel)
  const bg = g.createLinearGradient(0, 0, S, 0);
  bg.addColorStop(0, '#2a4a68'); bg.addColorStop(0.5, '#1c3350'); bg.addColorStop(1, '#2a4a68');
  g.fillStyle = bg; g.fillRect(0, 0, S, S);
  // plate seams every 32 px vertically
  g.strokeStyle = 'rgba(8, 16, 28, 0.55)'; g.lineWidth = 2;
  for (let y = 0; y < S; y += 32) { g.beginPath(); g.moveTo(26, y + 0.5); g.lineTo(S - 26, y + 0.5); g.stroke(); }
  // inner lane slightly darker
  const lane = g.createLinearGradient(36, 0, S - 36, 0);
  lane.addColorStop(0, 'rgba(8,16,28,0.38)'); lane.addColorStop(0.5, 'rgba(18,32,52,0.12)'); lane.addColorStop(1, 'rgba(8,16,28,0.38)');
  g.fillStyle = lane; g.fillRect(30, 0, S - 60, S);
  // side frames
  for (const x0 of [0, S - 22]) {
    const sf = g.createLinearGradient(x0, 0, x0 + 22, 0);
    sf.addColorStop(0, '#7092b2'); sf.addColorStop(0.5, '#4d6c8c'); sf.addColorStop(1, '#384f6a');
    g.fillStyle = sf; g.fillRect(x0, 0, 22, S);
    g.fillStyle = 'rgba(190, 230, 255, 0.65)'; g.fillRect(x0 + (x0 === 0 ? 19 : 0), 0, 3, S);
    // rivets
    g.fillStyle = 'rgba(12, 22, 36, 0.75)';
    for (let y = 12; y < S; y += 32) { g.beginPath(); g.arc(x0 + 11, y, 3.4, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(200, 235, 255, 0.45)';
    for (let y = 12; y < S; y += 32) { g.beginPath(); g.arc(x0 + 10, y - 1, 1.2, 0, Math.PI * 2); g.fill(); }
  }
  // glowing chevrons (3 per tile, evenly spaced; pointing up the canvas = +V)
  for (let i = 0; i < 3; i++) {
    const yc = (i + 0.5) * (S / 3);
    const drawChevron = (w: number, stroke: string, glow: number, blurColor: string) => {
      g.save(); g.lineJoin = 'miter'; g.lineCap = 'butt'; g.lineWidth = w; g.strokeStyle = stroke;
      g.shadowColor = blurColor; g.shadowBlur = glow;
      g.beginPath(); g.moveTo(62, yc + 30); g.lineTo(128, yc - 22); g.lineTo(194, yc + 30); g.stroke();
      g.restore();
    };
    drawChevron(20, 'rgba(40, 150, 200, 0.55)', 18, 'rgba(60,190,255,0.8)');
    drawChevron(13, '#5fe6ff', 14, 'rgba(95,230,255,0.95)');
    drawChevron(4, '#e9fdff', 4, 'rgba(220,250,255,0.9)');
    // dark under-edge to fake depth
    g.save(); g.lineWidth = 2; g.strokeStyle = 'rgba(4, 14, 24, 0.7)'; g.lineJoin = 'miter';
    g.beginPath(); g.moveTo(62, yc + 41); g.lineTo(128, yc - 11); g.lineTo(194, yc + 41); g.stroke(); g.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
