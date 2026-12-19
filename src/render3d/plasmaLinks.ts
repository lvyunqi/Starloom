import * as THREE from 'three';
import {VisibleRanges,type SurfaceView} from './visibility';
import type {Tile} from '../game/types';
import {tilePoint} from '../geo/sphere';
import {MAP_W} from '../game/data';
import {offset} from '../game/layout';
import type {Site} from '../game/powerGrid';

const terminal = (t: Site) => t.type === 'spaceRelay' || t.type === 'pylon' ? 19 :
  t.type === 'wind' ? 12 : t.type === 'pole' ? 10 : 5;

// Both preview dashes and installed links follow the same arc across the date seam.
export function linkPath(a: Site, b: Site) {
  const dx = offset(a.x,b.x), dy = b.y-a.y, len = Math.hypot(dx,dy);
  const start = terminal(a), end = terminal(b);
  const point = (f: number, side = 0) => tilePoint(
    MAP_W-1-(a.x+dx*f-side*dy/len), a.y+dy*f+side*dx/len,
    start*(1-f)+end*f+1.6*Math.sin(f*Math.PI)
  );
  return {steps: Math.ceil(len*1.8), point};
}

// Expand a shared strip in view space so the filament stays visible at grazing angles.
const vertexShader = `
  attribute vec3 along;
  varying vec2 vFlow;
  void main() {
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    vec3 tangent = mat3(modelViewMatrix) * along;
    vec2 side = cross(p.xyz, tangent).xy;
    p.xy += side * inversesqrt(max(dot(side, side), 0.00001)) * uv.y * 0.78;
    vFlow = uv;
    gl_Position = projectionMatrix * p;
  }
`;

const fragmentShader = `
  uniform float uTime;
  varying vec2 vFlow;
  void main() {
    // A soft leading edge and a longer wake ride over an unbroken blue core.
    float d = fract(vFlow.x - uTime * 0.24 + 0.5) - 0.5;
    float wave = 1.0 - smoothstep(0.0, 1.0, max(-d * 3.6, d * 15.0));
    float r = abs(vFlow.y);
    float core = 1.0 - smoothstep(0.0, 0.48, r);
    float glow = (1.0 - r) * (1.0 - r);
    float alpha = core * (0.036 + 0.065 * wave) + glow * (0.019 + 0.045 * wave);
    vec3 tint = mix(vec3(0.055, 0.42, 0.92), vec3(0.28, 0.90, 1.0), wave);
    gl_FragColor = vec4(tint, alpha);
    #include <colorspace_fragment>
  }
`;

export class PlasmaLinks {
  readonly mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms: {uTime: {value: 0}},
    transparent: true, side: THREE.DoubleSide, forceSinglePass: true,
    depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
  }));
  private edges?: [Tile, Tile][];
  private hidden = new Set<Tile>();
  private positions: number[] = [];
  private directions: number[] = [];
  private uv: number[] = [];
  private indices: number[] = [];
  private ranges?:VisibleRanges<{start:number}>;

  constructor() {
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  update(time: number, edges: [Tile, Tile][], hidden: Set<Tile>, view?:SurfaceView) {
    this.mesh.material.uniforms.uTime.value = time;
    this.sync(edges,hidden);
    if(view&&this.ranges?.update(view)) this.mesh.visible=this.mesh.geometry.drawRange.count>0;
  }

  private sync(edges:[Tile,Tile][],hidden:Set<Tile>) {
    // powerReport retains the edge list until topology changes. Preview movement,
    // selection and fluctuating generator output don't invalidate installed links.
    if (edges === this.edges && hidden.size === this.hidden.size &&
        (!hidden.size || [...hidden].every(t => this.hidden.has(t)))) return;
    this.edges = edges;
    this.hidden = hidden;
    const ranges:{start:number}[]=[];
    for (const [a, b] of edges) if (!hidden.has(a) && !hidden.has(b)) {
      ranges.push({start:this.indices.length/3});
      this.strip(a,b);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('along', new THREE.Float32BufferAttribute(this.directions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setIndex(this.indices);
    this.ranges=new VisibleRanges(geo,ranges,1);
    this.mesh.geometry.dispose();
    this.mesh.geometry = geo;
    this.mesh.visible = this.indices.length > 0;
    this.positions = []; this.directions = []; this.uv = []; this.indices = [];
  }

  private strip(a: Tile, b: Tile) {
    const {steps, point} = linkPath(a, b);
    if (!steps) return;
    let phase = (a.x*.137 + a.y*.071 + b.x*.083 + b.y*.043) % 1;
    let prev = point(0), current = prev;
    for (let i = 0; i <= steps; i++) {
      const next = i === steps ? current : point((i + 1) / steps);
      const dx = next[0] - prev[0], dy = next[1] - prev[1], dz = next[2] - prev[2];
      const k = this.positions.length / 3;
      this.positions.push(...current, ...current);
      this.directions.push(dx, dy, dz, dx, dy, dz);
      this.uv.push(phase, -1, phase, 1);
      if (i < steps) this.indices.push(k, k+2, k+1, k+1, k+2, k+3);
      // Space pulses by world distance, independent of span and latitude.
      phase += Math.hypot(next[0]-current[0], next[1]-current[1], next[2]-current[2]) / 120;
      prev = current;
      current = next;
    }
  }
}
