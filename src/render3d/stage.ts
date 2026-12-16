// Three.js stage: planet, buildings, belts, items, effects and the Dyson-sphere view.
import * as THREE from 'three';
import { MAP_W, MAP_H, DIRS, ITEMS, START_X, START_Y } from '../game/index';
import { tileDir as _tileDir, tilePoint as _tilePoint, tileQuat as _tileQuat, beltQuat as _beltQuat, raySpherePick, sphericalLerp, SPHERE_RADIUS } from '../geo/sphere';

// The planet is viewed from outside; to make +x (east) appear to the RIGHT on screen when the camera is centered on a
// tile, we map grid x through a mirror (sphere longitude decreases as grid x increases). All sim code keeps normal
// grid coordinates; only this rendering layer flips x and the east/west belt direction.
const SX = (x: number) => MAP_W - 1 - x;
const flipDir = (d: number) => (d === 1 ? 3 : d === 3 ? 1 : d);
function tileDir(x: number, y: number) { return _tileDir(SX(x), y); }
function tilePoint(x: number, y: number, altitude = 0) { return _tilePoint(SX(x), y, altitude); }
function tileQuat(x: number, y: number) { return _tileQuat(SX(x), y); }
function beltQuat(x: number, y: number, dir: number) { return _beltQuat(SX(x), y, flipDir(dir)); }
import { getBuildingKit, TILE_ALT } from './geoKit';

const TILE_LIFT = 0.18;
const TILE_SHRINK = 0.975;
const ITEM_ALT = 2.3;

export interface OrbitState { yaw: number; pitch: number; dist: number }

function hexColor(hex: string): THREE.Color { return new THREE.Color(hex); }

const ORE_COLORS: Record<string, number> = {
  iron_ore: 0x7f93a8, copper_ore: 0xb96a3d, coal: 0x39414f, stone: 0x9c9482,
};
const GROUND_A = 0x16253c, GROUND_B = 0x1a2b45;

export class OrbitCamera {
  yaw: number; pitch: number; dist: number;
  yawV = 0; pitchV = 0;
  minDist = 130; maxDist = 760; minPitch = 0.05; maxPitch = 1.45;
  constructor(yaw: number, pitch: number, dist: number) { this.yaw = yaw; this.pitch = pitch; this.dist = dist; }
  apply(camera: THREE.PerspectiveCamera) {
    const cp = Math.cos(this.pitch);
    camera.position.set(this.dist * cp * Math.cos(this.yaw), this.dist * Math.sin(this.pitch), this.dist * cp * Math.sin(this.yaw));
    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
  }
  rotate(dx: number, dy: number) { // pixels moved
    const k = 0.0052 * (this.dist / 300);
    this.yaw -= dx * k;
    this.pitch += dy * k;
    this.pitch = Math.min(this.maxPitch, Math.max(this.minPitch, this.pitch));
    this.yawV = -dx * k; this.pitchV = dy * k;
  }
  zoomBy(factor: number) { this.dist = Math.min(this.maxDist, Math.max(this.minDist, this.dist * factor)); }
  update(dt: number) {
    if (Math.abs(this.yawV) > 1e-5 || Math.abs(this.pitchV) > 1e-5) {
      this.yaw += this.yawV; this.pitch = Math.min(this.maxPitch, Math.max(this.minPitch, this.pitch + this.pitchV));
      const decay = Math.pow(0.02, dt); // fast damping
      this.yawV *= decay; this.pitchV *= decay;
    }
  }
  centerOn(lon: number, lat: number) { this.yaw = lon; this.pitch = Math.min(this.maxPitch, Math.max(this.minPitch, lat + 0.22)); this.yawV = 0; this.pitchV = 0; }
}

export function tileLonLat(x: number, y: number): { lon: number; lat: number } {
  const lon = ((SX(x) + 0.5) / MAP_W) * Math.PI * 2;
  const lat = (((y + 0.5) / MAP_H) - 0.5) * (96 * Math.PI / 180);
  return { lon, lat };
}

interface InstanceSet { mesh: THREE.InstancedMesh | null }

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  orbit: OrbitCamera;
  canvas: HTMLCanvasElement;
  mode: 'planet' | 'dyson' = 'planet';
  view: OrbitState;
  width = 1; height = 1;

  private kit = getBuildingKit();
  private matVertex = new THREE.MeshLambertMaterial({ vertexColors: true });
  private matBasicVertex = new THREE.MeshBasicMaterial({ vertexColors: true });
  private buildingMeshes: THREE.InstancedMesh[] = [];
  private beltMesh: THREE.InstancedMesh | null = null;
  private windBodyMesh: THREE.InstancedMesh | null = null;
  private windBladeMesh: THREE.InstancedMesh | null = null;
  private windTiles: { x: number; y: number }[] = [];
  private itemsMesh: THREE.InstancedMesh | null = null;
  private itemDummy = new THREE.Object3D();
  private itemColor = new THREE.Color();
  private ghostRing: THREE.Mesh;
  private ghostTile: THREE.Mesh;
  private selectRing: THREE.Mesh;
  private particles: THREE.InstancedMesh;
  private particleData: { pos: THREE.Vector3; vel: THREE.Vector3; age: number; life: number; normal: THREE.Vector3 }[] = [];
  private particleDummy = new THREE.Object3D();
  signature = '';
  private clock = 0;
  private stars!: THREE.Points;
  private dysonScene = new THREE.Scene();
  private dysonCamera: THREE.PerspectiveCamera;
  private dysonSails: THREE.InstancedMesh;
  private dysonShell: THREE.Mesh;
  private dysonSun: THREE.Mesh;
  private dysonGlow: THREE.Sprite;
  private dysonCount = -1;
  private onContextLost?: () => void;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = new THREE.Color(0x04070f);
    this.camera = new THREE.PerspectiveCamera(42, 1, 1, 4000);
    const start = tileLonLat(START_X, START_Y);
    this.orbit = new OrbitCamera(start.lon, start.lat + 0.34, 460);
    this.view = { yaw: this.orbit.yaw, pitch: this.orbit.pitch, dist: this.orbit.dist };

    const hemi = new THREE.HemisphereLight(0xa9c6ff, 0x0d1322, 1.9);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.6);
    sun.position.set(-220, 320, 180);
    this.scene.add(sun);

    this.buildStars();
    this.buildPlanet();

    // atmosphere shell (fresnel)
    const atmo = new THREE.Mesh(
      new THREE.SphereGeometry(SPHERE_RADIUS + 3.2, 48, 32),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(0x4aa0ff) } },
        vertexShader: 'varying vec3 vN; varying vec3 vP; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vP = mv.xyz; gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'varying vec3 vN; varying vec3 vP; uniform vec3 uColor; void main(){ float rim = pow(1.0 - abs(dot(normalize(vN), normalize(-vP))), 3.2); gl_FragColor = vec4(uColor * rim * 0.9, rim * 0.9); }',
      }),
    );
    this.scene.add(atmo);

    // ghost and selection markers
    const ringGeo = new THREE.RingGeometry(4.0, 5.6, 28); ringGeo.rotateX(-Math.PI / 2);
    this.ghostRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x5cffa8, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false }));
    this.ghostRing.visible = false; this.ghostRing.renderOrder = 10;
    this.scene.add(this.ghostRing);
    const discGeo = new THREE.CircleGeometry(4.0, 24); discGeo.rotateX(-Math.PI / 2);
    this.ghostTile = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: 0x5cffa8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
    this.ghostTile.visible = false; this.ghostTile.renderOrder = 9;
    this.scene.add(this.ghostTile);
    this.selectRing = new THREE.Mesh(ringGeo.clone(), new THREE.MeshBasicMaterial({ color: 0xffc45c, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false }));
    this.selectRing.scale.set(1.12, 1, 1.12); this.selectRing.visible = false; this.selectRing.renderOrder = 11;
    this.scene.add(this.selectRing);

    // item pool
    const itemGeo = new THREE.OctahedronGeometry(2.3, 0);
    const itemMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.itemsMesh = new THREE.InstancedMesh(itemGeo, itemMat, 600);
    this.itemsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.itemsMesh.count = 0; this.itemsMesh.frustumCulled = false;
    this.scene.add(this.itemsMesh);

    // launch particles pool
    const pGeo = new THREE.OctahedronGeometry(1.3, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffe08a });
    this.particles = new THREE.InstancedMesh(pGeo, pMat, 16);
    this.particles.count = 0; this.particles.frustumCulled = false;
    this.scene.add(this.particles);

    // ---- Dyson scene ----
    this.dysonCamera = new THREE.PerspectiveCamera(45, 1, 1, 4000);
    this.dysonScene.background = new THREE.Color(0x02040a);
    const dHemi = new THREE.HemisphereLight(0x88aaff, 0x000000, 1.2); this.dysonScene.add(dHemi);
    this.dysonSun = new THREE.Mesh(new THREE.SphereGeometry(16, 32, 24), new THREE.MeshBasicMaterial({ color: 0xffd77a }));
    this.dysonScene.add(this.dysonSun);
    // glow sprite using canvas radial gradient
    const gc = document.createElement('canvas'); gc.width = gc.height = 128;
    const g = gc.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,240,190,1)'); grad.addColorStop(0.25, 'rgba(255,190,90,0.55)'); grad.addColorStop(1, 'rgba(255,150,50,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const glowTex = new THREE.CanvasTexture(gc);
    this.dysonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.dysonGlow.scale.set(160, 160, 1);
    this.dysonScene.add(this.dysonGlow);
    const sailGeo = new THREE.PlaneGeometry(3.6, 3.6);
    const sailMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8, side: THREE.DoubleSide, transparent: true, opacity: 0.95 });
    this.dysonSails = new THREE.InstancedMesh(sailGeo, sailMat, 100);
    this.dysonSails.count = 0; this.dysonSails.frustumCulled = false;
    this.dysonScene.add(this.dysonSails);
    this.dysonShell = new THREE.Mesh(
      new THREE.IcosahedronGeometry(66, 2),
      new THREE.MeshBasicMaterial({ color: 0x7fd4ff, wireframe: true, transparent: true, opacity: 0.0 }),
    );
    this.dysonScene.add(this.dysonShell);

    this.resize(canvas.clientWidth || 1, canvas.clientHeight || 1);
  }

  private buildStars() {
    const N = 1400;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    let s = 12345;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < N; i++) {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = 1100 + rnd() * 400;
      const cp = Math.sqrt(1 - u * u);
      pos[i * 3] = r * cp * Math.cos(th); pos[i * 3 + 1] = r * u; pos[i * 3 + 2] = r * cp * Math.sin(th);
      const b = 0.55 + rnd() * 0.45; const t = rnd();
      col[i * 3] = b * (0.8 + 0.2 * t); col[i * 3 + 1] = b * 0.9; col[i * 3 + 2] = b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.stars = new THREE.Points(geo, new THREE.PointsMaterial({ size: 2.0, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);
  }

  private buildPlanet() {
    // 1) base sphere, vertex-coloured by latitude: ocean blue, polar ice
    const R0 = SPHERE_RADIUS - 0.3;
    const base = new THREE.SphereGeometry(R0, 64, 40);
    const bp = base.attributes.position;
    const bc = new Float32Array(bp.count * 3);
    const ocean = new THREE.Color(0x0b2544), ice = new THREE.Color(0x6e9fc4), deep = new THREE.Color(0x06152b);
    for (let i = 0; i < bp.count; i++) {
      const y = bp.getY(i) / R0;
      const absY = Math.abs(y);
      let c: THREE.Color;
      if (absY > 0.90) c = ice.clone(); else if (absY > 0.82) c = ocean.clone().lerp(ice, (absY - 0.82) / 0.08); else c = ocean.clone().lerp(deep, 1 - absY / 0.82);
      bc[i * 3] = c.r; bc[i * 3 + 1] = c.g; bc[i * 3 + 2] = c.b;
    }
    base.setAttribute('color', new THREE.BufferAttribute(bc, 3));
    const baseMesh = new THREE.Mesh(base, this.matVertex);
    this.scene.add(baseMesh);

    // 2) buildable band tile quads (flat coloured, slight gaps). Generated from a map preview passed in later?
    // Terrain colours depend on the resource map, so tiles are built in buildTerrain(res).
  }

  private terrainMesh: THREE.Mesh | null = null;
  /** Build the visible band tiles from the resource map (res: (string|null)[] length MAP_W*MAP_H). */
  buildTerrain(res: (string | null)[], seed = 1) {
    if (this.terrainMesh) { this.scene.remove(this.terrainMesh); this.terrainMesh.geometry.dispose(); }
    const positions: number[] = [], colors: number[] = [];
    const cA = new THREE.Color(GROUND_A), cB = new THREE.Color(GROUND_B);
    const push = (p: number[], c: THREE.Color) => { positions.push(p[0], p[1], p[2]); colors.push(c.r, c.g, c.b); };
    const hash = (x: number, y: number) => { let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
    const SUB = 2;
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const ore = res[y * MAP_W + SX(x)];
        const col = ore ? new THREE.Color(ORE_COLORS[ore] || 0x888888) : cA.clone().lerp(cB, hash(x, y));
        // subtle per-tile brightness jitter
        const j = 0.92 + hash(x + 31, y + 17) * 0.16; col.multiplyScalar(j);
        const lift = ore ? 0.85 : TILE_LIFT;
        // sample corners in RENDER longitude space (mirrored): the tile for grid x covers lon of SX(x)
        const cx = SX(x) + 0.5, cy = y + 0.5, half = 0.5 * TILE_SHRINK;
        const at = (gx: number, gy: number): number[] => {
          const lon = (gx / MAP_W) * Math.PI * 2;
          const lat = ((gy / MAP_H) - 0.5) * (96 * Math.PI / 180);
          const r = SPHERE_RADIUS + lift;
          return [r * Math.cos(lat) * Math.cos(lon), r * Math.sin(lat), r * Math.cos(lat) * Math.sin(lon)];
        };
        // subdiv grid (SUB+1)^2 vertices triangulated
        const grid: number[][][] = [];
        for (let j = 0; j <= SUB; j++) {
          const row: number[][] = [];
          for (let i = 0; i <= SUB; i++) {
            const gx = cx - half + (2 * half) * (i / SUB), gy = cy - half + (2 * half) * (j / SUB);
            row.push(at(gx, gy));
          }
          grid.push(row);
        }
        for (let j = 0; j < SUB; j++) for (let i = 0; i < SUB; i++) {
          const p00 = grid[j][i], p10 = grid[j][i + 1], p01 = grid[j + 1][i], p11 = grid[j + 1][i + 1];
          // outward-facing (CCW seen from outside): check winding: a=p00, b=p01 (south), c=p10 (east)
          push(p00, col); push(p01, col); push(p10, col);
          push(p10, col); push(p01, col); push(p11, col);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    // if winding is inverted, normals point inward → backface culled; check with first triangle normal dot centre
    const nm = geo.attributes.normal; const posA = geo.attributes.position;
    const dot = nm.getX(0) * posA.getX(0) + nm.getY(0) * posA.getY(0) + nm.getZ(0) * posA.getZ(0);
    if (dot < 0) {
      // flip triangles
      for (let i = 0; i < posA.count; i += 3) {
        for (const attr of [geo.attributes.position, geo.attributes.color]) {
          const a = attr.array as Float32Array; const stride = attr.itemSize;
          for (let k = 0; k < stride; k++) { const t = a[(i + 1) * stride + k]; a[(i + 1) * stride + k] = a[(i + 2) * stride + k]; a[(i + 2) * stride + k] = t; }
        }
      }
      geo.computeVertexNormals();
    }
    this.terrainMesh = new THREE.Mesh(geo, this.matVertex);
    this.scene.add(this.terrainMesh);
  }

  /** Rebuild instanced building/belt meshes when the factory layout changed. */
  sync(state: any) {
    const sig = state.stats.placed + ':' + state.stats.removed + ':' + Object.keys(state.tiles).length + ':' + state.done.length;
    if (sig === this.signature) return;
    this.signature = sig;
    for (const m of this.buildingMeshes) { this.scene.remove(m); m.dispose(); }
    this.buildingMeshes = [];
    if (this.beltMesh) { this.scene.remove(this.beltMesh); this.beltMesh.dispose(); this.beltMesh = null; }
    if (this.windBodyMesh) { this.scene.remove(this.windBodyMesh); this.windBodyMesh.dispose(); this.windBodyMesh = null; }
    if (this.windBladeMesh) { this.scene.remove(this.windBladeMesh); this.windBladeMesh.dispose(); this.windBladeMesh = null; }
    this.windTiles = [];
    const groups: Record<string, { x: number; y: number }[]> = {};
    const belts: any[] = [];
    for (const k in state.tiles) {
      const t = state.tiles[k];
      if (t.type === 'belt') belts.push(t);
      else if (t.type === 'wind') this.windTiles.push({ x: t.x, y: t.y });
      else (groups[t.type] = groups[t.type] || []).push({ x: t.x, y: t.y });
    }
    const dummy = new THREE.Object3D();
    const q = new THREE.Quaternion();
    const BSCALE = 1.35;
    const addInstanced = (geo: THREE.BufferGeometry, tiles: { x: number; y: number }[], extraHeight = 0) => {
      const mesh = new THREE.InstancedMesh(geo, this.matVertex, tiles.length);
      mesh.frustumCulled = false;
      tiles.forEach((t, i) => {
        const p = tilePoint(t.x, t.y, TILE_ALT + extraHeight);
        dummy.position.set(p[0], p[1], p[2]);
        const qq = tileQuat(t.x, t.y);
        dummy.quaternion.set(qq[0], qq[1], qq[2], qq[3]);
        dummy.scale.set(BSCALE, BSCALE, BSCALE); dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      this.scene.add(mesh); this.buildingMeshes.push(mesh);
      return mesh;
    };
    for (const type in groups) {
      const geo = this.kit.bodies[type];
      if (!geo) continue;
      addInstanced(geo, groups[type]);
    }
    // belts
    if (belts.length) {
      const beltGeo = makeBeltGeometry();
      const mesh = new THREE.InstancedMesh(beltGeo, this.matVertex, belts.length);
      mesh.frustumCulled = false;
      belts.forEach((b, i) => {
        const p = tilePoint(b.x, b.y, TILE_ALT - 0.05);
        dummy.position.set(p[0], p[1], p[2]);
        const qq = beltQuat(b.x, b.y, b.dir);
        dummy.quaternion.set(qq[0], qq[1], qq[2], qq[3]);
        dummy.scale.set(1, 1, 1); dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      this.scene.add(mesh); this.beltMesh = mesh;
    }
    // wind turbines: body + rotating blades
    if (this.windTiles.length) {
      this.windBodyMesh = addInstanced(this.kit.bodies['wind'], this.windTiles);
      const bm = new THREE.InstancedMesh(this.kit.blades, this.matVertex, this.windTiles.length);
      bm.frustumCulled = false; bm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.windBladeMesh = bm; this.scene.add(bm);
    }
  }

  private updateWeather(state: any, dt: number) {
    this.clock += dt;
    // wind blades
    if (this.windBladeMesh && this.windTiles.length) {
      const M = new THREE.Matrix4(), T = new THREE.Matrix4(), R = new THREE.Matrix4(), H = new THREE.Matrix4(), Rz = new THREE.Matrix4(), S = new THREE.Matrix4();
      const h = this.kit.bladeHub;
      this.windTiles.forEach((t, i) => {
        const p = tilePoint(t.x, t.y, TILE_ALT);
        const qq = tileQuat(t.x, t.y);
        const q = new THREE.Quaternion(qq[0], qq[1], qq[2], qq[3]);
        R.makeRotationFromQuaternion(q);
        T.makeTranslation(p[0], p[1], p[2]);
        S.makeScale(1.35, 1.35, 1.35);
        H.makeTranslation(h.x, h.y, h.z);
        Rz.makeRotationZ(this.clock * 2.3 + i * 0.7);
        M.copy(T).multiply(R).multiply(S).multiply(H).multiply(Rz);
        this.windBladeMesh!.setMatrixAt(i, M);
      });
      this.windBladeMesh.instanceMatrix.needsUpdate = true;
    }
    // belt items
    if (this.itemsMesh) {
      let n = 0;
      for (const k in state.tiles) {
        const t = state.tiles[k];
        if (t.type !== 'belt') continue;
        const d = DIRS[t.dir] || DIRS[0];
        const nx = t.x + d[0], ny = t.y + d[1];
        const wx = ((nx % MAP_W) + MAP_W) % MAP_W;
        const a = tilePoint(t.x, t.y, ITEM_ALT);
        const b = tilePoint(wx, ny, ITEM_ALT);
        for (const it of t.items) {
          if (n >= 600) break;
          const p = Math.max(0, Math.min(1, it.p));
          const pos = sphericalLerp(a, b, p);
          this.itemDummy.position.set(pos[0], pos[1], pos[2]);
          this.itemDummy.rotation.set(this.clock * 1.2, this.clock * 2.0 + n, 0.4);
          this.itemDummy.scale.set(1, 1, 1); this.itemDummy.updateMatrix();
          this.itemsMesh.setMatrixAt(n, this.itemDummy.matrix);
          const c = (ITEMS as Record<string, { color: string }>)[it.id]?.color || '#ffffff';
          this.itemColor.set(c); this.itemsMesh.setColorAt(n, this.itemColor);
          n++;
        }
      }
      this.itemsMesh.count = n;
      this.itemsMesh.instanceMatrix.needsUpdate = true;
      if (this.itemsMesh.instanceColor) this.itemsMesh.instanceColor.needsUpdate = true;
    }
    // particles
    let pn = 0;
    for (let i = this.particleData.length - 1; i >= 0; i--) {
      const p = this.particleData[i];
      p.age += dt;
      if (p.age > p.life) { this.particleData.splice(i, 1); continue; }
      p.pos.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(1 - 0.9 * dt);
      p.vel.addScaledVector(p.normal, 12 * dt);
    }
    for (const p of this.particleData) {
      if (pn >= 16) break;
      const u = p.age / p.life;
      const s = Math.max(0.01, (1 - u) * (1.6 + Math.sin(u * 20) * 0.3));
      this.particleDummy.position.copy(p.pos); this.particleDummy.scale.set(s, s, s); this.particleDummy.rotation.set(p.age * 6, p.age * 5, 0);
      this.particleDummy.updateMatrix(); this.particles.setMatrixAt(pn++, this.particleDummy.matrix);
    }
    this.particles.count = pn;
    this.particles.instanceMatrix.needsUpdate = true;
  }

  /** Called by the controller for sim events (launch spikes etc). */
  spawnLaunch(x: number, y: number) {
    const dir = tileDir(x, y);
    const alt = TILE_ALT + 12;
    const base = tilePoint(x, y, alt);
    const n = new THREE.Vector3(dir[0], dir[1], dir[2]);
    for (let i = 0; i < 3; i++) {
      const pos = new THREE.Vector3(base[0], base[1], base[2]).addScaledVector(n, 4);
      const side = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(4);
      this.particleData.push({ pos, vel: new THREE.Vector3(n.x * 26 + side.x, n.y * 26 + side.y, n.z * 26 + side.z), age: 0, life: 1.3 + Math.random() * 0.4, normal: n.clone() });
    }
    if (this.particleData.length > 16) this.particleData.splice(0, this.particleData.length - 16);
  }

  setGhost(tile: { x: number; y: number } | null, ok: boolean, show: boolean) {
    if (!tile || !show) { this.ghostRing.visible = false; this.ghostTile.visible = false; return; }
    const p = tilePoint(tile.x, tile.y, 1.6);
    const q = tileQuat(tile.x, tile.y);
    for (const m of [this.ghostRing, this.ghostTile]) {
      m.position.set(p[0], p[1], p[2]); m.quaternion.set(q[0], q[1], q[2], q[3]); m.visible = true;
    }
    const col = ok ? 0x5cffa8 : 0xff6b6b;
    (this.ghostRing.material as THREE.MeshBasicMaterial).color.setHex(col);
    (this.ghostTile.material as THREE.MeshBasicMaterial).color.setHex(col);
  }
  setSelected(tile: { x: number; y: number } | null) {
    if (!tile) { this.selectRing.visible = false; return; }
    const p = tilePoint(tile.x, tile.y, 2.4);
    const q = tileQuat(tile.x, tile.y);
    this.selectRing.position.set(p[0], p[1], p[2]); this.selectRing.quaternion.set(q[0], q[1], q[2], q[3]); this.selectRing.visible = true;
  }

  resize(w: number, h: number) {
    this.width = Math.max(1, Math.floor(w)); this.height = Math.max(1, Math.floor(h));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height; this.camera.updateProjectionMatrix();
    this.dysonCamera.aspect = this.width / this.height; this.dysonCamera.updateProjectionMatrix();
  }

  /** Pointer pixel → tile (analytic sphere pick). */
  pickTile(px: number, py: number): { x: number; y: number } | null {
    const ndc = new THREE.Vector2((px / this.width) * 2 - 1, -(py / this.height) * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.camera);
    const o = rc.ray.origin, d = rc.ray.direction;
    const hit = raySpherePick([o.x, o.y, o.z], [d.x, d.y, d.z]);
    return hit ? { x: SX(hit.x), y: hit.y } : null;
  }

  projectDir(x: number, y: number, alt = 0): { px: number; py: number; visible: boolean } {
    const p = tilePoint(x, y, alt);
    const v = new THREE.Vector3(p[0], p[1], p[2]).project(this.camera);
    return { px: (v.x * 0.5 + 0.5) * this.width, py: (0.5 - v.y * 0.5) * this.height, visible: v.z < 1 };
  }

  render(state: any, dt: number, view?: { hoverTile: { x: number; y: number } | null; ghostOk: boolean; showGhost: boolean; selected: { x: number; y: number } | null }) {
    this.sync(state);
    if (view) { this.setGhost(view.hoverTile, view.ghostOk, view.showGhost); this.setSelected(view.selected); }
    this.updateWeather(state, dt);
    if (this.mode === 'planet') {
      this.orbit.update(dt);
      this.orbit.apply(this.camera);
      this.stars.position.copy(this.camera.position); // stars always around
      this.renderer.render(this.scene, this.camera);
    } else {
      this.renderDyson(state, dt);
    }
  }

  private renderDyson(state: any, dt: number) {
    const sails = Math.min(100, state.dyson?.sails || 0);
    if (sails !== this.dysonCount) {
      this.dysonCount = sails;
      // Fibonacci-ish spiral positions on a sphere of radius 66, plus sunlit orbit plane band
      const dummy = new THREE.Object3D();
      const golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < sails; i++) {
        const t = i + 0.5;
        // use latitude band mostly + some ring variety: spherical fibonacci
        const yy = 1 - (2 * t) / 101; // slight tilt of shell
        const r = Math.sqrt(Math.max(0, 1 - yy * yy));
        const th = golden * i;
        const R = 66;
        dummy.position.set(R * r * Math.cos(th), R * yy * 0.72, R * r * Math.sin(th));
        dummy.lookAt(0, 0, 0); dummy.rotateZ(th * 0.3);
        dummy.scale.setScalar(1 + (i % 3) * 0.1);
        dummy.updateMatrix(); this.dysonSails.setMatrixAt(i, dummy.matrix);
      }
      this.dysonSails.count = sails;
      this.dysonSails.instanceMatrix.needsUpdate = true;
      (this.dysonShell.material as THREE.MeshBasicMaterial).opacity = sails >= 100 ? 0.42 : Math.min(0.2, sails / 100 * 0.2);
    }
    const t = this.clock;
    this.dysonSails.rotation.y = t * 0.12;
    this.dysonShell.rotation.y = t * 0.08;
    this.dysonSun.scale.setScalar(1 + 0.03 * Math.sin(t * 2));
    const cd = 300;
    this.dysonCamera.position.set(Math.sin(t * 0.15) * cd * 0.5, 60, Math.cos(t * 0.15) * cd);
    this.dysonCamera.lookAt(0, 0, 0);
    this.renderer.render(this.dysonScene, this.dysonCamera);
  }
}

function makeBeltGeometry(): THREE.BufferGeometry {
  // local +Z = travel direction, +Y = up. slab + chevron arrows + rims
  const parts: THREE.BufferGeometry[] = [];
  const mk = (geo: THREE.BufferGeometry, hex: number) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const c = new THREE.Color(hex); const n = g.attributes.position.count; const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); parts.push(g);
  };
  const slab = new THREE.BoxGeometry(8.8, 0.5, 8.8); slab.translate(0, 0.25, 0); mk(slab, 0x22384f);
  for (const z of [-2.2, 2.2]) {
    const a = new THREE.BoxGeometry(4.4, 0.24, 0.7);
    a.rotateY(Math.PI / 4); a.translate(0, 0.62, z + 1.2); mk(a, 0x49b6d8);
    const b = new THREE.BoxGeometry(4.4, 0.24, 0.7);
    b.rotateY(-Math.PI / 4); b.translate(0, 0.62, z + 1.2); mk(b, 0x49b6d8);
  }
  const rim1 = new THREE.BoxGeometry(0.5, 0.5, 8.8); rim1.translate(-4.2, 0.5, 0); mk(rim1, 0x35536f);
  const rim2 = new THREE.BoxGeometry(0.5, 0.5, 8.8); rim2.translate(4.2, 0.5, 0); mk(rim2, 0x35536f);
  const { mergeGeometries } = require_merge();
  const g = mergeGeometries(parts, false)!;
  g.computeBoundingSphere();
  return g;
}

// local import helper so the top-level import list stays tidy
import { mergeGeometries as _mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
function require_merge() { return { mergeGeometries: _mergeGeometries }; }
