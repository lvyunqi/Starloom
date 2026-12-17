// Three.js stage (v2): a whole-sphere planet with a third-person engineer robot, PBR materials, bloom lighting.
import {escapeBase,obstructed,slide} from '../game/walking';
import type {GameState as WalkMap} from '../game/types';
import { radius } from '../game/layout';
import { mount as socketPoint,assemblerScale } from './planning';
import { PortHints, Blueprint, RemovalPreview, arm, beamHeight, parcelSize, suspendedY } from './planning';
import { OreMarkers } from './oreMarkers';
import { beltRun, endsAtMachine, junction, accepts, connections, entries, outputs, track } from '../game/logistics';
import { BELT_SPEED } from '../game/data';
import type { BeltTile, Direction, Tile, Sorter } from '../game/types';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAP_W, MAP_H, DIRS, ITEMS, START_X, START_Y, WALK_SPEED, FLIGHT_TIERS } from '../game/index';
import {
  tileDir as _tileDir, tilePoint as _tilePoint, tileQuat as _tileQuat, beltQuat as _beltQuat, tileBasis as _tileBasis,
  raySpherePick, SPHERE_RADIUS,
} from '../geo/sphere';
import { getBuildingKit, TILE_ALT } from './geoKit';
import { buildRobot, poseRobot, type RobotModel } from './robot';
import { getOreKit, type OreId } from './oreKit';
import { getFarOreGeometry } from './oreLod';
import { getAnimKit, type RotorPart } from './animKit';
import { buildDeck, makeBeltTexture, elevation } from './beltKit';

// Render longitude is mirrored relative to grid x, so grid +x ("east") is screen-right when looking at the planet from outside.
const SX = (x: number) => MAP_W - 1 - x;
const flipDir = (d: number) => (d === 1 ? 3 : d === 3 ? 1 : d);
export function tileDir(x: number, y: number) { return _tileDir(SX(x), y); }
export function tilePoint(x: number, y: number, altitude = 0) { return _tilePoint(SX(x), y, altitude); }
function tileQuat(x: number, y: number) { return _tileQuat(SX(x), y); }
function tileBasis(x: number, y: number) { return _tileBasis(SX(x), y); }
function beltQuat(x: number, y: number, dir: number) { return _beltQuat(SX(x), y, flipDir(dir)); }
export function tileLonLat(x: number, y: number): { lon: number; lat: number } {
  const lon = ((SX(x) + 0.5) / MAP_W) * Math.PI * 2;
  const lat = Math.PI * 0.5 - ((y + 0.5) / MAP_H) * Math.PI;
  return { lon, lat };
}
const V = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]);
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
function angleDiff(a: number, b: number): number { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

export interface OrbitState { yaw: number; pitch: number; dist: number }
/** Robot state persisted for the third-person avatar (optional in the save). */
export interface BotState { x: number; y: number }

const ORE_COLORS: Record<string, number> = { iron_ore: 0x8aa2c4, copper_ore: 0xe0874a, coal: 0x3a4250, stone: 0xb9a98a };
const ITEM_ALT = TILE_ALT + 1.64;
const machineScale = (type: string) => type==='assembler'?assemblerScale:type === 'miner' ? 1.15 : radius(type as Tile['type']) ? 2 : 1;
/** Third-person camera that orbits the engineer robot. */
export class BotCamera {
  yaw: number;        // heading around the local up axis (0 = looking north/-y)
  pitch: number;      // elevation of the camera above the horizon
  dist: number;
  yawV = 0; pitchV = 0;
  minDist = 86; maxDist = 1350; minPitch = 0.08; maxPitch = 1.35;
  constructor(yaw: number, pitch: number, dist: number) { this.yaw = yaw; this.pitch = pitch; this.dist = dist; }
  rotate(dx: number, dy: number) {
    const k = 0.0060 * (this.dist / 150);
    // "grab the world": swipe right → the planet/view follows the finger to the right (camera orbits the other way).
    this.yaw -= dx * k;
    this.pitch = clamp(this.pitch + dy * k, this.minPitch, this.maxPitch);
    this.yawV = -dx * k; this.pitchV = dy * k;
  }
  zoomBy(factor: number) { this.dist = clamp(this.dist * factor, this.minDist, this.maxDist); }
  update(dt: number) {
    if (Math.abs(this.yawV) > 1e-5 || Math.abs(this.pitchV) > 1e-5) {
      this.yaw += this.yawV; this.pitch = clamp(this.pitch + this.pitchV, this.minPitch, this.maxPitch);
      const decay = Math.pow(0.015, dt); this.yawV *= decay; this.pitchV *= decay;
      if (Math.abs(this.yawV) < 1e-4) this.yawV = 0;
      if (Math.abs(this.pitchV) < 1e-4) this.pitchV = 0;
    }
  }
}

export interface RenderHints {
  links:{from:string;to:string}[];
  stacking:boolean;edit:Tile[];delta:{x:number;y:number};valid:boolean;
  removing: Tile[]; focus: number|null;
  line?: { x: number; y: number; dir:Direction }[];
  facing:Direction; sorting:boolean; bridging:boolean; end: {x:number;y:number}|null;
  hoverTile?: { x: number; y: number } | null; ghostOk?: boolean; showGhost?: boolean;
  selected?: { x: number; y: number } | null;
  ghostType?: string | null;
  bot?: { x: number; y: number; moving: boolean; heading?: number } | null;
}

export class Stage {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  cam: BotCamera;
  canvas: HTMLCanvasElement;
  mode: 'planet' | 'dyson' = 'planet';
  width = 1; height = 1;
  /** current robot position (set by main from persistent state) */
  bot: BotState = { x: START_X, y: START_Y };
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camReady = false;
  private camUp = new THREE.Vector3(0, 1, 0);

  private kit = getBuildingKit();
  private matBody = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.22, roughness: 0.48, envMapIntensity: 0.6 });
  private matEmissive = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private matGlow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private matVertexOld = new THREE.MeshBasicMaterial({ vertexColors: true });
  private buildingMeshes: THREE.Object3D[] = [];
  private beltMesh: THREE.Mesh | null = null;
  private beltFaces:{start:number;lane:BeltTile}[]=[];
  private covered = new Set<string>();
  private lanes: BeltTile[] = [];
  private readonly supportPost=new THREE.BoxGeometry(.65,1,.65);
  private defaultEntry = new Map<BeltTile, Direction>();
  private ports: { target: Tile; source: Tile; output: boolean }[] = [];
  private portTimer = 0;
  private beltDeckTex: THREE.CanvasTexture | null = null;
  private beltDeckMat: THREE.MeshStandardMaterial | null = null;
  private windBodyMesh: THREE.InstancedMesh | null = null;
  private windBladeMesh: THREE.InstancedMesh | null = null;
  private windTiles: { x: number; y: number }[] = [];
  private itemsMesh: THREE.InstancedMesh | null = null;
  private itemDummy = new THREE.Object3D();
  private itemColor = new THREE.Color();
  private preview = new Blueprint();
  private editing=new RemovalPreview();
  private removal = new RemovalPreview();
  private markers=new OreMarkers();
  private portHints=new PortHints();
  private stops=new Set<BeltTile>();
  private starts=new Set<BeltTile>();
  private arms=new THREE.Group();
  private carriers=new Map<Sorter,ReturnType<typeof arm>>();
  private merges=new Set<BeltTile>();
  private ghostRing!: THREE.Mesh; private ghostTile!: THREE.Mesh; private ghostModel!: THREE.Mesh;
  private selectRing!: THREE.Mesh;
  private particles!: THREE.InstancedMesh;
  private particleData: { pos: THREE.Vector3; vel: THREE.Vector3; age: number; life: number; normal: THREE.Vector3 }[] = [];
  private particleDummy = new THREE.Object3D();
  signature = '';
  private clock = 0;
  private stars!: THREE.Points;
  private starDust!: THREE.Points;
  private sunLight!: THREE.DirectionalLight;
  private sunSprite!: THREE.Sprite;
  private terrainMesh: THREE.Mesh | null = null;
  private terrainMat: THREE.MeshStandardMaterial | null = null;
  private basePlanet!: THREE.Mesh;
  private clouds!: THREE.Mesh;
  private atmosphere!: THREE.Mesh;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private botModel: RobotModel | null = null;
  private botGroup = new THREE.Group();
  private botSmooth = new THREE.Vector3();
  private botForward = new THREE.Vector3(0, 0, -1);
  private botHeading = 0;
  private walkPhase = 0;
  private botAnchor = new THREE.Object3D();
  private botGroundRing: THREE.Mesh | null = null;
  private quality: 'low' | 'high' = 'high';
  private dysonScene = new THREE.Scene();
  private dysonCamera!: THREE.PerspectiveCamera;
  private dysonSails!: THREE.InstancedMesh;
  private dysonShell!: THREE.Mesh;
  private dysonSun!: THREE.Mesh;
  private dysonGlow!: THREE.Sprite;
  private dysonCount = -1;
  private time = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.scene.background = new THREE.Color(0x03060d);
    this.camera = new THREE.PerspectiveCamera(46, 1, 0.5, 6000);
    const start = tileLonLat(START_X, START_Y);
    this.cam = new BotCamera(0, 0.46, 172);
    this.cam.yaw = 0;
    this.camUp.set(0, 1, 0);

    // ---------- environment / lights ----------
    try {
      // procedural environment for subtle PBR reflections
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      envScene.background = new THREE.Color(0x1a2c46);
      const envLight = new THREE.Mesh(new THREE.SphereGeometry(100, 16, 12), new THREE.MeshBasicMaterial({ color: 0x2a4a74, side: THREE.BackSide }));
      envScene.add(envLight);
      const envH = new THREE.Mesh(new THREE.PlaneGeometry(200, 60), new THREE.MeshBasicMaterial({ color: 0xbfd9ff }));
      envH.position.set(0, 60, 0); envH.rotation.x = Math.PI / 2; envScene.add(envH);
      this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
      (this.scene as any).environmentIntensity = 0.45;
      pmrem.dispose();
    } catch { /* env optional */ }

    const hemi = new THREE.HemisphereLight(0xfff3e0, 0x3a5560, 1.55); this.scene.add(hemi);
    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 4.2);
    this.sunLight.position.set(-360, 520, 300);
    this.scene.add(this.sunLight);
    const rim = new THREE.DirectionalLight(0x8ec1ff, 1.15); rim.position.set(400, -160, -380); this.scene.add(rim);

    this.matGlow.color.setScalar(0.62);
    this.buildStars();
    this.buildPlanet();
    this.buildAtmosphere();
    this.buildMarkers();
    this.buildEffects();
    this.buildDyson();
    this.buildRobotModel();

    this.resize(canvas.clientWidth || 1, canvas.clientHeight || 1);
  }

  // ===================================================================== stars
  private buildStars() {
    const mk = (N: number, size: number, spread: number, seed: number) => {
      const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
      let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      for (let i = 0; i < N; i++) {
        const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = spread + rnd() * 500;
        const cp = Math.sqrt(1 - u * u);
        pos[i * 3] = r * cp * Math.cos(th); pos[i * 3 + 3 - 3 + 1] = r * u; pos[i * 3 + 2] = r * cp * Math.sin(th);
        const t = rnd(); const b = 0.5 + rnd() * 0.5;
        col[i * 3] = b * (t > 0.85 ? 1.0 : 0.86); col[i * 3 + 1] = b * (t > 0.85 ? 0.9 : 0.92); col[i * 3 + 2] = b * (t < 0.2 ? 0.8 : 1.0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const mat = new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; return pts;
    };
    this.stars = mk(2200, 1.9, 1500, 12345); this.scene.add(this.stars);
    this.starDust = mk(700, 1.1, 900, 991); this.scene.add(this.starDust);
    // distant sun glow (off to the side, purely decorative)
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d')!;
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    gr.addColorStop(0, 'rgba(255,246,220,1)'); gr.addColorStop(0.12, 'rgba(255,236,190,0.9)'); gr.addColorStop(0.34, 'rgba(255,190,110,0.32)'); gr.addColorStop(1, 'rgba(255,140,60,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
    const tex = new THREE.CanvasTexture(cv);
    this.sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xfff1d6, transparent: true, opacity: 0.95, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending }));
    this.sunSprite.scale.set(620, 620, 1); this.sunSprite.position.set(-1900, 1400, 1500);
    this.scene.add(this.sunSprite);
  }

  // ===================================================================== planet
  private buildPlanet() {
    const tex = new THREE.TextureLoader().load('./textures/planet_albedo.png');
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const R0 = SPHERE_RADIUS - 1.2;
    this.basePlanet = new THREE.Mesh(new THREE.SphereGeometry(R0, 96, 64), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0.05, envMapIntensity: 0.35 }));
    this.basePlanet.rotation.y = Math.PI * 0.5; // match tile longitude orientation
    this.scene.add(this.basePlanet);
    // thin cloud layer (soft speckled opacity from a second texture)
    const ct = new THREE.TextureLoader().load('./textures/clouds.png');
    ct.colorSpace = THREE.SRGBColorSpace; ct.wrapS = THREE.RepeatWrapping;
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(R0 + 1.4, 64, 40), new THREE.MeshStandardMaterial({ map: ct, transparent: true, opacity: 0.45, depthWrite: false, roughness: 1, metalness: 0, alphaMap: ct }));
    this.clouds.rotation.y = Math.PI * 0.5; this.scene.add(this.clouds);
  }

  private buildAtmosphere() {
    const atmo = new THREE.Mesh(
      new THREE.SphereGeometry(SPHERE_RADIUS + 6.5, 48, 32),
      new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(0x4aa0ff) } },
        vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'varying vec3 vN; uniform vec3 uColor; void main(){ float rim = pow(1.0 - abs(dot(normalize(vN), vec3(0.0,0.0,1.0))), 3.0); gl_FragColor = vec4(uColor * rim * 1.1, rim * 0.85); }',
      }),
    );
    this.atmosphere = atmo; this.scene.add(atmo);
  }

  private buildMarkers() {
    const ringGeo = new THREE.RingGeometry(4.8, 6.7, 28); ringGeo.rotateX(-Math.PI / 2);
    this.ghostRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x5cffa8, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false }));
    this.ghostRing.visible = false; this.ghostRing.renderOrder = 10; this.scene.add(this.ghostRing);
    const discGeo = new THREE.CircleGeometry(4.8, 24); discGeo.rotateX(-Math.PI / 2);
    this.ghostTile = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: 0x5cffa8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
    this.ghostTile.visible = false; this.ghostTile.renderOrder = 9; this.scene.add(this.ghostTile);
    // translucent preview model
    this.ghostModel = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x66ffb0, transparent: true, opacity: 0.35, depthWrite: false }));
    this.ghostModel.visible = false; this.ghostModel.renderOrder = 8;
    this.scene.add(this.ghostModel);
    this.selectRing = new THREE.Mesh(ringGeo.clone(), new THREE.MeshBasicMaterial({ color: 0x62f5a8, transparent: true, opacity: 0.98, side: THREE.DoubleSide, depthTest: false }));
    this.selectRing.scale.set(1.28, 1, 1.28); this.selectRing.visible = false; this.selectRing.renderOrder = 11; this.scene.add(this.selectRing);
  }

  private buildEffects() {
    const itemGeo = new THREE.BoxGeometry(parcelSize.width,parcelSize.height,parcelSize.depth);
    const itemMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x333333, metalness: 0.3, roughness: 0.35 });
    this.itemsMesh = new THREE.InstancedMesh(itemGeo, itemMat, 800);
    this.itemsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.itemsMesh.count = 0; this.itemsMesh.frustumCulled = false;
    this.scene.add(this.itemsMesh);
    const pGeo = new THREE.OctahedronGeometry(1.3, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.6, 0.8), toneMapped: false });
    this.particles = new THREE.InstancedMesh(pGeo, pMat, 24); this.particles.count = 0; this.particles.frustumCulled = false; this.scene.add(this.particles);
  }

  private buildRobotModel() {
    const model = buildRobot(); this.botModel = model;
    model.group.scale.setScalar(1.9);
    this.botGroup.add(model.group); this.scene.add(this.botGroup);
    // always-visible soft ring indicator under the robot (helps locate it when zoomed out)
    const ring = new THREE.Mesh(new THREE.RingGeometry(5.7, 6.7, 40), new THREE.MeshBasicMaterial({ color: 0x62d8ff, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.25; this.botGroup.add(ring); this.botAnchor = ring; this.botGroundRing = ring;
    this.botSmooth.copy(V(tilePoint(this.bot.x, this.bot.y, 0.1)));
  }
  // ===================================================================== terrain
  private oreMeshes: THREE.Object3D[] = [];
  private oreGroups: { ore: OreId; tiles: { x: number; y: number }[]; mats: THREE.Matrix4[]; centres: THREE.Vector3[]; hiBody: THREE.InstancedMesh; hiGlow: THREE.InstancedMesh | null; loBody: THREE.InstancedMesh }[] = [];
  private lodClock = -1;
  private rotors: { scale: number; part: RotorPart; mesh: THREE.InstancedMesh; tiles: { x: number; y: number; phase: number }[]; index: number }[] = [];
  private placeFx: { mesh: THREE.Mesh; age: number; life: number; scale: number }[] = [];
  private portMeshes: THREE.InstancedMesh[] = [];
  private baseFovKick = 0;
  private gridOverlay: THREE.Mesh | null = null;

  /** Natural (seamless) ground sphere + ore patch quads; the build grid is a separate overlay shown only in build mode. */
  buildTerrain(res: (string | null)[], seed = 1) {
    if (this.terrainMesh) { this.scene.remove(this.terrainMesh); this.terrainMesh.geometry.dispose(); }
    if (this.terrainMat) this.terrainMat.dispose();
    for (const m of this.oreMeshes) { this.scene.remove(m); (m as any).dispose?.(); }
    this.oreMeshes = [];
    this.oreGroups = [];
    if (this.gridOverlay) { this.scene.remove(this.gridOverlay); this.gridOverlay.geometry.dispose(); }
    const R = SPHERE_RADIUS + 0.22;
    // ---------- 1) continuous ground: a sphere whose vertex colours are a smooth procedural biome palette ----------
    const geo = new THREE.SphereGeometry(R, 144, 108);
    const pos = geo.attributes.position;
    const cols = new Float32Array(pos.count * 3);
    const h2 = (x: number, y: number, s: number) => { let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
    const smooth = (t: number) => t * t * (3 - 2 * t);
    const noise2 = (x: number, y: number, s: number) => {
      const xi = Math.floor(x), yi = Math.floor(y); const xf = x - xi, yf = y - yi; const u = smooth(xf), v = smooth(yf);
      const a = h2(xi, yi, s), b = h2(xi + 1, yi, s), c = h2(xi, yi + 1, s), d = h2(xi + 1, yi + 1, s);
      return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
    };
    const fbm = (x: number, y: number, s: number) => noise2(x, y, s) * 0.62 + noise2(x * 2.1, y * 2.1, s + 7) * 0.26 + noise2(x * 4.3, y * 4.3, s + 13) * 0.12;
    const cGreenA = new THREE.Color(0x2b6f52), cGreenB = new THREE.Color(0x4a9166), cRock = new THREE.Color(0x7e877c), cSand = new THREE.Color(0x9c9a78), cIce = new THREE.Color(0xe8f2fb);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      const lat = Math.asin(Math.max(-1, Math.min(1, vy / R)));
      const lon = Math.atan2(vz, vx);
      const latN = lat / (Math.PI / 2);
      // wrap x sampling around longitude so the seam at lon=±π is continuous
      const gx = (lon / (Math.PI * 2) + 0.5) * 8; const gy = (latN + 1) * 4;
      const n = fbm(gx, gy, seed + 3); const n2v = fbm(gx * 1.7 + 20, gy * 1.7 - 9, seed + 29);
      tmp.copy(cGreenA).lerp(cGreenB, n);
      // gentle rock/sand blend (smooth, no hard polygon edges)
      const rk = Math.max(0, Math.min(1, (n2v - 0.62) / 0.26)); tmp.lerp(cRock, rk * rk * 0.28);
      const sd = Math.max(0, Math.min(1, (0.38 - n) / 0.2)); tmp.lerp(cSand, sd * sd * 0.3);
      const ice = Math.max(0, (Math.abs(latN) - 0.92) / 0.07); if (ice > 0) tmp.lerp(cIce, Math.min(1, ice) * ice);
      cols[i * 3] = tmp.r; cols[i * 3 + 1] = tmp.g; cols[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.03, envMapIntensity: 0.32 });
    this.terrainMat = mat;
    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.scene.add(this.terrainMesh);

    // ---------- 2) ore deposits: hand-modelled oreKit geometry near the robot, low-poly look-alike silhouettes far away ----------
    const kitOre = getOreKit();
    const farKit = getFarOreGeometry();
    const lists: Record<string, { x: number; y: number }[]> = { iron_ore: [], copper_ore: [], coal: [], stone: [] };
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      const ore = res[y * MAP_W + x]; if (!ore) continue;
      (lists[ore] ||= []).push({ x, y });
    }
    const oreMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62, metalness: 0.22, envMapIntensity: 0.75 });
    const oreGlowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.95 });
    const dummyOre = new THREE.Object3D();
    for (const ore of Object.keys(lists)) {
      const tiles = lists[ore]; if (!tiles.length) continue;
      const bodyGeo = kitOre.bodies[ore as OreId]; const glowGeo = kitOre.glows[ore as OreId];
      const loGeo = farKit[ore as OreId];
      const hiBody = new THREE.InstancedMesh(bodyGeo, oreMat, tiles.length); hiBody.frustumCulled = false;
      const loBody = new THREE.InstancedMesh(loGeo, oreMat, tiles.length); loBody.frustumCulled = false;
      const hasGlow = !!(glowGeo && glowGeo.attributes.position && glowGeo.attributes.position.count > 0);
      const hiGlow = hasGlow ? new THREE.InstancedMesh(glowGeo, oreGlowMat, tiles.length) : null;
      if (hiGlow) hiGlow.frustumCulled = false;
      const mats: THREE.Matrix4[] = []; const centres: THREE.Vector3[] = [];
      tiles.forEach((t) => {
        const p = tilePoint(t.x, t.y, 0.08);
        const q = tileQuat(t.x, t.y);
        const lat = Math.abs((t.y + 0.5) / MAP_H - 0.5) * Math.PI;
        const sx = Math.max(0.42, Math.cos(lat));
        const hsh = Math.abs(Math.sin(t.x * 127.1 + t.y * 311.7) * 43758.5453) % 1;
        dummyOre.position.set(p[0], p[1], p[2]);
        dummyOre.quaternion.set(q[0], q[1], q[2], q[3]);
        dummyOre.rotateY(((hsh * 4) | 0) * (Math.PI / 2) + (hsh - 0.5) * 0.3);
        const sc = 0.57 + hsh * 0.08;
        dummyOre.scale.set(sx * sc, sc, sc);
        dummyOre.updateMatrix();
        mats.push(dummyOre.matrix.clone());
        centres.push(new THREE.Vector3(p[0], p[1], p[2]));
      });
      hiBody.count = 0; loBody.count = 0; if (hiGlow) hiGlow.count = 0;
      this.scene.add(hiBody); this.scene.add(loBody); if (hiGlow) this.scene.add(hiGlow);
      this.oreMeshes.push(hiBody, loBody, ...(hiGlow ? [hiGlow] : []));
      this.oreGroups.push({ ore: ore as OreId, tiles, mats, centres, hiBody, hiGlow, loBody });
    }
    this.lodClock = -1;

    // ---------- 3) build grid overlay (lat/lon lines), hidden unless placing a building ----------
    // Pixel-width grid on the spherical surface, antialiased at each zoom level.
    const gg=new THREE.SphereGeometry(R+0.36,192,128);
    const gm=new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,
      vertexShader:`varying vec3 v;
        void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec3 v;
        float line(vec2 p,vec2 fw,float stride,float width) {
          vec2 d=abs(fract(p/stride+.5)-.5)*stride/fw;
          return 1.-smoothstep(width-.48,width+.48,min(d.x,d.y));
        }
        void main(){
          vec3 n=normalize(v);
          vec2 p=vec2(atan(n.z,n.x)*${MAP_W}.0/6.2831853,acos(clamp(n.y,-1.,1.))*${MAP_H}.0/3.14159265);
          p-=vec2(.5);
          vec2 fw=max(fwidth(p),vec2(.0001));
          float a=line(p,fw,1.,.43)*.28*(1.-smoothstep(.14,.45,max(fw.x,fw.y)));
          float b=line(p,fw,5.,.68)*.52;
          float c=line(p,fw,10.,1.12)*.72;
          gl_FragColor=vec4(mix(vec3(.55,.83,.94),vec3(.84,1.,.95),c),max(a,max(b,c)));
        }`
    });
    this.gridOverlay = new THREE.Mesh(gg, gm); this.gridOverlay.visible = false; this.gridOverlay.renderOrder = 2;
    this.scene.add(this.gridOverlay);
  }

  setGridVisible(v: boolean) { if (this.gridOverlay) this.gridOverlay.visible = v; }

  /** Split ore instances into detailed (near the engineer) and low-poly (far) sets. Throttled; cheap. */
  private updateOreLod(force = false) {
    if (!this.oreGroups.length) return;
    if (!force && this.lodClock >= 0 && this.clock - this.lodClock < 0.3) return;
    this.lodClock = this.clock;
    const bp = this.surfacePoint(this.botFx, this.botFy);
    const nearDist = this.quality === 'high' ? 210 : 135;
    const near2 = nearDist * nearDist;
    for (const grp of this.oreGroups) {
      let hi = 0, lo = 0;
      for (let i = 0; i < grp.tiles.length; i++) {
        const cell = grp.tiles[i];
        if (this.covered.has(cell.x + ',' + cell.y)) continue;
        const d2 = grp.centres[i].distanceToSquared(bp);
        if (d2 <= near2) {
          grp.hiBody.setMatrixAt(hi, grp.mats[i]); if (grp.hiGlow) grp.hiGlow.setMatrixAt(hi, grp.mats[i]); hi++;
        } else {
          grp.loBody.setMatrixAt(lo, grp.mats[i]); lo++;
        }
      }
      grp.hiBody.count = hi; if (grp.hiGlow) grp.hiGlow.count = hi; grp.loBody.count = lo;
      grp.hiBody.instanceMatrix.needsUpdate = true; grp.loBody.instanceMatrix.needsUpdate = true; if (grp.hiGlow) grp.hiGlow.instanceMatrix.needsUpdate = true;
    }
  }

  // ===================================================================== factory meshes
  sync(state: any) {
    const sig = state.stats.placed + ':' + state.stats.removed + ':' + Object.keys(state.tiles).length + ':' + state.done.length;
    if (sig === this.signature) return;
    this.signature = sig;
    for (const m of this.buildingMeshes) { this.scene.remove(m); (m as any).dispose?.(); }
    this.buildingMeshes = [];
    for (const r of this.rotors) { this.scene.remove(r.mesh); r.mesh.dispose(); }
    this.rotors = [];
    for (const pm of this.portMeshes) {
      this.scene.remove(pm); pm.dispose(); pm.geometry.dispose(); (pm.material as THREE.Material).dispose();
    }
    this.portMeshes = [];
    this.arms.clear();
    this.carriers.clear();
    this.merges.clear();this.stops.clear();this.starts.clear();
    if(!this.arms.parent) this.scene.add(this.portHints.group,this.arms,this.preview.group,this.editing.group,this.removal.group,this.markers);
    this.markers.rebuild(state);
    this.ports = [];
    this.defaultEntry.clear();
    if (this.beltMesh) { this.scene.remove(this.beltMesh); this.beltMesh.geometry.dispose(); this.beltMesh = null; }
    if (this.windBodyMesh) { this.scene.remove(this.windBodyMesh); this.windBodyMesh.dispose(); this.windBodyMesh = null; }
    if (this.windBladeMesh) { this.scene.remove(this.windBladeMesh); this.windBladeMesh.dispose(); this.windBladeMesh = null; }
    this.windTiles = [];
    const groups: Record<string, { x: number; y: number }[]> = {};
    this.covered = new Set(Object.keys(state.tiles));
    this.updateOreLod(true);
    const belts: BeltTile[] = [];
    this.lanes = belts;
    for (const k in state.tiles) {
      const t = state.tiles[k];
      if (t.type === 'belt') { belts.push(t); if (t.bridge) belts.push(t.bridge); if(t.decks) belts.push(...t.decks); }
      else if (t.type === 'wind') this.windTiles.push({ x: t.x, y: t.y });
      else if(t.type==='storage') {
        for(let i=0;i<=(t.stacked??0);i++) (groups.storage??=[]).push({x:t.x,y:t.y,alt:i*10.3} as {x:number;y:number});
      }
      else (groups[t.type] = groups[t.type] || []).push({ x: t.x, y: t.y });
    }
    const dummy = new THREE.Object3D();
    const BSCALE = 1.18;
    const addInstanced = (geo: THREE.BufferGeometry, tiles: { x: number; y: number;alt?:number }[], mat: THREE.Material, scale = BSCALE) => {
      const mesh = new THREE.InstancedMesh(geo, mat, tiles.length);
      mesh.userData.locations=tiles;
      mesh.frustumCulled = false;
      tiles.forEach((t, i) => {
        const p = tilePoint(t.x, t.y, TILE_ALT+(t.alt??0));
        dummy.position.set(p[0], p[1], p[2]);
        const qq = beltQuat(t.x, t.y, state.tiles[t.x+','+t.y].facing ?? 1);
        dummy.quaternion.set(qq[0], qq[1], qq[2], qq[3]);
        dummy.scale.setScalar(scale); dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      this.scene.add(mesh); this.buildingMeshes.push(mesh);
      return mesh;
    };
    for (const type in groups) {
      const body = this.kit.bodies[type]; if (!body) continue;
      addInstanced(body, groups[type], this.matBody, machineScale(type));
      const glow = this.kit.lights[type]; if (glow) addInstanced(glow, groups[type], this.matGlow, machineScale(type));
    }
    // animated moving parts for every machine type (animKit): gears, fans, orbit rings, gantry swings...
    const animKit = getAnimKit();
    for (const type of Object.keys(animKit)) {
      const tiles = groups[type]; const parts = animKit[type as keyof typeof animKit];
      if (!tiles || !tiles.length || !parts) continue;
      for (const part of parts) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.glow ? this.matGlow : this.matBody, tiles.length);
        mesh.frustumCulled = false; mesh.count = 0;
        this.scene.add(mesh);
        this.rotors.push({ scale: machineScale(type), part, mesh, tiles: tiles.map((t, i) => ({ x: t.x, y: t.y, phase: (part.phase ?? 0) + i * 1.7 })), index: 0 });
      }
    }


    const sockets: { t:Tile; origin:{x:number;y:number}; toward: THREE.Vector3 }[] = [];
    for (const links of connections(state).outgoing.values()) for (const {source, target, entry, sorter} of links) {
      if(sorter) this.carriers.set(sorter,arm(this.arms,socketPoint(source,target),socketPoint(target,source)));
      const socket = (t:Tile, n:Tile, output:boolean) => {
        if (t.type === 'belt') return;
        const offset = !sorter && n.type === 'belt' ? (output ? 0.5 : -0.5) : 0;
        const [dx,dy] = DIRS[entry];
        const toward = new THREE.Vector3(...tilePoint(n.x + dx*offset,n.y + dy*offset,TILE_ALT));
        sockets.push({t,origin:socketPoint(t,n),toward});
        this.ports.push({source,target,output});
      };
      if(source.type!=='miner') socket(source,target,true);
      socket(target,source,false);
    }
    if (sockets.length) {
      const mesh = new THREE.InstancedMesh(makePortGeometry(), new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: true }), sockets.length);
      mesh.frustumCulled = false;
      sockets.forEach((p, i) => {
        const { t, toward } = p;
        dummy.position.fromArray(tilePoint(p.origin.x,p.origin.y,TILE_ALT));
        dummy.up.copy(dummy.position).normalize();
        const distance = Math.min(dummy.position.distanceTo(toward)*0.89,4.65*machineScale(t.type));
        dummy.lookAt(toward);
        dummy.translateZ(t.wide?0:distance);
        dummy.scale.setScalar(1);
        dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
      });
      this.scene.add(mesh); this.portMeshes.push(mesh); this.portTimer = 0;
    }
    if (belts.length || sockets.length) {
      // seamless full-tile decks with a flowing chevron texture (beltKit) — no gaps between neighbouring tiles
      if (!this.beltDeckMat) {
        this.beltDeckTex = makeBeltTexture();
        this.beltDeckMat = new THREE.MeshStandardMaterial({ map: this.beltDeckTex, emissiveMap: this.beltDeckTex, emissive: new THREE.Color(0x3f7f9e), emissiveIntensity: 0.32, roughness: 0.62, metalness: 0.25, envMapIntensity: 0.4, side: THREE.DoubleSide });
      }
      for (const b of belts) {
        const height=elevation(b,.5);
        if(height>0) {
          const strut=new THREE.Mesh(this.supportPost,this.matBody);
          strut.position.fromArray(tilePoint(b.x,b.y,height/2));
          strut.quaternion.fromArray(tileQuat(b.x,b.y));
          strut.scale.y=height+1;
          this.arms.add(strut);
        }
        const from=entries(state,b);
        if(endsAtMachine(state,b,b.dir)) this.stops.add(b);
        if(endsAtMachine(state,b,from[0])) this.starts.add(b);
        if(this.starts.has(b)||this.stops.has(b)) this.merges.add(b);
        this.defaultEntry.set(b,from[0]);
      }
      this.beltFaces=[];
      this.beltMesh = new THREE.Mesh(buildDeck(state, belts,true,this.beltFaces), this.beltDeckMat);
      this.scene.add(this.beltMesh);
    }
    if (this.windTiles.length) {
      this.windBodyMesh = addInstanced(this.kit.bodies['wind'], this.windTiles, this.matBody);
      addInstanced(this.kit.lights['wind'], this.windTiles, this.matGlow);
      const bm = new THREE.InstancedMesh(this.kit.blades, this.matBody, this.windTiles.length);
      bm.frustumCulled = false; bm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.windBladeMesh = bm; this.scene.add(bm);
    }
  }

  private updateWeather(state: any, dt: number) {
    this.clock += dt;
    this.markers.animate(state.time);
    if (this.beltDeckTex) this.beltDeckTex.offset.y = -(state.time * BELT_SPEED % 1);
    this.portTimer -= dt;
    const ports = this.portMeshes[0];
    if (ports && this.portTimer <= 0) {
      this.portTimer = 0.2;
      this.ports.forEach(({ source, target, output }, i) => {
        const ok = target.type === 'belt' || (source.type === 'belt'
          ? accepts(target, source.items[0]?.id)
          : outputs(state, source).some(id => accepts(target, id)));
        ports.setColorAt(i, this.itemColor.setHex(!ok ? 0xff475b : output ? 0xffb347 : 0x4fe4ff));
      });
      if (ports.instanceColor) ports.instanceColor.needsUpdate = true;
    }
    if (this.clouds) this.clouds.rotation.y += dt * 0.004;
    if (this.windBladeMesh && this.windTiles.length) {
      const M = new THREE.Matrix4(), T = new THREE.Matrix4(), R = new THREE.Matrix4(), H = new THREE.Matrix4(), Rz = new THREE.Matrix4(), S = new THREE.Matrix4();
      const h = this.kit.bladeHub;
      this.windTiles.forEach((t, i) => {
        const p = tilePoint(t.x, t.y, TILE_ALT);
        const qq = beltQuat(t.x, t.y, state.tiles[t.x+','+t.y].facing ?? 1);
        const q = new THREE.Quaternion(qq[0], qq[1], qq[2], qq[3]);
        R.makeRotationFromQuaternion(q);
        T.makeTranslation(p[0], p[1], p[2]);
        S.makeScale(1.18, 1.18, 1.18);
        H.makeTranslation(h.x, h.y, h.z);
        Rz.makeRotationZ(this.clock * 2.6 + i * 0.7);
        M.copy(T).multiply(R).multiply(S).multiply(H).multiply(Rz);
        this.windBladeMesh!.setMatrixAt(i, M);
      });
      this.windBladeMesh.instanceMatrix.needsUpdate = true;
    }
    // ----- animated sub-parts (animKit) -----
    if (this.rotors.length) {
      const T = new THREE.Matrix4(), R = new THREE.Matrix4(), S = new THREE.Matrix4(), H = new THREE.Matrix4(), M = new THREE.Matrix4();
      const q = new THREE.Quaternion(), qr = new THREE.Quaternion(), e = new THREE.Euler();
      for (const rr of this.rotors) {
        const part = rr.part;
        const mesh = rr.mesh; const tiles = rr.tiles;
        for (let i = 0; i < tiles.length; i++) {
          const t = tiles[i];
          const p = tilePoint(t.x, t.y, TILE_ALT);
          const qq = beltQuat(t.x, t.y, state.tiles[t.x+','+t.y].facing ?? 1);
          q.set(qq[0], qq[1], qq[2], qq[3]);
          R.makeRotationFromQuaternion(q); T.makeTranslation(p[0], p[1], p[2]); S.makeScale(rr.scale, rr.scale, rr.scale);
          const ang = part.pendulum !== undefined
            ? Math.sin(this.clock * part.speed + t.phase) * part.pendulum
            : this.clock * part.speed + t.phase;
          e.set(part.axis === 'x' ? ang : 0, part.axis === 'y' ? ang : 0, part.axis === 'z' ? ang : 0);
          qr.setFromEuler(e);
          H.makeTranslation(part.pivot.x, part.pivot.y, part.pivot.z);
          M.copy(T).multiply(R).multiply(S).multiply(H).multiply(new THREE.Matrix4().makeRotationFromQuaternion(qr));
          mesh.setMatrixAt(i, M);
        }
        mesh.count = tiles.length;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    if (this.itemsMesh) {
      let n = 0;
      const pointOnBelt=(t:BeltTile,distance:number,entry?:Direction)=>{
        const p=this.starts.has(t)?Math.max(.5,distance):this.stops.has(t)?Math.min(.5,distance):distance;
        const from=!t.elevated && !t.bridge && entry!==undefined && entry!==t.dir ? entry : this.defaultEntry.get(t)!;
        const route=this.merges.has(t)?junction:track;
        return {path:route(t,from,p),route,from,p};
      };
      const smooth=(p:number)=>p<=0?0:p>=1?1:p*p*(3-2*p);
      for(const [sorter,{pivot,length}] of this.carriers) {
        if(!sorter.cargo || n>=800) continue;
        const {progress:p,id}=sorter.cargo;
        const lift=smooth(p/.23)-smooth((p-.77)/.23);
        const along=smooth((p-.23)/.54);
        const box=this.itemDummy;
        box.position.set(0,lerp(ITEM_ALT-beamHeight,suspendedY,lift),length*(along-.5));
        box.position.applyQuaternion(pivot.quaternion).add(pivot.position);
        // A short arm can overhang its belt. Lift from the actual waiting
        // parcel and lower to the receiving lane, even on a curved tile.
        if(lift<1) {
          const pickup=p<.5;
          const belt=state.tiles[pickup?sorter.from:sorter.to];
          if(belt?.type==='belt') {
            const run=beltRun(state,belt);
            const distance=pickup && sorter.cargo.pickup!==undefined ? run.start+sorter.cargo.pickup*run.length : .5;
            const {path}=pointOnBelt(belt,distance,pickup?sorter.cargo.from:undefined);
            box.position.lerp(V(tilePoint(path.x,path.y,ITEM_ALT)),1-lift);
          }
        }
        box.quaternion.copy(pivot.quaternion);
        box.scale.setScalar(1);
        box.updateMatrix();
        this.itemsMesh.setMatrixAt(n,box.matrix);
        this.itemsMesh.setColorAt(n++,this.itemColor.set(ITEMS[id].color));
      }
      for (const t of this.lanes) {
        if(!t.items.length) continue;
        const run=beltRun(state,t);
        for (const it of t.items) {
          if (n >= 800) break;
          const distance=run.start+it.p*run.length;
          const {p,from,route,path}=pointOnBelt(t,distance,it.from);
          const pos = tilePoint(path.x, path.y, ITEM_ALT + elevation(t,p));
          this.itemDummy.position.set(pos[0], pos[1], pos[2]);
          const next = route(t,from,p + 0.001);
          this.itemDummy.up.copy(this.itemDummy.position).normalize();
          this.itemDummy.lookAt(...tilePoint(next.x,next.y,ITEM_ALT + elevation(t,p + 0.001)));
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
    let pn = 0;
    for (let i = this.particleData.length - 1; i >= 0; i--) {
      const p = this.particleData[i]; p.age += dt;
      if (p.age > p.life) { this.particleData.splice(i, 1); continue; }
      p.pos.addScaledVector(p.vel, dt); p.vel.multiplyScalar(1 - 0.9 * dt); p.vel.addScaledVector(p.normal, 12 * dt);
    }
    for (const p of this.particleData) {
      if (pn >= 24) break;
      const u = p.age / p.life; const s = Math.max(0.01, (1 - u) * (1.6 + Math.sin(u * 20) * 0.3));
      this.particleDummy.position.copy(p.pos); this.particleDummy.scale.set(s, s, s); this.particleDummy.rotation.set(p.age * 6, p.age * 5, 0);
      this.particleDummy.updateMatrix(); this.particles.setMatrixAt(pn++, this.particleDummy.matrix);
    }
    this.particles.count = pn; this.particles.instanceMatrix.needsUpdate = true;
  }

  spawnLaunch(x: number, y: number) {
    const dir = tileDir(x, y); const base = tilePoint(x, y, TILE_ALT + 12);
    const n = new THREE.Vector3(dir[0], dir[1], dir[2]);
    for (let i = 0; i < 3; i++) {
      const pos = new THREE.Vector3(base[0], base[1], base[2]).addScaledVector(n, 4);
      const side = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(4);
      this.particleData.push({ pos, vel: new THREE.Vector3(n.x * 26 + side.x, n.y * 26 + side.y, n.z * 26 + side.z), age: 0, life: 1.3 + Math.random() * 0.4, normal: n.clone() });
    }
    if (this.particleData.length > 24) this.particleData.splice(0, this.particleData.length - 24);
  }

  setGhost(tile: { x: number; y: number } | null, ok: boolean, show: boolean, type?: string | null) {
    if (!tile || !show) { this.ghostRing.visible = false; this.ghostTile.visible = false; this.ghostModel.visible = false; return; }
    const p = tilePoint(tile.x, tile.y, 1.5);
    const q = tileQuat(tile.x, tile.y);
    for (const m of [this.ghostRing, this.ghostTile]) { m.position.set(p[0], p[1], p[2]); m.quaternion.set(q[0], q[1], q[2], q[3]); m.visible = true; }
    const col = ok ? 0x5cffa8 : 0xff6b6b;
    (this.ghostRing.material as THREE.MeshBasicMaterial).color.setHex(col);
    (this.ghostTile.material as THREE.MeshBasicMaterial).color.setHex(col);
    if (type && this.kit.bodies[type]) {
      const p2 = tilePoint(tile.x, tile.y, TILE_ALT);
      this.ghostModel.geometry = this.kit.bodies[type];
      this.ghostModel.position.set(p2[0], p2[1], p2[2]); this.ghostModel.quaternion.set(q[0], q[1], q[2], q[3]);
      this.ghostModel.scale.setScalar(machineScale(type)); this.ghostModel.visible = true;
      (this.ghostModel.material as THREE.MeshBasicMaterial).color.setHex(col);
    } else this.ghostModel.visible = false;
  }
  setSelected(tile: Tile | null) {
    if (!tile) { this.selectRing.visible = false; return; }
    const p = tilePoint(tile.x, tile.y, tile.type==='belt'?1.4+elevation(tile,.5):2.9); const q = tileQuat(tile.x, tile.y);
    this.selectRing.position.set(p[0], p[1], p[2]); this.selectRing.quaternion.set(q[0], q[1], q[2], q[3]); this.selectRing.visible = true;
  }
  // ===================================================================== bot + camera
  botFx = START_X + 0.5; botFy = START_Y + 2.7;
  botMoving = false;
  private botWalkPhase = 0;
  botHeadingTarget = 0;
  private camYawSmooth = 0; private camPitchSmooth = 0.46; private camDistSmooth = 180;
  private ground?:WalkMap;
  private groundTiles?:WalkMap['tiles'];
  private groundPlaced=-1;
  private checkFooting=true;
  setGround(state:WalkMap) {
    this.ground=state;
    if(this.groundTiles!==state.tiles||this.groundPlaced!==state.stats.placed) {
      this.checkFooting=true;
      this.groundTiles=state.tiles;
      this.groundPlaced=state.stats.placed;
    }
  }
  // ---------------- flight (jetpack) ----------------
  /** Current altitude above ground (0 = standing on the ground). */
  botAlt = 0;
  /** Jetpack engaged (hovering / flying). */
  botFlying = false;
  /** set true when a landing was refused because a building is below; main shows a toast. */
  landDenied = false;
  /** Unlocked flight tier 0..3 (0 = walking only). */
  flightTier = 0;
  /** Horizontal flight speed currently built up (world units/s). */
  flightSpeed = 0;
  boosting = false;
  private walkCur = 0;
  static HOVER_ALT = 34;
  static WALK_SPEED = WALK_SPEED;
  flightCap(): number { return FLIGHT_TIERS[this.flightTier]?.speed ?? 0; }
  setFlightTier(tier: number): void {
    this.flightTier = Math.max(0, Math.min(FLIGHT_TIERS.length - 1, tier | 0));
    if (this.flightCap() <= 0) { this.botFlying = false; this.flightSpeed = 0; }
  }
  /** Engage / disengage the jetpack. Returns false if flight is not unlocked yet. */
  setFlying(on: boolean): boolean {
    if (on && this.flightCap() <= 0) return false;
    if (on === this.botFlying) return true;
    this.botFlying = on; this.landDenied = false;
    if (!on) this.flightSpeed = Math.min(this.flightSpeed, this.flightCap());
    return true;
  }

  setBot(x: number, y: number) { this.checkFooting=true; this.botFx = x; this.botFy = y; this.camReady = false; }
  botTile(): { x: number; y: number } { return { x: ((Math.round(this.botFx) % MAP_W) + MAP_W) % MAP_W, y: Math.max(0, Math.min(MAP_H - 1, Math.round(this.botFy))) }; }
  /** Grid direction (0=north,1=east,2=south,3=west) the robot is facing. */
  botGridDir(): number { const k = Math.round(this.botHeading / (Math.PI / 2)); return (((-k) % 4) + 4) % 4; }
  private surfacePoint(fx: number, fy: number, alt = 0.32): THREE.Vector3 {
    const lon = ((MAP_W - 0.5 - fx) / MAP_W) * Math.PI * 2;
    const lat = Math.PI * 0.5 - ((fy + 0.5) / MAP_H) * Math.PI;
    const r = SPHERE_RADIUS + alt;
    return new THREE.Vector3(r * Math.cos(lat) * Math.cos(lon), r * Math.sin(lat), r * Math.cos(lat) * Math.sin(lon));
  }
  private fracFromDir(d: THREE.Vector3): { x: number; y: number } {
    let lon = Math.atan2(d.z, d.x); if (lon < 0) lon += Math.PI * 2;
    const lat = Math.asin(Math.max(-1, Math.min(1, d.y / d.length())));
    let fx = MAP_W - 0.5 - (lon / (Math.PI * 2)) * MAP_W;
    fx = ((fx % MAP_W) + MAP_W) % MAP_W;
    const fy = Math.max(0, Math.min(MAP_H - 1, (0.5 - lat / Math.PI) * MAP_H - 0.5));
    return { x: fx, y: fy };
  }
  private frameAt(p: THREE.Vector3): { up: THREE.Vector3; east: THREE.Vector3; north: THREE.Vector3 } {
    const up = p.clone().normalize();
    let e = new THREE.Vector3().crossVectors(up, new THREE.Vector3(0, 1, 0));
    if (e.lengthSq() < 1e-6) e.set(1, 0, 0); e.normalize();
    const n = new THREE.Vector3().crossVectors(e, up).normalize();
    return { up, east: e, north: n };
  }
  /** World-space tangent directions matching screen right / screen up at the robot. */
  screenBasis(): { right: THREE.Vector3; up: THREE.Vector3 } {
    const r = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const u = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    const p = this.surfacePoint(this.botFx, this.botFy); const up = p.clone().normalize();
    r.addScaledVector(up, -r.dot(up)); if (r.lengthSq() < 1e-8) r.set(1, 0, 0); r.normalize();
    u.addScaledVector(up, -u.dot(up)); if (u.lengthSq() < 1e-8) u.set(0, 0, -1); u.normalize();
    return { right: r, up: u };
  }
  /** Move the robot along the surface (or through the air) in a world direction projected onto the tangent plane. */
  moveBot(dirWorld: THREE.Vector3, dt: number, speed = Stage.WALK_SPEED, airborne = false): boolean {
    const p = this.surfacePoint(this.botFx, this.botFy); const up = p.clone().normalize();
    const tang = dirWorld.clone().addScaledVector(up, -dirWorld.dot(up));
    if (tang.lengthSq() < 1e-8) return false;
    tang.normalize();
    const fr = this.frameAt(p);
    this.botHeadingTarget = Math.atan2(tang.dot(fr.east), tang.dot(fr.north));
    const ang = (speed * dt) / (SPHERE_RADIUS + this.botAlt * 0.35);
    const nd = up.clone().multiplyScalar(Math.cos(ang)).addScaledVector(tang, Math.sin(ang)).normalize();
    const f = this.fracFromDir(nd);
    if (f.y < 0.5 || f.y > MAP_H - 1.5) return false;
    const from={x:this.botFx,y:this.botFy};
    const dest=airborne||!this.ground?f:slide(this.ground,from,f);
    if(Math.abs(dest.x-from.x)+Math.abs(dest.y-from.y)<1e-7) return false;
    this.botFx=dest.x; this.botFy=dest.y;
    return true;
  }
  /** main calls this every frame with screen-space input: mx right+, my forward+; boost = accelerate button / Shift. */
  updateBot(dt: number, mx: number, my: number, boost = false): void {
    if(this.checkFooting && this.ground && !this.botFlying && this.botAlt===0) {
      const free=escapeBase(this.ground,{x:this.botFx,y:this.botFy});
      this.botFx=free.x;
      this.botFy=free.y;
      this.checkFooting=false;
    }
    this.boosting = boost;
    let mag = Math.hypot(mx, my);
    // ---------- altitude (lift / hover / land) ----------
    const descending = !this.botFlying && this.botAlt>0;
    const wantAlt = this.botFlying ? Stage.HOVER_ALT : 0;
    if (this.botAlt !== wantAlt) {
      const upRate = this.botFlying ? (46 + 14 * this.flightTier) : 58;
      const diff = wantAlt - this.botAlt;
      this.botAlt += Math.sign(diff) * Math.min(Math.abs(diff), upRate * dt);
    }
    const airborne = this.botAlt > 1.2 || this.botFlying;
    // ---------- horizontal motion ----------
    let moved = false;
    const sb = this.screenBasis();
    if (airborne) {
      const cap = Math.max(1, this.flightCap());
      const cruise = cap * (0.42 + 0.06 * Math.max(0, this.flightTier - 1));   // tier 1: 0.42, tier 2: 0.48, tier 3: 0.54
      let dir: THREE.Vector3;
      if (mag < 0.08 && boost) {
        // boost without joystick: surge forward along the current heading
        const p = this.surfacePoint(this.botFx, this.botFy); const fr = this.frameAt(p);
        dir = fr.east.clone().multiplyScalar(Math.sin(this.botHeading)).addScaledVector(fr.north, Math.cos(this.botHeading));
        mag = 1;
      } else if (mag >= 0.08) {
        dir = sb.right.clone().multiplyScalar(mx).addScaledVector(sb.up, my);
      } else dir = new THREE.Vector3(0, 0, 0);
      if (mag >= 0.08 || boost) {
        const want = (boost ? cap : cruise) * Math.min(1, mag);
        // accelerating: boost ramps up with tier-dependent acceleration (feels like afterburner)
        const accel = boost ? (16 + 15 * this.flightTier) : 42;
        const decel = 26;
        const diff = want - this.flightSpeed;
        if (diff > 0) this.flightSpeed += Math.min(diff, accel * dt);
        else this.flightSpeed -= Math.min(-diff, decel * dt);
        const spd = Math.max(0.01, this.flightSpeed);
        // airborne: terrain & buildings are flown over, only the poles stop us
        if (mag >= 0.08 || boost) moved = this.moveBot(dir, dt, spd, this.botAlt > 4.5);
        if (!moved && mag >= 0.08) {
          // try the tangent direction ignoring the blocked check when skimming low
          moved = this.moveBot(dir, dt, spd, true);
        }
      } else if (this.flightSpeed > 0) {
        // released joystick: glide to a hover (speed decays quickly)
        this.flightSpeed = Math.max(0, this.flightSpeed - 60 * dt);
        if (this.flightSpeed > 0.5) {
          const p = this.surfacePoint(this.botFx, this.botFy); const fr = this.frameAt(p);
          const dir = fr.east.clone().multiplyScalar(Math.sin(this.botHeading)).addScaledVector(fr.north, Math.cos(this.botHeading));
          moved = this.moveBot(dir, dt, this.flightSpeed, true);
        }
      }
    } else {
      this.flightSpeed = 0;
      if (mag <= 0.08) this.walkCur = 0;
      if (mag > 0.08) {
        const dir = sb.right.clone().multiplyScalar(mx).addScaledVector(sb.up, my);
        const targetSpd = Stage.WALK_SPEED * Math.min(1, mag);
        this.walkCur += (targetSpd - this.walkCur) * Math.min(1, dt * 10);
        const spd = Math.max(0.01, this.walkCur);
        moved = this.moveBot(dir, dt, spd, false);

      }
    }
    // ---------- landing check: can't touch down on a building tile ----------
    if (!this.botFlying && this.botAlt <= 0.8) {
      if (descending && this.flightCap()>0 && this.ground && obstructed(this.ground,{x:this.botFx,y:this.botFy})) {
        this.botAlt = Math.max(this.botAlt, 3.5); this.botFlying = true; this.landDenied = true; this.flightSpeed = 0;
      } else { this.botAlt = 0; this.flightSpeed = Math.min(this.flightSpeed, 0); }
    }
    if (!this.botFlying && this.botAlt <= 0.05) { this.botAlt = 0; this.flightSpeed = 0; }
    this.botMoving = moved || (!airborne && mag>.08);
    if (this.botMoving) {
      if (!airborne) this.botWalkPhase += dt * (moved ? 9.5 : 5);
      const d = angleDiff(this.botHeadingTarget, this.botHeading);
      this.botHeading += d * Math.min(1, dt * (airborne ? 6 : 12));
    }
  }
  /** true when the engineer is off the ground (jetpack active or still descending). */
  isAirborne(): boolean { return this.botFlying || this.botAlt > 1.2; }

  private updateCamera(dt: number) {
    const base = this.surfacePoint(this.botFx, this.botFy);
    const upA = base.clone().normalize();
    const p = base.clone().addScaledVector(upA, this.botAlt);
    const fr = this.frameAt(p);
    const altitudeK = 1 + (this.botAlt / Stage.HOVER_ALT) * 0.28;
    const k = this.camReady ? 1 - Math.exp(-10 * dt) : 1;
    this.camYawSmooth += angleDiff(this.cam.yaw, this.camYawSmooth) * k;
    this.camPitchSmooth += (this.cam.pitch - this.camPitchSmooth) * k;
    this.camDistSmooth += (this.cam.dist - this.camDistSmooth) * k;
    const cp = Math.cos(this.camPitchSmooth), sp = Math.sin(this.camPitchSmooth);
    const south = fr.north.clone().multiplyScalar(-1);
    // yaw increases → camera orbits to the robot's left-behind side (west when facing north) → view pans RIGHT (third-person swipe-right = look right)
    const back = south.multiplyScalar(Math.cos(this.camYawSmooth)).addScaledVector(fr.east, -Math.sin(this.camYawSmooth));
    const camDist = this.camDistSmooth * altitudeK;
    const desired = p.clone().addScaledVector(fr.up, sp * camDist).addScaledVector(back, cp * camDist);
    const look = p.clone().addScaledVector(fr.up, 7.0 + this.botAlt * 0.25);
    if (!this.camReady) { this.camPos.copy(desired); this.camLook.copy(look); this.camReady = true; }
    else { this.camPos.lerp(desired, k); this.camLook.lerp(look, k); }
    this.camera.position.copy(this.camPos);
    this.camera.up.copy(fr.up);
    this.camera.lookAt(this.camLook);
    this.camera.updateMatrixWorld();
  }

  private updateRobotVisual(dt: number) {
    const model = this.botModel; if (!model) return;
    const target = this.surfacePoint(this.botFx, this.botFy, 0.32 + this.botAlt);
    if (this.botSmooth.lengthSq() === 0) this.botSmooth.copy(target);
    const sm = this.botSmooth.lerp(target, 1 - Math.exp(-18 * dt));
    sm.setLength(SPHERE_RADIUS + 0.32 + this.botAlt);
    this.botGroup.position.copy(sm);
    const fr = this.frameAt(sm);
    const m = new THREE.Matrix4().makeBasis(fr.east, fr.up, fr.north);
    const q = new THREE.Quaternion().setFromRotationMatrix(m);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.botHeading));
    // lean forward in the air, more when fast / boosting
    if (this.isAirborne()) {
      const cap = Math.max(1, this.flightCap());
      const fast = Math.max(0, Math.min(1, this.flightSpeed / cap));
      const tilt = 0.16 + fast * 0.26 + (this.boosting ? 0.1 : 0);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
    }
    this.botGroup.quaternion.copy(q);
    // animated: walking on foot, hover pose + jet flame when airborne; idle breathing otherwise
    if (this.isAirborne()) {
      poseRobot(model, this.botWalkPhase, 0, this.time, 'fly');
      const burn = this.boosting ? 1.55 : 1;
      const flick = 0.88 + Math.sin(this.time * 31) * 0.07 + Math.sin(this.time * 47) * 0.05;
      model.jet.visible = true; model.jet.scale.set(1, flick * burn, 1);
      model.glow.material.opacity = 0.3 + Math.sin(this.time * 9) * 0.06;
    } else {
      poseRobot(model, this.botWalkPhase, this.botMoving ? 1 : 0, this.time, 'ground');
      model.jet.visible = false;
      if (!this.botMoving) this.botWalkPhase += dt * 0.4;
    }
    // the ground ring marks the tile under the robot; it fades/shrinks as the robot climbs
    const ringMesh = this.botGroundRing;
    if (ringMesh) {
      const k = 1 - Math.min(1, this.botAlt / Stage.HOVER_ALT) * 0.45;
      ringMesh.scale.setScalar(k); (ringMesh.material as THREE.MeshBasicMaterial).opacity = 0.4 * (0.35 + 0.65 * k);
    }
  }

  // ===================================================================== picking / projection
  resize(w: number, h: number) {
    this.width = Math.max(1, Math.floor(w)); this.height = Math.max(1, Math.floor(h));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    // portrait phones get a wider vertical FOV so the horizontal field stays usable
    this.camera.fov = this.width < this.height ? 56 : 46;
    this.camera.updateProjectionMatrix();
    this.dysonCamera.aspect = this.width / this.height; this.dysonCamera.fov = this.width < this.height ? 60 : 45; this.dysonCamera.updateProjectionMatrix();
    if (this.composer) { this.composer.setSize(this.width, this.height); }
  }
  private setupComposer() {
    if (this.composer) return;
    try {
      const comp = new EffectComposer(this.renderer);
      comp.setPixelRatio(this.renderer.getPixelRatio());
      comp.setSize(this.width, this.height);
      comp.addPass(new RenderPass(this.scene, this.camera));
      const bloom = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.22, 0.5, 0.9);
      comp.addPass(bloom);
      comp.addPass(new OutputPass());
      this.composer = comp; this.bloomPass = bloom;
    } catch (e) { console.warn('bloom unavailable', e); this.composer = null; }
  }
  setQuality(q: 'low' | 'high') { this.quality = q; if (q === 'high') this.setupComposer(); }
  private fpsAcc = 0; private fpsFrames = 0; private fpsChecks = 0;
  private adaptQuality(dt: number) {
    if (this.quality !== 'high') return;
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc < 3.0) return;
    const fps = this.fpsFrames / this.fpsAcc; this.fpsAcc = 0; this.fpsFrames = 0; this.fpsChecks++;
    // slow device → drop bloom + render at 1x pixel ratio; check twice so a one-off hitch does not count
    if (fps < 22 && this.fpsChecks >= 2) { this.setQuality('low'); this.renderer.setPixelRatio(1); this.resize(this.width, this.height); }
  }
  pickObject(s:WalkMap,px:number,py:number):Tile|undefined {
    const ray=new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(px/this.width*2-1,1-py/this.height*2),this.camera);
    const ground=ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(),SPHERE_RADIUS),new THREE.Vector3());
    if(ground) ray.far=ground.distanceTo(ray.ray.origin)+.2;
    const objects=this.beltMesh?[this.beltMesh,...this.buildingMeshes]:this.buildingMeshes;
    for(const hit of ray.intersectObjects(objects,false)) {
      if(hit.object===this.beltMesh && hit.faceIndex!=null) {
        let lo=0,hi=this.beltFaces.length;
        while(lo+1<hi) {
          const mid=(lo+hi)>>1;
          if(this.beltFaces[mid].start<=hit.faceIndex) lo=mid; else hi=mid;
        }
        return this.beltFaces[lo]?.lane;
      }
      if(hit.instanceId!=null) {
        const t=hit.object.userData.locations?.[hit.instanceId];
        if(t) return s.tiles[t.x+','+t.y];
      }
    }
    // Allow a small finger margin around narrow decks, including ramps.
    let nearest:BeltTile|undefined,best=10;
    for(const b of this.lanes) {
      const input=this.defaultEntry.get(b)!;
      for(const u of [.15,.5,.85]) {
        const c=track(b,input,u);
        const pt=this.projectDir(c.x,c.y,TILE_ALT+.78+elevation(b,u));
        if(!pt.visible) continue;
        const d=Math.hypot(pt.px-px,pt.py-py);
        if(d<best) {best=d;nearest=b;}
      }
    }
    return nearest;
  }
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
    const facing=this.camera.position.dot(V(p))>SPHERE_RADIUS*(SPHERE_RADIUS+alt);
    return { px: (v.x * 0.5 + 0.5) * this.width, py: (0.5 - v.y * 0.5) * this.height, visible: facing && v.z>=-1 && v.z<1 };
  }

  /** Place-effect: expanding glowing ring + floating diamond at a tile (called when the player paints a belt / place a building). */
  placePulse(x: number, y: number, color = 0x6ff2ff) {
    const ringGeo = new THREE.RingGeometry(3.0, 4.6, 32); ringGeo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const mesh = new THREE.Mesh(ringGeo, mat);
    const p = tilePoint(x, y, 1.2); const q = tileQuat(x, y);
    mesh.position.set(p[0], p[1], p[2]); mesh.quaternion.set(q[0], q[1], q[2], q[3]); mesh.scale.setScalar(0.6); mesh.renderOrder = 9;
    this.scene.add(mesh);
    this.placeFx.push({ mesh, age: 0, life: 0.75, scale: 1.9 });
    // floating diamond spark above the tile
    const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 2.4, 2.6), toneMapped: false, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
    spark.position.copy(mesh.position).add(new THREE.Vector3(p[0], p[1], p[2]).normalize().multiplyScalar(3.2));
    this.scene.add(spark);
    this.placeFx.push({ mesh: spark, age: 0, life: 0.95, scale: 1.8 });
  }
  private updatePlaceFx(dt: number) {
    for (let i = this.placeFx.length - 1; i >= 0; i--) {
      const fx = this.placeFx[i]; fx.age += dt;
      const u = fx.age / fx.life;
      if (u >= 1) { this.scene.remove(fx.mesh); (fx.mesh.material as any).dispose?.(); this.placeFx.splice(i, 1); continue; }
      const ease = 1 - Math.pow(1 - u, 2);
      fx.mesh.scale.setScalar(0.6 + ease * fx.scale);
      (fx.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - u) * 0.95;
      if (fx.mesh.geometry.type === 'OctahedronGeometry') fx.mesh.rotation.y += dt * 4;
      fx.mesh.position.addScaledVector(fx.mesh.userData.up ?? new THREE.Vector3(0, 0, 0), dt * 0.5);
    }
  }

  // ===================================================================== frame
  render(state: any, dt: number, view?: RenderHints) {
    this.time += dt;
    this.sync(state);
    if(view) {
      const type=view.sorting?'sorter':view.bridging?'bridge':view.ghostType??'';
      const cells=view.showGhost && view.hoverTile ? view.line ?? [{...view.hoverTile,dir:view.facing}] : [];
      this.portHints.update(state,type,this.botFx,this.botFy,cells[0],view.end??cells.at(-1),this.time);
      this.preview.update(state,cells,type,this.kit.bodies[type],machineScale(type),!!view.ghostOk,view.focus,view.links,view.end);
      this.editing.update(state,view.edit,this.kit.bodies,machineScale,view.delta,view.valid,view.stacking);
      this.removal.update(state,view.removing,this.kit.bodies,machineScale);
      this.setSelected(view.selected?view.edit[0]??null:null);
    }
    this.updateWeather(state, dt);
    if (this.mode === 'planet') {
      this.adaptQuality(dt);
      this.cam.update(dt);
      this.updateCamera(dt);
      this.updateRobotVisual(dt);
      this.updateBotVisualOnly(dt);
      this.updateOreLod();
      this.updatePlaceFx(dt);
      this.stars.position.copy(this.camera.position);
      this.starDust.position.copy(this.camera.position);
      if (this.quality === 'high' && !this.composer) this.setupComposer();
      if (this.quality === 'high' && this.composer && this.bloomPass) {
        this.composer.render(dt);
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    } else {
      this.renderDyson(state, dt);
    }
  }
  private updateBotVisualOnly(_dt: number) { /* reserved for future walk dust */ }
  // ===================================================================== Dyson star view
  private buildDyson() {
    this.dysonCamera = new THREE.PerspectiveCamera(45, 1, 1, 6000);
    this.dysonScene.background = new THREE.Color(0x02040a);
    this.dysonScene.add(new THREE.HemisphereLight(0x88aaff, 0x000000, 1.0));
    this.dysonScene.add(new THREE.AmbientLight(0x334466, 0.6));
    this.dysonSun = new THREE.Mesh(new THREE.SphereGeometry(16, 32, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 2.4, 1.1), toneMapped: false }));
    this.dysonScene.add(this.dysonSun);
    const gc = document.createElement('canvas'); gc.width = gc.height = 128; const g = gc.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,244,205,1)'); grad.addColorStop(0.25, 'rgba(255,196,100,0.55)'); grad.addColorStop(1, 'rgba(255,150,50,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    const glowTex = new THREE.CanvasTexture(gc);
    this.dysonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.dysonGlow.scale.set(170, 170, 1); this.dysonScene.add(this.dysonGlow);
    const sailGeo = new THREE.PlaneGeometry(3.6, 3.6);
    const sailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.0, 1.0), side: THREE.DoubleSide, transparent: true, opacity: 0.95, toneMapped: false });
    this.dysonSails = new THREE.InstancedMesh(sailGeo, sailMat, 100); this.dysonSails.count = 0; this.dysonSails.frustumCulled = false;
    this.dysonScene.add(this.dysonSails);
    this.dysonShell = new THREE.Mesh(new THREE.IcosahedronGeometry(66, 2), new THREE.MeshBasicMaterial({ color: 0x7fd4ff, wireframe: true, transparent: true, opacity: 0.0 }));
    this.dysonScene.add(this.dysonShell);
    // starfield for the dyson scene
    const N = 900; const pos = new Float32Array(N * 3); let s = 4242;
    for (let i = 0; i < N; i++) { const u = (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296 * 2 - 1; const th = (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296 * Math.PI * 2; const cp = Math.sqrt(1 - u * u); pos[i * 3] = 1300 * cp * Math.cos(th); pos[i * 3 + 1] = 1300 * u; pos[i * 3 + 2] = 1300 * cp * Math.sin(th); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xbfd6ff, size: 2, sizeAttenuation: false })); this.dysonScene.add(stars);
  }
  private renderDyson(state: any, dt: number) {
    const sails = Math.min(100, state.dyson?.sails || 0);
    if (sails !== this.dysonCount) {
      this.dysonCount = sails; const dummy = new THREE.Object3D(); const golden = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < sails; i++) {
        const t = i + 0.5; const yy = 1 - (2 * t) / 101; const r = Math.sqrt(Math.max(0, 1 - yy * yy)); const th = golden * i; const R = 66;
        dummy.position.set(R * r * Math.cos(th), R * yy * 0.72, R * r * Math.sin(th));
        dummy.lookAt(0, 0, 0); dummy.rotateZ(th * 0.3); dummy.scale.setScalar(1 + (i % 3) * 0.1); dummy.updateMatrix();
        this.dysonSails.setMatrixAt(i, dummy.matrix);
      }
      this.dysonSails.count = sails; this.dysonSails.instanceMatrix.needsUpdate = true;
      (this.dysonShell.material as THREE.MeshBasicMaterial).opacity = sails >= 100 ? 0.42 : Math.min(0.2, sails / 100 * 0.2);
    }
    this.clock += dt;
    const t = this.clock;
    this.dysonSails.rotation.y = t * 0.12; this.dysonShell.rotation.y = t * 0.08; this.dysonSun.scale.setScalar(1 + 0.03 * Math.sin(t * 2));
    const cd = 300;
    this.dysonCamera.position.set(Math.sin(t * 0.12) * cd * 0.5, 60 + Math.sin(t * 0.2) * 20, Math.cos(t * 0.12) * cd);
    this.dysonCamera.lookAt(0, 0, 0);
    if (this.quality === 'high' && this.composer && this.bloomPass) {
      const oldScene = this.composer.passes[0] as any;
      if (oldScene && oldScene.scene) oldScene.scene = this.dysonScene;
      this.composer.render(dt);
      if (oldScene && oldScene.scene) oldScene.scene = this.scene;
    } else this.renderer.render(this.dysonScene, this.dysonCamera);
  }
}

// ===================================================================== belt geometry
function makeBeltGeometry(): THREE.BufferGeometry {
  // local +Z = travel direction, +Y = up. Detailed slab + moving chevrons + rails.
  const parts: THREE.BufferGeometry[] = [];
  const mk = (geoIn: THREE.BufferGeometry, hex: number) => {
    const g = geoIn.index ? geoIn.toNonIndexed() : geoIn;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    const c = new THREE.Color(hex); const n = g.attributes.position.count; const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3)); parts.push(g);
  };
  const slab = new THREE.BoxGeometry(9.2, 0.55, 9.2); slab.translate(0, 0.3, 0); mk(slab, 0x22374f);
  const inner = new THREE.BoxGeometry(8.2, 0.15, 8.4); inner.translate(0, 0.62, 0); mk(inner, 0x2d4a66);
  // side rails
  const r1 = new THREE.BoxGeometry(0.55, 0.62, 9.2); r1.translate(-4.45, 0.68, 0); mk(r1, 0x6d8298);
  const r2 = new THREE.BoxGeometry(0.55, 0.62, 9.2); r2.translate(4.45, 0.68, 0); mk(r2, 0x6d8298);
  // glowing cyan arrowheads pointing +Z (one per tile)
  for (const s of [-1, 1]) {
    const arm = new THREE.BoxGeometry(4.4, 0.16, 0.55);
    arm.rotateY(s * Math.PI / 4); arm.translate(0, 0.74, 0.30); mk(arm, 0x55e8ff);
  }
  // support ribs
  for (const z of [-4.1, 4.1]) {
    const rib = new THREE.BoxGeometry(9.4, 0.32, 0.5); rib.translate(0, 0.32, z); mk(rib, 0x3a5878);
  }
  const g = mergeGeometries(parts, false)!;
  g.computeBoundingSphere();
  return g;
}

function nbTile(x: number, y: number, dir: number): { x: number; y: number } | null {
  const d = DIRS[dir] || DIRS[0]; const ny = y + d[1]; if (ny < 0 || ny >= MAP_H) return null;
  return { x: ((x + d[0]) % MAP_W + MAP_W) % MAP_W, y: ny };
}
/** Socket + chevron marker for a machine port: local +Z points OUT of the machine toward the belt. */
function makePortGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const flat = (g: THREE.BufferGeometry, color: number) => {
    const gg = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(color); const n = gg.attributes.position.count; const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; } gg.setAttribute('color', new THREE.BufferAttribute(arr, 3)); parts.push(gg); return gg;
  };
  const box = (w:number,h:number,d:number,x:number,y:number,z:number,c:number) =>
    flat(new THREE.BoxGeometry(w,h,d).translate(x,y,z),c);
  box(5.4,4,1.6,0,2,0,0x26343d);
  for (const sign of [-1,1]) box(0.55,4,1,sign*2.48,2,0.92,0xbfcbda);
  box(5.45,0.52,1.6,0,4,0.6,0xe6ecf3);
  box(3.2,0.32,0.2,0,3.5,1.3,0xffffff);
  const g = mergeGeometries(parts, false)!; g.computeVertexNormals(); g.computeBoundingSphere(); return g;
}
