import {stackable,topFloor} from '../game/labs';
import { orbitalProfile, escapeSpeed, orbitPoint, type Orbit } from '../game/orbit';
import { ATMOSPHERE_HEIGHT, TAKEOFF_HEIGHT, BURST_FACTOR, clearsGravity, coastDirection, baseFlightPower, flightPower, orbitalFlightPower, descentSpeed, flightStep, stopped } from '../game/flight';
import {lanePoint} from '../game/tracks';
import {CargoView} from './cargo';
import {pickSorter,sorterCenters,SorterMarks} from './sorterPicking';
import {InstanceWindow,SurfaceView,VisibleRanges,upload} from './visibility';
import {FleetView} from './fleet';
import {UNIT} from '../game/beltGrid';
import {pitch,snapColumn,wrapColumn} from '../game/rings';
import {footprint} from '../game/forest';
import {HarvestBeam} from './harvestBeam';
import type {Target} from '../game/harvest';
import {biosphere} from './biome';
import {textureUrl} from '../platform/resources';
import type {GeneratedMap} from '../game/types';
import type {EcologyMode} from '../game/galaxy';
// Three.js stage (v2): a whole-sphere planet with a third-person engineer robot, PBR materials, bloom lighting.
import {sky,corona} from './launchShaders';
import {globe,orbitAt,poseGlobe} from './orbits';
import {sunDirection,toPlanetFrame,spinAngle,axialTilt} from '../game/astronomy';
import type {Galaxy} from '../game/galaxy';
import {escapeBase,obstructed,slide} from '../game/walking';
import type {GameState as WalkMap} from '../game/types';
import {terrain} from '../game/coast';
import {skimVelocity,SKIM_HEIGHT} from '../game/flight';
import {floorAltitude,floorPort} from './storey';
import { radius,socket as resolvePort } from '../game/layout';
import {cellScale, mount as socketPoint,assemblerScale,type Dock } from './planning';
import { PortHints, Blueprint, RemovalPreview, arm, beamHeight, parcelSize, suspendedY } from './planning';
import { OreMarkers } from './oreMarkers';
import { sorterSpan,sorterTile,beltRun,beltMouth,endsAtMachine,accepts,connections,entries,outputs } from '../game/logistics';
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
  SPHERE_RADIUS,
} from '../geo/sphere';
import { getBuildingKit, TILE_ALT } from './geoKit';
import { buildRobot, poseRobot, type RobotModel } from './robot';
import {Gait} from './robotMotion';
import { getOreKit, type OreId } from './oreKit';
import { getFarOreGeometry } from './oreLod';
import { getAnimKit, type RotorPart } from './animKit';
import { BELT_SURFACE, buildDeck, makeBeltTexture, endInset, elevation } from './beltKit';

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
  removingSorters?: readonly Sorter[];
  selectedSorter?: Sorter;
  line?: { x: number; y: number; dir:Direction; level?:number; rise?:number }[];
  facing:Direction; sorting:boolean; bridging:boolean; end: {x:number;y:number}|null;
  sourceDock?:Dock;targetDock?:Dock;
  startStorey?:number;endStorey?:number;
  hoverTile?: { x: number; y: number } | null; ghostOk?: boolean; showGhost?: boolean;
  selected?: { x: number; y: number; storey?:number } | null;
  ghostType?: string | null;
  bot?: { x: number; y: number; moving: boolean; heading?: number } | null;
}

import {portless,powerReport,type GridReport} from '../game/powerGrid';
import {PowerLights,inactiveProducer,unpowered} from './powerLights';
import {PowerOverlay} from './powerOverlay';
export class Stage {
  private fields=new PowerOverlay();
  /** Power facilities whose field is currently interactive/visible. */
  get visibleFields(): readonly Tile[] { return this.fields.visibleFields; }
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  cam: BotCamera;
  canvas: HTMLCanvasElement;
  mode: 'planet' | 'dyson' = 'planet';
  width = 1; height = 1;
  /** current robot position (set by main from persistent state) */
  bot: BotState = { x: START_X, y: START_Y };
  private camReady = false;
  private camUp = new THREE.Vector3(0, 1, 0);

  private kit = getBuildingKit();
  private alloy = new THREE.MeshStandardMaterial({vertexColors:true,metalness:.49,roughness:.33});
  private matBody = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.22, roughness: 0.48, envMapIntensity: 0.6 });
  private matEmissive = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private powerLights = new PowerLights();
  private readonly view=new SurfaceView();
  private batches:InstanceWindow[]=[];
  private beltWindow?:VisibleRanges<{start:number;lane:BeltTile}>;
  private portWindow?:InstanceWindow;
  private windWindow?:InstanceWindow;
  private cameraRevision=-1;
  private liveArms=new Map<Sorter,ReturnType<typeof arm>>();
  private matVertexOld = new THREE.MeshBasicMaterial({ vertexColors: true });
  private buildingMeshes: THREE.Object3D[] = [];
  private beltMesh: THREE.Mesh | null = null;
  private beltFaces:{start:number;lane:BeltTile}[]=[];
  private covered = new Set<string>();
  private lanes: BeltTile[] = [];
  private defaultEntry = new Map<BeltTile, Direction>();
  private ports: { target: Tile; source: Tile; output: boolean }[] = [];
  private portTimer = 0;
  private beltDeckTex: THREE.CanvasTexture | null = null;
  private beltDeckMat: THREE.MeshStandardMaterial | null = null;
  private windBodyMesh: THREE.InstancedMesh | null = null;
  private windBladeMesh: THREE.InstancedMesh | null = null;
  private windTiles: { x: number; y: number }[] = [];
  private cargo!:CargoView;
  private itemDummy = new THREE.Object3D();
  private dropPhases = new WeakMap<object,number>();
  private itemColor = new THREE.Color();
  private preview = new Blueprint();
  private editing=new RemovalPreview();
  private removal = new RemovalPreview();
  private sorterMarks=new SorterMarks(this.removal.cross);
  private markers=new OreMarkers();
  private portHints=new PortHints();
  private stops=new Map<BeltTile,number>();
  private starts=new Map<BeltTile,number>();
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
  private galaxyPoints!: THREE.Points;
  private galaxySignature = '';
  private skyGalaxySeed?:number;
  private readonly skylight=new THREE.HemisphereLight(0xb8dbff,0x6e7892,1);
  private readonly moon=new THREE.DirectionalLight(0x8bafff,.55);
  private readonly lamp=new THREE.PointLight(0xffd29b,0,52,1.65);
  private readonly solarAxis=new THREE.Vector3();
  private sunLight!: THREE.DirectionalLight;
  private readonly skyTime={value:0};
  private readonly skyPlanets:ReturnType<typeof globe>[]=[];
  private readonly homeOffset=new THREE.Vector3();
  private readonly sunSprite=new THREE.Mesh(new THREE.PlaneGeometry(4,4),new THREE.ShaderMaterial({
    uniforms:{time:this.skyTime},transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`varying vec2 pos;
      void main(){
        pos=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:corona,
  }));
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
  get heading(){return this.botHeading;}
  harvesting?:Target;
  private beam=new HarvestBeam();
  private treeRevision=-1;
  private cleared=new Set<string>();
  pickTree(px:number,py:number) {
    const ray=new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(px/this.width*2-1,1-py/this.height*2),this.camera);
    const ground=ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(),SPHERE_RADIUS),new THREE.Vector3());
    if(ground)ray.far=ground.distanceTo(ray.ray.origin);
    return this.biome?.pickTree(ray);
  }
  private gait = new Gait();
  private flightPose = 0;
  private flightTilt = 0;
  private flightBank = 0;
  private flightClimb = 0;
  private jetIntensity = 0;
  private botAnchor = new THREE.Object3D();
  private botGroundRing: THREE.Mesh | null = null;
  private quality: 'low' | 'high' = 'high';
  private time = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const cores=navigator.hardwareConcurrency||8;
    const memory=Number((navigator as Navigator & {deviceMemory?:number}).deviceMemory||0);
    const lowEnd=cores<=4||(memory>0&&memory<=4);
    this.quality=lowEnd?'low':'high';
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowEnd, alpha: false, powerPreference: 'high-performance' });
    // A capped DPR avoids a quadratic fill-rate spike on mid-range phones.
    // High-end devices retain a crisp 1.75x target, while low-end devices
    // start at 1.25x and skip bloom until the user explicitly selects high.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowEnd?1.25:1.75));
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

    this.scene.add(this.skylight,this.moon,this.lamp);
    this.sunLight = new THREE.DirectionalLight(0xffdc9c, 3.0);
    this.sunLight.position.set(380, 520, -110);
    this.scene.add(this.sunLight);
    this.moon.position.set(-400,160,380);

    this.buildStars();
    this.buildPlanet();
    this.buildAtmosphere();
    this.buildMarkers();
    this.buildEffects();
    this.buildRobotModel();

    this.resize(canvas.clientWidth || 1, canvas.clientHeight || 1);
  }

  // ===================================================================== stars
  private buildStars() {
    // Draw the launch sky behind terrain, sampling the dust field in world space.
    const space=new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({
      uniforms:{preview:{value:1},time:{value:0}},
      depthWrite:false,
      vertexShader:`
        varying vec2 pos;
        void main(){
          vec3 ray=vec3(position.x/projectionMatrix[0][0],position.y/projectionMatrix[1][1],-1.)*mat3(viewMatrix);
          pos=vec2(ray.x+.3*ray.z,ray.y-.48*ray.z)*2.;
          gl_Position=vec4(position.xy,1.,1.);
        }`,
      fragmentShader:sky
    }));
    space.frustumCulled=false;
    space.renderOrder=-100;
    this.scene.add(space);
    const mk = (N: number, size: number, spread: number, seed: number) => {
      const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
      let s = seed; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
      for (let i = 0; i < N; i++) {
        const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = spread + rnd() * 500;
        const cp = Math.sqrt(1 - u * u);
        pos[i * 3] = r * cp * Math.cos(th); pos[i * 3 + 3 - 3 + 1] = r * u; pos[i * 3 + 2] = r * cp * Math.sin(th);
        const t = rnd(); const b = 0.25 + rnd() * 0.75;
        col[i * 3] = b * (t > 0.85 ? 1.0 : 0.86); col[i * 3 + 1] = b * (t > 0.85 ? 0.9 : 0.92); col[i * 3 + 2] = b * (t > 0.85 ? 0.58 : 1.0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const stamp=document.createElement('canvas');
      stamp.width=stamp.height=32;
      const ctx=stamp.getContext('2d')!;
      const glow=ctx.createRadialGradient(16,16,0,16,16,16);
      glow.addColorStop(0,'#fff');glow.addColorStop(.21,'#ffffffde');
      glow.addColorStop(.46,'#ffffff28');glow.addColorStop(1,'#ffffff00');
      ctx.fillStyle=glow;ctx.fillRect(0,0,32,32);
      const mat = new THREE.PointsMaterial({ size:size*2.6,map:new THREE.CanvasTexture(stamp),blending:THREE.AdditiveBlending, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false });
      const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; return pts;
    };
    this.stars = mk(3450, 1.4, 1500, 12345); this.scene.add(this.stars);
    this.starDust = mk(1850, 1.0, 900, 991); (this.starDust.material as THREE.PointsMaterial).opacity = 0.18; this.scene.add(this.starDust);
    const galaxyGlow = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexColors: true,
      vertexShader: 'attribute float pointSize; varying vec3 tint; void main(){tint=color; gl_PointSize=pointSize; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: 'varying vec3 tint; void main(){vec2 p=gl_PointCoord-.5; float r=length(p)*2.; float halo=1.-smoothstep(.12,1.,r); float core=1.-smoothstep(.0,.42,r); gl_FragColor=vec4(tint*(halo*.7+core*1.8),halo*.86+core*.14);}',
    });
    this.galaxyPoints = new THREE.Points(new THREE.BufferGeometry(), galaxyGlow);
    this.galaxyPoints.frustumCulled = false; this.scene.add(this.galaxyPoints);
    this.sunSprite.scale.setScalar(650);
    this.scene.add(this.sunSprite);
  }

  private updateSky(galaxy:Galaxy,seconds:number,mode:EcologyMode='varied') {
    const system=galaxy?.systems[0];
    if(!system) return;
    if(this.skyGalaxySeed!==galaxy.seed) {
      for(const body of this.skyPlanets) {
        if(body) {
          this.scene.remove(body);
          body.geometry.dispose();
          body.material.dispose();
        }
      }
      this.skyPlanets.length=0;
      this.skyGalaxySeed=galaxy.seed;
    }
    const home=system.planets[0];
    orbitAt(home,seconds,this.homeOffset,system);
    this.sunLight.position.set(...sunDirection(home,seconds,system)).multiplyScalar(650);
    const frame=new THREE.Quaternion().setFromEuler(new THREE.Euler(0,spinAngle(home,seconds,system),axialTilt(home,system),'ZXY')).invert();
    this.stars.quaternion.copy(frame);this.starDust.quaternion.copy(frame);this.galaxyPoints.quaternion.copy(frame);
    const sun=this.solarAxis.copy(this.sunLight.position).normalize();
    const up=this.skylight.position.copy(this.botGroup.position).normalize();
    const altitude=up.dot(sun);
    const day=THREE.MathUtils.smoothstep(altitude,-.22,.35);
    const dusk=1-THREE.MathUtils.smoothstep(Math.abs(altitude),0,.38);
    this.sunLight.color.setRGB(1,.88-.42*dusk,.68-.49*dusk);
    this.sunLight.intensity=3.25;
    this.skylight.intensity=.2+.84*day;
    this.moon.position.copy(sun).negate();
    this.moon.intensity=.17;
    this.lamp.position.copy(this.botGroup.position).addScaledVector(up,16);
    this.lamp.intensity=130*(1-day);
    // Keep the sky behind the entire planet as the camera climbs away from it.
    const skyScale = 1 + this.botAlt / 850;
    const sunlight = day * (1 - THREE.MathUtils.smoothstep(this.botAlt, 20, 110));
    this.stars.scale.setScalar(skyScale);
    this.starDust.scale.setScalar(skyScale);
    this.galaxyPoints.scale.setScalar(skyScale);
    this.sunSprite.scale.setScalar(650 * skyScale);
    (this.stars.material as THREE.PointsMaterial).opacity=.23-sunlight*.21;
    (this.starDust.material as THREE.PointsMaterial).opacity=.09-sunlight*.085;
    (this.clouds.material as THREE.MeshStandardMaterial).opacity=(.09+.13*day)*THREE.MathUtils.smoothstep(this.cam.dist,115,410);
    this.sunSprite.position.copy(this.camera.position).addScaledVector(this.sunLight.position,5 * skyScale);
    this.sunSprite.quaternion.copy(this.camera.quaternion);
    for(let i=1;i<system.planets.length;i++){
      const p=system.planets[i];
      if(!this.skyPlanets[i]){
        const body=globe(p,galaxy.seed,this.skyTime,mode);
        this.skyPlanets[i]=body;
        this.scene.add(body);
      }
      const body=this.skyPlanets[i];
      orbitAt(p,seconds,body.position,system).sub(this.homeOffset);
      const au=body.position.length();
      body.position.set(...toPlanetFrame(home,seconds,body.position.toArray(),system));
      body.scale.setScalar(skyScale*8*p.radius/Math.max(.3,au));
      body.position.setLength(2900*skyScale).add(this.camera.position);
      poseGlobe(body,p,seconds,system);
      body.quaternion.premultiply(frame);
    }
    const systems=galaxy.systems;
    const signature=galaxy.seed+':'+systems.length;
    if(signature===this.galaxySignature) return;
    this.galaxySignature=signature;
    const pos: number[] = [], colors: number[] = [], sizes: number[] = [];
    const palette: Record<string, [number, number, number]> = {
      yellow: [1, .78, .42], red: [1, .34, .23], blue_giant: [.42, .72, 1], radio: [.68, .5, 1], black_hole: [.95, .82, .58],
    };
    for (const system of systems) {
      const p = system.positionAU ?? system.position;
      if (!p || (p.x === 0 && p.y === 0 && p.z === 0)) continue;
      // Keep the generated three-dimensional AU spacing. The shared display
      // scale fits the current playable region within the sky camera's range.
      const v = new THREE.Vector3(p.x, p.y, p.z).multiplyScalar(.02);
      pos.push(v.x, v.y, v.z);
      colors.push(...(palette[system.starType] ?? palette.yellow));
      sizes.push(system.starType==='blue_giant'?22:system.starType==='black_hole'?19:system.starType==='radio'?17:14);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('pointSize', new THREE.Float32BufferAttribute(sizes, 1));
    this.galaxyPoints.geometry.dispose(); this.galaxyPoints.geometry = geo;
  }

  // ===================================================================== planet
  private buildPlanet() {
    const tex = new THREE.TextureLoader().load(textureUrl('planet_albedo'));
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const R0 = SPHERE_RADIUS - 1.2;
    this.basePlanet = new THREE.Mesh(new THREE.SphereGeometry(R0, 96, 64), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.82, metalness: 0.05, envMapIntensity: 0.35 }));
    this.basePlanet.rotation.y = Math.PI * 0.5; // match tile longitude orientation
    this.scene.add(this.basePlanet);
    // thin cloud layer (soft speckled opacity from a second texture)
    const ct = new THREE.TextureLoader().load(textureUrl('clouds'));
    ct.colorSpace = THREE.SRGBColorSpace; ct.wrapS = THREE.RepeatWrapping;
    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(SPHERE_RADIUS + 26, 128, 72), new THREE.MeshStandardMaterial({ map: ct, transparent: true, opacity: 0.45, depthWrite: false, roughness: 1, metalness: 0, alphaMap: ct }));
    this.clouds.rotation.y = Math.PI * 0.5; this.scene.add(this.clouds);
  }

  private buildAtmosphere() {
    this.atmosphere=new THREE.Mesh(
      new THREE.SphereGeometry(SPHERE_RADIUS+ATMOSPHERE_HEIGHT,112,64),
      new THREE.ShaderMaterial({
        transparent:true,depthWrite:false,side:THREE.BackSide,blending:THREE.AdditiveBlending,
        uniforms:{sun:{value:this.solarAxis},radius:{value:SPHERE_RADIUS}},
        vertexShader:`
          varying vec3 world;
          void main(){
            world=(modelMatrix*vec4(position,1.)).xyz;
            gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
          }`,
        fragmentShader:`
          varying vec3 world;
          uniform vec3 sun;
          uniform float radius;
          void main(){
            vec3 ray=normalize(world-cameraPosition);
            vec3 tangent=cameraPosition-ray*min(0.,dot(cameraPosition,ray));
            float height=max(0.,length(tangent)-radius);
            float density=exp(-height*.063)*(1.-smoothstep(35.,54.,height));
            vec3 up=normalize(tangent);
            float daylight=smoothstep(-.24,.37,dot(up,sun));
            float twilight=exp(-abs(dot(up,sun))*7.);
            float glare=pow(max(0.,dot(ray,sun)),9.);
            vec3 sky=mix(vec3(.045,.11,.29),vec3(.17,.49,1.),daylight);
            sky+=vec3(1.,.36,.085)*twilight*(.42+glare);
            sky+=vec3(.65,.84,1.)*daylight*exp(-height*.21)*.47;
            gl_FragColor=vec4(sky,density*.84);
          }`
      }));
    this.scene.add(this.atmosphere);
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
    this.cargo=new CargoView(this.scene);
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
  private oreRevision=-1;
  private depleted?:number;
  private factoryTiles?:WalkMap['tiles'];
  private displayGrid?:GridReport;
  private nextGrid=0;
  private rotors: {part:RotorPart;mesh:THREE.InstancedMesh;body:InstanceWindow}[]=[];
  private placeFx: { mesh: THREE.Mesh; age: number; life: number; scale: number }[] = [];
  private portMeshes: THREE.InstancedMesh[] = [];
  private baseFovKick = 0;
  private gridOverlay: THREE.Mesh | null = null;

  /** Natural (seamless) ground sphere + ore patch quads; the build grid is a separate overlay shown only in build mode. */
  private biome?:ReturnType<typeof biosphere>;
  private deposits?:GeneratedMap;
  buildTerrain(map:GeneratedMap,mode:EcologyMode) {
    this.deposits=map;
    this.treeRevision=-1;
    this.biome?.dispose();
    const {res}=map;
    if (this.terrainMesh) { this.scene.remove(this.terrainMesh); this.terrainMesh.geometry.dispose(); }
    if (this.terrainMat) this.terrainMat.dispose();
    for (const m of this.oreMeshes) { ((m as THREE.Mesh).material as THREE.Material).dispose(); this.scene.remove(m); (m as any).dispose?.(); }
    this.oreMeshes = [];
    this.oreGroups = [];
    if (this.gridOverlay) { this.scene.remove(this.gridOverlay); this.gridOverlay.geometry.dispose(); (this.gridOverlay.material as THREE.Material).dispose(); }
    const R = SPHERE_RADIUS + 0.22;
    this.biome=biosphere(map,mode);
    this.scene.add(this.biome.group);
    const {geo,mat}=this.biome;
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
        const hsh = Math.abs(Math.sin(t.x * 127.1 + t.y * 311.7) * 43758.5453) % 1;
        dummyOre.position.set(p[0], p[1], p[2]);
        dummyOre.quaternion.set(q[0], q[1], q[2], q[3]);
        dummyOre.rotateY(((hsh * 4) | 0) * (Math.PI / 2) + (hsh - 0.5) * 0.3);
        const sc = 0.49 + hsh * 0.07;
        dummyOre.scale.setScalar(sc);
        dummyOre.updateMatrix();
        mats.push(dummyOre.matrix.clone());
        centres.push(new THREE.Vector3(p[0], p[1], p[2]));
      });
      hiBody.count = 0; loBody.count = 0; if (hiGlow) hiGlow.count = 0;
      this.scene.add(hiBody); this.scene.add(loBody); if (hiGlow) this.scene.add(hiGlow);
      this.oreMeshes.push(hiBody, loBody, ...(hiGlow ? [hiGlow] : []));
      this.oreGroups.push({ ore: ore as OreId, tiles, mats, centres, hiBody, hiGlow, loBody });
    }
    this.oreRevision=-1;

    // ---------- 3) build grid overlay (lat/lon lines), hidden unless placing a building ----------
    // Pixel-width grid on the spherical surface, antialiased at each zoom level.
    const gg=new THREE.SphereGeometry(R+0.36,192,128);
    const spacing=Array.from({length:MAP_H},(_,i)=>pitch(i,map.rings));
    const gm=new THREE.ShaderMaterial({
      uniforms:{spacing:{value:spacing},detail:{value:0}},
      transparent:true,depthWrite:false,
      vertexShader:`varying vec3 v;
        void main(){v=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec3 v;
        uniform float detail;
        uniform float spacing[${MAP_H}];
        float stripe(float x,float pixel,float gap,float width) {
          float d=abs(fract(x/gap+.5)-.5)*gap;
          return (1.-smoothstep(width-.46,width+.46,d/pixel))*(1.-smoothstep(.24,.62,pixel/gap));
        }
        float grid(float x,float pixel,float cells) {
          float result=stripe(x,pixel,1.,.45)*.34;
          if(detail>0.)result=max(result,stripe(x,pixel,detail,.43)*.22);
          if(cells>=10.) result=max(result,stripe(x,pixel,5.,.72)*.56);
          if(cells>=20.) result=max(result,stripe(x,pixel,10.,1.08)*.75);
          return result;
        }
        void main(){
          vec3 n=normalize(v);
          float y=atan(length(n.xz),n.y)*${MAP_H}.0/3.14159265-.5;
          float x=mod(-atan(n.z,n.x)*${MAP_W}.0/6.2831853-.5,${MAP_W}.0);
          float row=clamp(y<${MAP_H/2-.5}?floor(y):ceil(y),0.,${MAP_H-1}.);
          float stepX=spacing[int(row)];
          float dy=max(.00001,fwidth(y));
          float dx=max(.00001,min(fwidth(x),fwidth(mod(x+${MAP_W/2}.,${MAP_W}.))));
          float radial=grid(x/stepX,dx/stepX,${MAP_W}./stepX);
          float ring=grid(y,dy,${MAP_H}.);
          float edge=min(y,${MAP_H-1}.-y);
          radial*=smoothstep(-.01,.01,edge);
          float nearest=clamp(floor(y+.5),0.,${MAP_H-1}.);
          float boundary=abs(spacing[int(max(0.,nearest-1.))]-spacing[int(min(${MAP_H-1}.,nearest+1.))]);
          float major=boundary>0.?stripe(y,dy,1.,.76):0.;
          float cap=1.-smoothstep(.0,.8,edge);
          float alpha=max(radial,max(ring,max(major,cap*stripe(y,dy,1.,.94)*.85)));
          gl_FragColor=vec4(mix(vec3(.55,.83,.94),vec3(.83,1.,.94),alpha),alpha);
        }`
    });
    this.gridOverlay = new THREE.Mesh(gg, gm); this.gridOverlay.visible = false; this.gridOverlay.renderOrder = 2;
    this.scene.add(this.gridOverlay);
  }

  setGridVisible(v:boolean,detail=false) {
    if(!this.gridOverlay)return;
    this.gridOverlay.visible=v;
    (this.gridOverlay.material as THREE.ShaderMaterial).uniforms.detail.value=detail?UNIT:0;
  }

  /** Split visible ore into detailed and distant batches when the view or deposits change. */
  private updateOreLod() {
    if (!this.oreGroups.length || this.oreRevision===this.view.revision) return;
    this.oreRevision=this.view.revision;
    const bp = this.surfacePoint(this.botFx, this.botFy);
    const nearDist = this.quality === 'high' ? 210 : 135;
    const near2 = nearDist * nearDist;
    for (const grp of this.oreGroups) {
      let hi = 0, lo = 0;
      for (let i = 0; i < grp.tiles.length; i++) {
        const cell = grp.tiles[i];
        if(!this.view.sees(grp.centres[i],10)) continue;
        if (this.deposits?.amounts?.[cell.y*MAP_W+cell.x]===0 || this.covered.has(cell.x + ',' + cell.y)) continue;
        const d2 = grp.centres[i].distanceToSquared(bp);
        if (d2 <= near2) {
          grp.hiBody.setMatrixAt(hi, grp.mats[i]); if (grp.hiGlow) grp.hiGlow.setMatrixAt(hi, grp.mats[i]); hi++;
        } else {
          grp.loBody.setMatrixAt(lo, grp.mats[i]); lo++;
        }
      }
      grp.hiBody.count = hi; if (grp.hiGlow) grp.hiGlow.count = hi; grp.loBody.count = lo;
      upload(grp.hiBody.instanceMatrix,hi);
      upload(grp.loBody.instanceMatrix,lo);
      if(grp.hiGlow) upload(grp.hiGlow.instanceMatrix,hi);
    }
  }

  // ===================================================================== factory meshes
  sync(state: any) {
    const sig = state.stats.placed + ':' + state.stats.removed + ':' + state.done.length;
    const rebuild=sig!==this.signature||this.factoryTiles!==state.tiles;
    if(rebuild||this.depleted!==state._map?.depleted) {
      this.depleted=state._map?.depleted;
      this.oreRevision=-1;
      this.markers.rebuild(state);
    }
    if(rebuild||this.treeRevision!==(state._treeRevision??0)){
      this.treeRevision=state._treeRevision??0;
      if(rebuild){
        this.cleared=new Set();
        for(const t of Object.values(state.tiles) as Tile[])footprint(t,(x,y)=>this.cleared.add(x+','+y));
      }
      this.biome?.clearSites(this.cleared,state.felled);
    }
    if(!rebuild) return;
    this.factoryTiles=state.tiles;
    this.displayGrid=undefined;
    this.signature = sig;
    this.batches=[];
    this.cameraRevision=-1;
    this.windWindow=this.portWindow=this.beltWindow=undefined;
    this.liveArms.clear();
    this.sorterMarks.clear();
    this.powerLights.reset();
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
    if(!this.arms.parent) this.scene.add(this.fields.group,this.portHints.group,this.arms,this.preview.group,this.editing.group,this.removal.group,this.markers);
    this.cargo.sync(Object.values(state.tiles));
    this.ports = [];
    this.defaultEntry.clear();
    if (this.beltMesh) { this.scene.remove(this.beltMesh); this.beltMesh.geometry.dispose(); this.beltMesh = null; }
    this.windBodyMesh=null; // already disposed with buildingMeshes
    if (this.windBladeMesh) { this.scene.remove(this.windBladeMesh); this.windBladeMesh.dispose(); this.windBladeMesh = null; }
    this.windTiles = [];
    const groups: Record<string, { x: number; y: number; alt?:number; storey?:number }[]> = {};
    this.covered = new Set(Object.keys(state.tiles));
    const belts: BeltTile[] = [];
    this.lanes = belts;
    for (const k in state.tiles) {
      const t = state.tiles[k];
      if (t.type === 'belt') { belts.push(t); if (t.bridge) belts.push(t.bridge); if(t.decks) belts.push(...t.decks); }
      else if (t.type === 'wind') this.windTiles.push({ x: t.x, y: t.y });
      else if(stackable(t)) {
        for(let i=0;i<=topFloor(t);i++) (groups[t.type]??=[]).push({x:t.x,y:t.y,alt:floorAltitude(t,i),storey:i});
      }
      else (groups[t.type] = groups[t.type] || []).push({ x: t.x, y: t.y });
    }
    const dummy = new THREE.Object3D();
    const BSCALE = 1.18;
    const addInstanced = (geo: THREE.BufferGeometry, tiles: { x: number; y: number;alt?:number;storey?:number }[], mat: THREE.Material, scale = BSCALE) => {
      const mesh = new THREE.InstancedMesh(geo, mat, tiles.length);
      mesh.userData.locations=tiles;
      mesh.frustumCulled = false;
      tiles.forEach((t, i) => {
        const p = tilePoint(t.x, t.y, TILE_ALT+(t.alt??0));
        dummy.position.set(p[0], p[1], p[2]);
        const qq = beltQuat(t.x, t.y, state.tiles[t.x+','+t.y].facing ?? 1);
        dummy.quaternion.set(qq[0], qq[1], qq[2], qq[3]);
        const machine=state.tiles[t.x+','+t.y];
        dummy.scale.set(...cellScale(t.y,machine.pitch??1,machine.facing??1,machine.type)).multiplyScalar(scale);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      this.scene.add(mesh); this.buildingMeshes.push(mesh);
      return mesh;
    };
    const bodies=new Map<string,InstanceWindow>();
    for (const type in groups) {
      const body = this.kit.bodies[type]; if (!body) continue;
      const lab=type==='lab';
      const material=lab?this.powerLights.casing:type==='storage'||type==='assembler'?this.alloy:this.matBody;
      const housing=addInstanced(body,groups[type],material,machineScale(type));
      if(lab)this.powerLights.bind(housing,groups[type],state);
      const batch=new InstanceWindow(housing,8);
      bodies.set(type,batch);
      this.batches.push(batch);
      if(type==='smelter'||type==='assembler')for(const grade of [2,3]){
        const matches=groups[type].filter(p=>{const t=state.tiles[p.x+','+p.y];return 'tier' in t&&t.tier===grade;});
        if(matches.length)this.batches.push(new InstanceWindow(addInstanced(this.kit.bodies[type+'_'+grade],matches,this.alloy,machineScale(type)),8));
      }
      const glow = this.kit.lights[type];
      if (glow) {
        const mesh=addInstanced(glow,groups[type],lab?this.powerLights.core:this.powerLights.material,machineScale(type));
        if(lab){
          const aura=addInstanced(this.powerLights.field,groups[type],this.powerLights.aura,machineScale(type));
          aura.raycast=()=>{};
          const glass=addInstanced(this.powerLights.glazing,groups[type],this.powerLights.glass,machineScale(type));
          glass.renderOrder=1;
          this.powerLights.bind(glass,groups[type],state);
          this.powerLights.bind(aura,groups[type],state);
          this.batches.push(new InstanceWindow(aura,2),new InstanceWindow(glass,2));
        }
        this.powerLights.bind(mesh,groups[type],state);
        this.batches.push(new InstanceWindow(mesh,2));
      }
    }
    // animated moving parts for every machine type (animKit): gears, fans, orbit rings, gantry swings...
    const animKit = getAnimKit();
    for (const type of Object.keys(animKit)) {
      const tiles = groups[type]; const parts = animKit[type as keyof typeof animKit];
      if (!tiles || !tiles.length || !parts) continue;
      for (const part of parts) {
        const mesh = new THREE.InstancedMesh(part.geometry, part.glow ? this.powerLights.material : this.matBody, tiles.length);
        if (part.glow) this.powerLights.bind(mesh,tiles,state);
        mesh.frustumCulled = false; mesh.count = 0;
        this.scene.add(mesh);
        const body=bodies.get(type)!;
        mesh.userData.sources=body.indices;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.rotors.push({part,mesh,body});
      }
    }


    const sockets: { t:Tile; origin:{x:number;y:number}; toward: THREE.Vector3;storey:number }[] = [];
    for (const links of connections(state).outgoing.values()) for (const link of links) {
      const {source,target,entry,sorter}=link;
      if(sorter) {
        const {start,end}=sorterSpan(state,source,target,sorter.fromPort,sorter.toPort);
        this.carriers.set(sorter,arm(this.arms,
          floorPort(source,start,sorter.fromStorey),floorPort(target,end,sorter.toStorey),undefined,
          floorAltitude(source,sorter.fromStorey),floorAltitude(target,sorter.toStorey),sorter.tier));
      }
      const socket = (t:Tile, n:Tile, output:boolean,link:typeof links[number]) => {
        // The research casting already contains three open channels on each face.
        if (t.type === 'belt' || t.type==='lab') return;
        const storey=stackable(t)?(output?link.sourceStorey??0:link.targetStorey??0):0;
        const offset = !sorter && n.type === 'belt' ? (output ? 0.5 : -0.5) : 0;
        const choice=sorter && (output?sorter.fromPort:sorter.toPort);
        const side=sorter?(choice??resolvePort(t,n)).side:entry;
        const [dx,dy] = DIRS[sorter&&output?(side+2)%4:side];
        const origin=socketPoint(t,n,choice);
        const toward=stackable(t)
          ? V(tilePoint(origin.x+dx*(output?-1:1)*(t.pitch??1),origin.y+dy*(output?-1:1),TILE_ALT+floorAltitude(t,storey)))
          : V(tilePoint(n.x+dx*offset,n.y+dy*offset,TILE_ALT));
        sockets.push({t,origin,toward,storey});
        this.ports.push({source,target,output});
      };
      if(source.type!=='miner' && source.type!=='pump'&&source.type!=='well') socket(source,target,true,link);
      socket(target,source,false,link);
    }
    if (sockets.length) {
      const mesh = new THREE.InstancedMesh(makePortGeometry(), new THREE.MeshBasicMaterial({ toneMapped: false, vertexColors: true }), sockets.length);
      mesh.frustumCulled = false;
      sockets.forEach((p, i) => {
        const { t, toward } = p;
        dummy.position.fromArray(tilePoint(p.origin.x,p.origin.y,TILE_ALT+floorAltitude(t,p.storey)));
        dummy.up.copy(dummy.position).normalize();
        const distance = Math.min(dummy.position.distanceTo(toward)*0.89,4.65*machineScale(t.type));
        dummy.lookAt(toward);
        dummy.translateZ(t.wide?0:distance);
        dummy.scale.setScalar(t.type==='storage' ? .83 : 1);
        dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
      });
      this.scene.add(mesh); this.portMeshes.push(mesh); this.portTimer = 0;
      this.portWindow=new InstanceWindow(mesh,3);
    }
    if (belts.length || sockets.length) {
      // seamless full-tile decks with a flowing chevron texture (beltKit) — no gaps between neighbouring tiles
      if (!this.beltDeckMat) {
        this.beltDeckTex = makeBeltTexture();
        this.beltDeckMat = new THREE.MeshStandardMaterial({ vertexColors:true, map: this.beltDeckTex, emissiveMap: this.beltDeckTex, emissive: new THREE.Color(0x3f7f9e), emissiveIntensity: 0.32, roughness: 0.62, metalness: 0.25, envMapIntensity: 0.4, side: THREE.DoubleSide });
      }
      for (const b of belts) {
        const from=entries(state,b);
        const stop=endsAtMachine(state,b,b.dir),start=endsAtMachine(state,b,from[0]);
        const junction=start||stop||from.length>1;
        if(junction)this.merges.add(b);
        const inset=endInset(b,!junction&&(from[0]+2)%4!==b.dir);
        if(stop)this.stops.set(b,.5);
        else if(!beltMouth(state,b,b.dir))this.stops.set(b,from.length>1?1:1-inset);
        if(start)this.starts.set(b,.5);
        else if(!beltMouth(state,b,from[0]))this.starts.set(b,inset);
        this.defaultEntry.set(b,from[0]);
      }
      this.beltFaces=[];
      this.beltMesh = new THREE.Mesh(buildDeck(state, belts,true,this.beltFaces), this.beltDeckMat);
      this.beltWindow=new VisibleRanges(this.beltMesh.geometry,this.beltFaces,4);
      this.beltFaces=this.beltWindow.faces;
      this.scene.add(this.beltMesh);
    }
    if (this.windTiles.length) {
      this.windBodyMesh = addInstanced(this.kit.bodies['wind'], this.windTiles, this.matBody);
      this.windWindow=new InstanceWindow(this.windBodyMesh,15);
      const lights=addInstanced(this.kit.lights['wind'],this.windTiles,this.powerLights.material);
      this.powerLights.bind(lights,this.windTiles,state);
      this.batches.push(this.windWindow,new InstanceWindow(lights,2));
      const bm = new THREE.InstancedMesh(this.kit.blades, this.matBody, this.windTiles.length);
      bm.frustumCulled = false; bm.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.windBladeMesh = bm; this.scene.add(bm);
    }
    const halos=this.powerLights.mountHalos(this.scene);
    if(halos) this.batches.push(new InstanceWindow(halos,7));
  }

  private updateVisibleFactory() {
    const view=this.view;
    if(view.revision===this.cameraRevision) return false;
    this.cameraRevision=view.revision;
    let changed=false;
    for(const batch of this.batches) if(batch.update(view)) changed=true;
    for(const {mesh,body} of this.rotors) mesh.count=body.indices.length;
    if(this.portWindow?.update(view)) this.portTimer=0;
    if(this.beltWindow?.update(view)) {
      this.lanes=[...new Set(this.beltFaces.map(f=>f.lane))];
      this.beltMesh!.visible=!!this.lanes.length;
    }
    for(const [sorter,carrier] of this.carriers) {
      const {pivot,length}=carrier;
      if(view.sees(pivot.position,length*.5+22)) {
        if(!pivot.parent) this.arms.add(pivot);
        if(!this.liveArms.has(sorter)) {
          this.liveArms.set(sorter,carrier);
          changed=true;
        }
      } else {
        pivot.removeFromParent();
        this.liveArms.delete(sorter);
      }
    }
    return changed;
  }

  private rotation=new THREE.Matrix4();
  private pivot=new THREE.Matrix4();
  private pose=new THREE.Matrix4();
  private animateMachines() {
    const {rotation,pivot,pose,windBladeMesh,windWindow}=this;
    if(windBladeMesh && windWindow) {
      pivot.makeTranslation(this.kit.bladeHub);
      let n=0;
      for(const i of windWindow.indices) {
        rotation.makeRotationZ(this.clock*2.6+i*.7);
        pose.multiplyMatrices(windWindow.poses[i],pivot).multiply(rotation);
        windBladeMesh.setMatrixAt(n++,pose);
      }
      windBladeMesh.count=n;
      upload(windBladeMesh.instanceMatrix,n);
    }
    for(const {mesh,part,body} of this.rotors) {
      pivot.makeTranslation(part.pivot);
      let n=0;
      for(const i of body.indices) {
        const phase=this.clock*part.speed+(part.phase??0)+i*1.7;
        const angle=part.pendulum===undefined?phase:Math.sin(phase)*part.pendulum;
        if(part.axis==='x') rotation.makeRotationX(angle);
        else if(part.axis==='y') rotation.makeRotationY(angle);
        else rotation.makeRotationZ(angle);
        pose.multiplyMatrices(body.poses[i],pivot).multiply(rotation);
        mesh.setMatrixAt(n++,pose);
      }
      upload(mesh.instanceMatrix,n);
    }
  }

  private fleet?:FleetView;
  private updateWeather(state: any, dt: number, grid: GridReport) {
    if(this.fleet||state.freight?.length||state.deploying||state.scouting)
      (this.fleet??=new FleetView(this.scene,tileDir)).update(state,this.view);
    this.clock += dt;
    this.markers.animate(state.time,this.view);
    if (this.beltDeckTex) this.beltDeckTex.offset.y = -(state.time * BELT_SPEED % 1);
    this.portTimer -= dt;
    const ports = this.portMeshes[0];
    if (ports && this.portTimer <= 0) {
      this.portTimer = 0.2;
      for(let i=0;i<ports.count;i++) {
        const {source,target,output}=this.ports[this.portWindow!.indices[i]];
        const ok = target.type === 'belt' || (source.type === 'belt'
          ? accepts(target, source.items[0]?.id)
          : outputs(state, source).some(id => accepts(target, id)));
        const machine=output ? source : target;
        const dark = unpowered(grid.byTile.get(machine)) || inactiveProducer(machine);
        ports.setColorAt(i, this.itemColor.setHex(dark ? 0xff2118 : !ok ? 0xff475b : output ? 0xffb347 : 0x4fe4ff));
      }
      if (ports.instanceColor) upload(ports.instanceColor,ports.count);
    }
    if (this.clouds) this.clouds.rotation.y += dt * 0.004;
    // Visible rotors share the precomputed base transforms and retain a
    // stable phase when their draw slots change while the camera pans.
    this.animateMachines();
    {
      this.cargo.clear();
      const profile = orbitalProfile(state);
      for (const parcel of (state as WalkMap).parcels ?? []) {
        const box = this.itemDummy;
        box.position.set(...orbitPoint(parcel,state.time,profile));
        if(!this.view.sees(box.position,6)) continue;
        box.rotation.set(this.time*.2,this.time*.35,0);
        box.scale.setScalar(2.4);
        box.updateMatrix();
        this.cargo.put(parcel.id,box.matrix);
      }
      for(const d of (state as WalkMap).drops??[]){
        const box=this.itemDummy;
        box.position.set(...tilePoint(d.x,d.y,d.alt+1.65));
        if(!this.view.sees(box.position,6))continue;
        box.quaternion.set(...tileQuat(d.x,d.y));
        if(d.alt){
          box.rotateY(this.time*1.9);
        }else{
          // Keep the phase stable while the pile slides or changes draw slots.
          let phase=this.dropPhases.get(d);
          if(phase===undefined){
            phase=(Math.imul(Math.round(d.x*16),73856093)^Math.imul(Math.round(d.y*16),19349663)^d.id.charCodeAt(0))>>>0;
            phase=phase/0xffffffff*Math.PI*2;
            this.dropPhases.set(d,phase);
          }
          box.rotateY(this.time*.52+phase);
          box.position.setLength(SPHERE_RADIUS+1.9+.39*Math.sin(this.time*1.62+phase));
        }
        box.scale.setScalar(1.32);
        box.updateMatrix();
        this.cargo.put(d.id,box.matrix,true);
      }
      const pointOnBelt=(t:BeltTile,run:ReturnType<typeof beltRun>,distance:number,entry?:Direction)=>{
        const p=Math.max(this.starts.get(t)??-Infinity,Math.min(this.stops.get(t)??Infinity,distance));
        const from=!t.elevated && !t.bridge && entry!==undefined && entry!==t.dir ? entry : this.defaultEntry.get(t)!;
        return {path:lanePoint(t,from,p,run,this.merges.has(t)),from,p};
      };
      const smooth=(p:number)=>p<=0?0:p>=1?1:p*p*(3-2*p);
      for(const [sorter,{pivot,length,baseHeight,startHeight,endHeight}] of this.liveArms) {
        if(!sorter.cargo) continue;
        const {progress:p,id}=sorter.cargo;
        const lift=smooth(p/.23)-smooth((p-.77)/.23);
        const along=smooth((p-.23)/.54);
        const box=this.itemDummy;
        const dockHeight=lerp(startHeight,endHeight,along);
        const restingHeight=ITEM_ALT-beamHeight+dockHeight-baseHeight;
        box.position.set(0,lerp(restingHeight,suspendedY,lift),length*(along-.5));
        box.position.applyQuaternion(pivot.quaternion).add(pivot.position);
        // A short arm can overhang its belt. Lift from the actual waiting
        // parcel and lower to the receiving lane, even on a curved tile.
        if(lift<1) {
          const pickup=p<.5;
          const belt=sorterTile(state,pickup?sorter.from:sorter.to,pickup?sorter.fromStorey:sorter.toStorey);
          if(belt?.type==='belt') {
            const run=beltRun(state,belt);
            const distance=pickup && sorter.cargo.pickup!==undefined ? run.start+sorter.cargo.pickup*run.length : connections(state).landings.get(sorter)??.5;
            const {path,p:routeP}=pointOnBelt(belt,run,distance,pickup?sorter.cargo.from:undefined);
            box.position.lerp(V(tilePoint(path.x,path.y,ITEM_ALT+elevation(belt,routeP,run))),1-lift);
          }
        }
        box.quaternion.copy(pivot.quaternion);
        box.scale.setScalar(1);
        box.updateMatrix();
        this.cargo.put(id,box.matrix);
      }
      for (const t of this.lanes) {
        if(!t.items.length) continue;
        const run=beltRun(state,t);
        for (const it of t.items) {
          const distance=run.start+it.p*run.length;
          const {p,from,path}=pointOnBelt(t,run,distance,it.from);
          const pos = tilePoint(path.x, path.y, ITEM_ALT + elevation(t,p,run));
          this.itemDummy.position.set(pos[0], pos[1], pos[2]);
          const next = lanePoint(t,from,p + 0.001,run,this.merges.has(t));
          this.itemDummy.up.copy(this.itemDummy.position).normalize();
          this.itemDummy.lookAt(...tilePoint(next.x,next.y,ITEM_ALT + elevation(t,p + 0.001,run)));
          this.itemDummy.scale.setScalar(t.fine?.88:1); this.itemDummy.updateMatrix();
          this.cargo.put(it.id,this.itemDummy.matrix);
        }
      }
      this.cargo.flush();
    }
    let pn = 0;
    for (let i = this.particleData.length - 1; i >= 0; i--) {
      const p = this.particleData[i]; p.age += dt;
      if (p.age > p.life) { this.particleData.splice(i, 1); continue; }
      p.pos.addScaledVector(p.vel, dt); p.vel.multiplyScalar(1 - 0.9 * dt); p.vel.addScaledVector(p.normal, 12 * dt);
    }
    for (const p of this.particleData) {
      if (pn >= 24) break;
      if(!this.view.sees(p.pos,3)) continue;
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
  setSelected(tile: Tile | null,storey=0) {
    if (!tile) { this.selectRing.visible = false; return; }
    const p = tilePoint(tile.x, tile.y, tile.type==='belt'?1.4+elevation(tile,.5):2.9+(stackable(tile)?floorAltitude(tile,storey):0)); const q = tileQuat(tile.x, tile.y);
    this.selectRing.position.set(p[0], p[1], p[2]); this.selectRing.quaternion.set(q[0], q[1], q[2], q[3]); this.selectRing.visible = true;
  }
  // ===================================================================== bot + camera
  botFx = START_X + 0.5; botFy = START_Y + 2.7;
  botMoving = false;
  botWalkPhase = 0;
  botWalkRate = 0;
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
  /** Unlocked flight tier 0..3 (0 = base cruise). */
  flightTier = 0;
  /** Total flight speed currently built up (world units/s). */
  flightSpeed = 0;
  boosting = false;
  private walkCur = 0;
  private velocity = stopped();
  private lifting = false;
  private skimming = false;
  private beachLanding = false;
  private hasDriveEnergy() {
    const s=this.ground;
    return (s?.charge??60)>.5 || !!s?.core?.mj || !!s?.chambers?.some(c=>c?.count);
  }
  private engageSkim() {
    this.setFlying(true);
    this.skimming=true;
    this.lifting=false;
    this.velocity.up=Math.max(-10,this.velocity.up);
  }
  flightPower = 0;
  bursting = false;
  escaped = false;
  get drift() { return this.escaped ? {...this.velocity} : undefined; }
  orbit?: Orbit;

  toggleBurst(available:boolean) {
    if (this.bursting) this.bursting = false;
    else if (this.botFlying && this.escaped && available && !this.orbit) this.bursting = true;
    return this.bursting;
  }

  get verticalSpeed() { return this.velocity.up; }
  restoreFlight(alt = 0, flying = false, orbit?:Orbit, drift?:ReturnType<typeof stopped>) {
    this.botAlt = alt;
    this.botFlying = flying && alt > 0;
    this.escaped = !!drift && this.botFlying && !orbit && alt>=ATMOSPHERE_HEIGHT;
    this.velocity = this.escaped ? {...drift!} : stopped();
    this.flightSpeed = Math.hypot(this.velocity.east,this.velocity.north,this.velocity.up);
    this.flightPower = 0;
    this.orbit = orbit;
    if (orbit) {
      const profile=orbitalProfile(this.ground);
      this.botAlt=profile.altitude;
      this.flightSpeed=profile.speed;
    }
    this.beachLanding = this.skimming = this.boosting = this.bursting = this.lifting = this.landDenied = false;
    this.gait=new Gait();
    this.botWalkPhase=this.botWalkRate=this.walkCur=0;
    this.flightPose=this.isAirborne()?1:0;
    this.flightTilt=this.flightBank=this.flightClimb=this.jetIntensity=0;
    this.botSmooth.set(0, 0, 0);
    this.camReady = false;
  }
  walkSpeed = WALK_SPEED;
  flightCap(): number { return FLIGHT_TIERS[this.flightTier].speed * (this.bursting ? BURST_FACTOR : 1); }
  setFlightTier(tier: number): void {
    this.flightTier = Math.max(0, Math.min(FLIGHT_TIERS.length - 1, tier | 0));
    if (this.flightCap() <= 0) { this.botFlying = false; this.flightSpeed = 0; }
  }
  /** Engage / disengage the jetpack. Returns false if flight is not unlocked yet. */
  setFlying(on: boolean): boolean {
    if (on && this.flightCap() <= 0) return false;
    if (on === this.botFlying) return true;
    this.botFlying = on; this.landDenied = false;
    this.beachLanding=this.skimming=false;
    this.lifting = on && this.botAlt === 0;
    if (!on) {
      this.orbit = undefined;
      this.escaped = this.bursting = this.boosting = false;
    }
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
  moveBot(dirWorld: THREE.Vector3, dt: number, speed = this.walkSpeed, airborne = false): boolean {
    const p = this.surfacePoint(this.botFx, this.botFy); const up = p.clone().normalize();
    const tang = dirWorld.clone().addScaledVector(up, -dirWorld.dot(up));
    if (tang.lengthSq() < 1e-8) return false;
    tang.normalize();
    const fr = this.frameAt(p);
    this.botHeadingTarget = Math.atan2(tang.dot(fr.east), tang.dot(fr.north));
    const ang = (speed * dt) / (SPHERE_RADIUS + this.botAlt);
    const nd = up.clone().multiplyScalar(Math.cos(ang)).addScaledVector(tang, Math.sin(ang)).normalize();
    const f = this.fracFromDir(nd);
    if (!airborne && (f.y < 0.5 || f.y > MAP_H - 1.5)) return false;
    const from={x:this.botFx,y:this.botFy};
    const dest=airborne||!this.ground?f:slide(this.ground,from,f);
    if(Math.abs(dest.x-from.x)+Math.abs(dest.y-from.y)<1e-7) return false;
    this.botFx=dest.x; this.botFy=dest.y;
    return true;
  }
  /** main calls this every frame with screen-space input: mx right+, my forward+; boost = accelerate button / Shift. */
  updateBot(dt: number, mx: number, my: number, boost = false, lift = 0, cell = false): void {
    if(this.checkFooting && this.ground && !this.botFlying && this.botAlt===0) {
      const free=escapeBase(this.ground,{x:this.botFx,y:this.botFy});
      this.botFx=free.x;
      this.botFy=free.y;
      this.checkFooting=false;
    }
    const mag = Math.hypot(mx, my);
    const map=this.ground?._map;
    const coast=map && this.botAlt<SKIM_HEIGHT+8 ? terrain(map) : undefined;
    if (lift>0 || boost) this.skimming=false;
    else if(coast && this.isAirborne() && !this.lifting) {
      const h=coast(this.botFx,this.botFy);
      if(this.skimming && h>.006) {
        this.setFlying(false);
        this.beachLanding=true;
      }
      else if(!this.skimming && h<0 && this.botAlt<=SKIM_HEIGHT+2 && this.velocity.up<=0 && this.hasDriveEnergy()) this.engageSkim();
    }
    const airborne = this.isAirborne();
    this.botWalkRate = 0;
    const sb = this.screenBasis();
    const oldAlt = this.botAlt;
    const wasEscaped=this.escaped;
    let moved = false;
    this.boosting = boost && this.botFlying;
    if (lift < 0) this.escaped = false;
    if (this.bursting && (!cell || !this.escaped)) this.bursting = false;
    const profile = orbitalProfile(this.ground);
    // Circularize automatically when powered ascent reaches the synchronous
    // band. The orbit then persists without holding acceleration.
    if (this.orbit && lift < 0) this.orbit = undefined;
    if (this.orbit) {
      const pos = new THREE.Vector3(...orbitPoint(this.orbit,this.ground?.time??0,profile));
      const f = this.fracFromDir(pos);
      this.botFx = f.x;
      this.botFy = f.y;
      this.botAlt = profile.altitude;
      const tier = FLIGHT_TIERS[this.flightTier];
      const previousSpeed=this.flightSpeed;
      const impulse=tier.speed*.56*dt;
      this.flightSpeed=boost ? Math.min(tier.speed,previousSpeed+impulse) : profile.speed;
      this.flightPower=orbitalFlightPower(boost,previousSpeed,this.flightSpeed,dt,this.flightTier);
      this.botMoving = false;
      const phase = ((this.ground?.time??0) - this.orbit.epoch) * profile.omega;
      const north = -Math.sin(this.orbit.lat)*Math.sin(phase);
      const east = Math.cos(this.orbit.lat);
      const heading = Math.atan2(east,north);
      this.velocity = { east:this.flightSpeed*Math.sin(heading), north:this.flightSpeed*Math.cos(heading), up:0 };
      this.botHeadingTarget=heading;
      this.botHeading+=angleDiff(heading,this.botHeading)*(1-Math.exp(-5*dt));
      if (!boost || this.flightSpeed < escapeSpeed(this.botAlt)) return;
      this.orbit = undefined;
      this.escaped = true;
      return;
    }
    this.flightPower = 0;
    if (airborne) {
      const fr = this.frameAt(this.surfacePoint(this.botFx, this.botFy));
      if (this.botFlying) {
        if (lift || this.botAlt >= TAKEOFF_HEIGHT - .1) this.lifting = false;
        const up = this.lifting ? Math.min(1, (TAKEOFF_HEIGHT - this.botAlt) / 6) : this.skimming ? 0 : lift;
        const dir = mag < .08 ? new THREE.Vector3() : sb.right.multiplyScalar(mx).addScaledVector(sb.up, my);
        // One-thumb surge follows the current heading. Vertical commands take priority.
        if (boost && !up && mag < .08 && !this.escaped) {
          dir.addScaledVector(fr.east, Math.sin(this.botHeading)).addScaledVector(fr.north, Math.cos(this.botHeading));
        }
        const input = this.escaped && mag < .08 && !up
          ? coastDirection(this.velocity,this.botAlt,dt)
          : { east: dir.dot(fr.east), north: dir.dot(fr.north), up };
        const step = flightStep(this.velocity, input, this.flightTier, dt, boost, this.bursting, this.botAlt, this.escaped);
        if(this.skimming) {
          step.velocity.up=skimVelocity(this.botAlt,this.velocity.up,dt);
          const speed=Math.hypot(step.velocity.east,step.velocity.north,step.velocity.up);
          step.power=flightPower(this.flightSpeed,speed,dt,this.flightTier,true);
        }
        this.velocity = step.velocity;
        this.flightPower = step.power;
        if (this.lifting && dt>0 && this.velocity.up*dt>TAKEOFF_HEIGHT-this.botAlt) {
          this.velocity.up=(TAKEOFF_HEIGHT-this.botAlt)/dt;
          const actual=Math.hypot(this.velocity.east,this.velocity.north,this.velocity.up);
          this.flightPower=flightPower(this.flightSpeed,actual,dt,this.flightTier,true);
        }
      } else {
        // Assisted return uses the emergency landing thrusters.
        const up = descentSpeed(this.botAlt, this.velocity.up, this.flightCap(), dt, this.ground?.charge === 0);
        // Continue walking into the landing instead of stalling at the beach.
        if(this.beachLanding) {
          this.walkCur = this.walkSpeed * Math.min(1,mag);
          const dir=sb.right.multiplyScalar(mx).addScaledVector(sb.up,my);
          this.velocity={east:dir.dot(fr.east)*this.walkSpeed,north:dir.dot(fr.north)*this.walkSpeed,up};
        } else this.velocity = { east: 0, north: 0, up };
        this.flightPower=baseFlightPower(Math.hypot(this.velocity.east,this.velocity.north,up),this.flightTier,true);
      }
      const {east, north, up} = this.velocity;
      this.botAlt = Math.max(0, this.botAlt + up * dt);
      this.flightSpeed = Math.hypot(east, north, up);
      if (this.botFlying && clearsGravity(this.botAlt,this.flightSpeed,up,boost)) {
        this.escaped = true;
      }
      const crossing = up>0 && oldAlt<profile.altitude && this.botAlt>=profile.altitude;
      const atSync = oldAlt===profile.altitude && lift>=0;
      if (this.botFlying && !this.escaped && !wasEscaped && (crossing || atSync)) {
        this.botAlt = profile.altitude;
        const p=this.surfacePoint(this.botFx,this.botFy).normalize();
        this.orbit={epoch:this.ground?.time??0,lon:Math.atan2(p.z,p.x),lat:Math.asin(clamp(p.y,-1,1)),offset:0};
        this.flightPower=flightPower(this.flightSpeed,profile.speed,dt,this.flightTier,true);
        this.flightSpeed=profile.speed;
        this.velocity={east:profile.speed,north:0,up:0};
        this.botMoving=false;
        return;
      }
      const horizontal = Math.hypot(east, north);
      if (horizontal > .001) {
        const dir = fr.east.multiplyScalar(east).addScaledVector(fr.north, north);
        moved = this.moveBot(dir, dt, horizontal, this.botAlt > 4.5);
      }
      if (this.botAlt <= .1 && up < 0) this.setFlying(false);
    } else {
      this.flightSpeed = 0;
      if (mag <= 0.08) this.walkCur = 0;
      if (mag > 0.08) {
        const dir = sb.right.clone().multiplyScalar(mx).addScaledVector(sb.up, my);
        const targetSpd = this.walkSpeed * Math.min(1, mag);
        this.walkCur += (targetSpd - this.walkCur) * Math.min(1, dt * 10);
        const spd = Math.max(0.01, this.walkCur);
        const x=this.botFx,y=this.botFy;
        moved = this.moveBot(dir, dt, spd, false);
        if(moved && coast && coast(this.botFx,this.botFy)<0) {
          if(this.hasDriveEnergy()) {
            this.engageSkim();
            const fr=this.frameAt(this.surfacePoint(this.botFx,this.botFy));
            this.velocity={east:spd*dir.dot(fr.east),north:spd*dir.dot(fr.north),up:0};
          } else if(coast(x,y)>=0) {
            this.botFx=x; this.botFy=y; moved=false;
          }
        }
      }
    }
    // ---------- landing check: can't touch down on a building tile ----------
    if (airborne && !this.botFlying && this.botAlt <= 0.8) {
      this.beachLanding=false;
      this.velocity = stopped();
      if (this.ground && obstructed(this.ground,{x:this.botFx,y:this.botFy})) {
        if(this.ground.charge===0) {
          const p=escapeBase(this.ground,{x:this.botFx,y:this.botFy});
          this.setBot(p.x,p.y);this.botAlt=this.flightSpeed=0;
        } else {this.botAlt = Math.max(this.botAlt, 3.5); this.botFlying = true; this.landDenied = true; this.flightSpeed = 0;}
      } else { this.botAlt = 0; this.flightSpeed = Math.min(this.flightSpeed, 0); }
    }
    if (!this.botFlying && this.botAlt <= 0.05) { this.botAlt = 0; this.flightSpeed = 0; }
    this.botMoving = moved || (!airborne && mag>.08);
    if (!airborne && this.botMoving) {
      this.botWalkRate = moved ? 5 + 4.5 * Math.min(1, this.walkCur / this.walkSpeed) : 5;
      this.botWalkPhase += dt * this.botWalkRate;
    } else this.botWalkPhase = 0;
    if (this.botMoving) {
      const d = angleDiff(this.botHeadingTarget, this.botHeading);
      this.botHeading += d * Math.min(1, dt * (airborne ? 6 : 12));
    }
  }
  /** true when the engineer is off the ground (jetpack active or still descending). */
  isAirborne(): boolean { return this.botFlying || this.botAlt > 0; }
  get thrust() {
    const load=this.flightPower/FLIGHT_TIERS[this.flightTier].peak;
    return this.isAirborne() && load>0 && (!this.orbit || this.boosting)
      ? Math.min(1,.25+.87*Math.sqrt(load)+(this.boosting || this.bursting ? .18 : 0)) : 0;
  }

  private updateCamera(dt: number) {
    // Follow the displayed chassis. Smoothing two world positions independently
    // can push it out of frame during a rapid climb or an orbital insertion.
    const p = this.botGroup.position;
    const fr = this.frameAt(p);
    const space = THREE.MathUtils.smoothstep(this.botAlt, TAKEOFF_HEIGHT, SPHERE_RADIUS * 1.5);
    const far = 6000 * Math.ceil(1 + this.botAlt / 850);
    if (far !== this.camera.far) {
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
    const k = this.camReady ? 1 - Math.exp(-10 * dt) : 1;
    this.camYawSmooth += angleDiff(this.cam.yaw, this.camYawSmooth) * k;
    this.camPitchSmooth += (this.cam.pitch - this.camPitchSmooth) * k;
    this.camDistSmooth += (this.cam.dist - this.camDistSmooth) * k;
    // Bias the default orbit toward the receding horizon, preserving manual pitch.
    const pitch = this.camPitchSmooth + space * .83 * Math.min(1, (this.camPitchSmooth - this.cam.minPitch) / .38, (this.cam.maxPitch - this.camPitchSmooth) / .89);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const south = fr.north.clone().multiplyScalar(-1);
    // yaw increases → camera orbits to the robot's left-behind side (west when facing north) → view pans RIGHT (third-person swipe-right = look right)
    const back = south.multiplyScalar(Math.cos(this.camYawSmooth)).addScaledVector(fr.east, -Math.sin(this.camYawSmooth));
    // Ease into a closer chase view without changing the user's zoom setting.
    const camDist = this.camDistSmooth * (1 - .2 * this.flightPose);
    const desired = p.clone().addScaledVector(fr.up, sp * camDist).addScaledVector(back, cp * camDist);
    const look = p.clone().addScaledVector(fr.up, 7.0);
    this.camReady = true;
    this.camera.position.copy(desired);
    this.camera.up.copy(fr.up);
    this.camera.lookAt(look);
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
    const t=this.harvesting,end=t?V(tilePoint(t.x,t.y,t.height)):undefined;
    if(end){
      this.botHeadingTarget=Math.atan2(end.dot(fr.east),end.dot(fr.north));
      this.botHeading+=angleDiff(this.botHeadingTarget,this.botHeading)*(1-Math.exp(-15*dt));
    }
    const m = new THREE.Matrix4().makeBasis(fr.east, fr.up, fr.north);
    const q = new THREE.Quaternion().setFromRotationMatrix(m);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.botHeading));
    this.botGroup.quaternion.copy(q);
    const air=this.isAirborne();
    const forward=Math.min(1,Math.hypot(this.velocity.east,this.velocity.north)/this.flightCap());
    const response=1-Math.exp(-6*dt);
    const turn=angleDiff(this.botHeadingTarget,this.botHeading);
    this.gait.update(dt,this.botWalkPhase,this.botWalkRate,turn,air);
    const descending=this.velocity.up<0||!this.botFlying;
    const airbornePose=descending?THREE.MathUtils.smoothstep(this.botAlt,0,6):1;
    this.flightPose=lerp(this.flightPose,airbornePose,1-Math.exp(-(descending?15:7)*dt));
    this.flightClimb=lerp(this.flightClimb,clamp(this.velocity.up/18,-1,1),response);
    const pitch=.08+.8*forward-.12*this.flightClimb+(this.boosting?.14*forward:0);
    this.flightTilt=lerp(this.flightTilt,pitch*airbornePose,response);
    this.flightBank=lerp(this.flightBank,-clamp(turn*1.8,-.65,.65)*forward*airbornePose,response);
    this.jetIntensity=lerp(this.jetIntensity,this.thrust,1-Math.exp(-10*dt));
    model.armR.rotation.y=0;
    poseRobot(model,this.gait,this.time,
      this.flightPose,this.flightTilt,this.flightBank,this.flightClimb,this.jetIntensity);
    this.beam.update(this.scene,model,end,dt,this.time);
    // the ground ring marks the tile under the robot; it fades/shrinks as the robot climbs
    const ringMesh = this.botGroundRing;
    if (ringMesh) {
      ringMesh.visible = this.botAlt < ATMOSPHERE_HEIGHT;
      const k = 1 - Math.min(1, this.botAlt / TAKEOFF_HEIGHT) * 0.45;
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
  setQuality(q: 'low' | 'high') { this.quality = q; this.oreRevision=-1; if (q === 'high') this.setupComposer(); }
  private fpsAcc = 0; private fpsFrames = 0; private fpsChecks = 0;
  private adaptQuality(dt: number) {
    if (this.quality !== 'high') return;
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc < 3.0) return;
    const fps = this.fpsFrames / this.fpsAcc; this.fpsAcc = 0; this.fpsFrames = 0; this.fpsChecks++;
    // slow device → drop bloom + render at 1x pixel ratio; check twice so a one-off hitch does not count
    if (fps < 22 && this.fpsChecks >= 2) { this.setQuality('low'); this.renderer.setPixelRatio(1); this.resize(this.width, this.height); }
  }
  sorterCenters(){return sorterCenters(this,this.liveArms);}
  // Construction picks endpoints only. Inspection and demolition also pick
  // the installed arms, with a single depth test against the same surfaces.
  pickObjectDetail(s:WalkMap,px:number,py:number){
    const hit=this.pickSelection(s,px,py,false);
    return hit&&'tile' in hit?hit:undefined;
  }
  pickSelection(s:WalkMap,px:number,py:number,withSorters=true):{tile:Tile;storey:number}|{sorter:Sorter}|undefined {
    const ray=new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(px/this.width*2-1,1-py/this.height*2),this.camera);
    const ground=ray.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(),SPHERE_RADIUS),new THREE.Vector3());
    if(ground) ray.far=ground.distanceTo(ray.ray.origin)+.2;
    const objects=this.beltMesh?[this.beltMesh,...this.buildingMeshes]:this.buildingMeshes;
    const hits=ray.intersectObjects(objects,false);
    if(withSorters&&this.liveArms.size){
      const sorter=pickSorter(this,this.liveArms,ray,px,py,hits[0]?.distance);
      if(sorter)return {sorter};
    }
    for(const hit of hits) {
      if(hit.object===this.beltMesh && hit.faceIndex!=null) {
        let lo=0,hi=this.beltFaces.length;
        while(lo+1<hi) {
          const mid=(lo+hi)>>1;
          if(this.beltFaces[mid].start<=hit.faceIndex) lo=mid; else hi=mid;
        }
        const tile=this.beltFaces[lo]?.lane;
        return tile?{tile,storey:0}:undefined;
      }
      if(hit.instanceId!=null) {
        const location=hit.object.userData.locations?.[hit.object.userData.sources?.[hit.instanceId]??hit.instanceId];
        if(location) {
          const tile=s.tiles[location.x+','+location.y];
          if(tile) return {tile,storey:location.storey??0};
        }
      }
    }
    // Allow a small finger margin around narrow decks, including ramps.
    let nearest:BeltTile|undefined,best=10;
    for(const b of this.lanes) {
      const input=this.defaultEntry.get(b)!;
      for(const u of [.15,.5,.85]) {
        const c=lanePoint(b,input,u,beltRun(s,b),this.merges.has(b));
        const pt=this.projectDir(c.x,c.y,BELT_SURFACE+elevation(b,u));
        if(!pt.visible) continue;
        const d=Math.hypot(pt.px-px,pt.py-py);
        if(d<best) {best=d;nearest=b;}
      }
    }
    if(nearest)return {tile:nearest,storey:0};
    // A tap through an open mast still belongs to its foundation.
    const cell=this.pickTile(px,py);
    const node=cell&&s.tiles[cell.x+','+cell.y];
    return node&&portless(node.type)?{tile:node,storey:0}:undefined;
  }
  pickObject(s:WalkMap,px:number,py:number):Tile|undefined {
    return this.pickObjectDetail(s,px,py)?.tile;
  }
  pickPort(px:number,py:number) {
    return this.portHints.pick(px,py,(x,y,h)=>this.projectDir(x,y,h));
  }
  pickGrid(px:number,py:number,alt=0) {
    const ndc=new THREE.Vector2(px/this.width*2-1,1-py/this.height*2);
    const rc=new THREE.Raycaster();rc.setFromCamera(ndc,this.camera);
    const pos=rc.ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(),SPHERE_RADIUS+alt),new THREE.Vector3());
    if(!pos)return null;
    const x=wrapColumn(-Math.atan2(pos.z,pos.x)*MAP_W/(2*Math.PI)-.5);
    const y=Math.min(MAP_H-1,Math.max(0,Math.atan2(Math.hypot(pos.x,pos.z),pos.y)*MAP_H/Math.PI-.5));
    return {x,y};
  }
  pickTile(px:number,py:number,alt=0) {
    const p=this.pickGrid(px,py,alt);
    if(!p)return null;
    const y=Math.round(p.y);
    return {x:snapColumn(p.x,y,this.deposits?.rings),y};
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
    this.skyTime.value=this.time;
    if(this.biome) this.biome.time.value=this.time;
    this.adaptQuality(dt);
    this.cam.update(dt);
    this.updateRobotVisual(dt);
    this.updateCamera(dt);
    this.view.update(this.camera);
    this.sync(state);
    const remapped=this.updateVisibleFactory();
    // Simulation settles the live regions every tick. Only refresh the
    // read-only display snapshot on layout changes or at the lamp cadence.
    if(!this.displayGrid || this.time>=this.nextGrid) {
      this.displayGrid=powerReport(state);
      this.nextGrid=this.time+.12;
    }
    const grid=this.displayGrid;
    if(this.powerLights.update(grid,this.time,remapped)){
      for(const [sorter,carrier] of this.liveArms)carrier.setOutage(unpowered(grid.bySorter.get(sorter)));
    }
    if(view) {
      const type=view.sorting?'sorter':view.bridging?'bridge':view.ghostType??'';
      const cells=view.showGhost && view.hoverTile ? view.line ?? [{...view.hoverTile,dir:view.facing}] : [];
      this.portHints.update(state,type,this.botFx,this.botFy,cells[0],view.end??cells.at(-1),this.time,
        view.sourceDock,view.targetDock);
      this.preview.update(state,cells,type,this.kit.bodies[type],machineScale(type),!!view.ghostOk,view.focus,view.links,view.end,view.startStorey,view.endStorey,view.sourceDock?.port,view.targetDock?.port);
      this.editing.update(state,view.edit,this.kit.bodies,machineScale,view.delta,view.valid,view.stacking,view.selected?.storey);
      this.removal.update(state,view.removing,this.kit.bodies,machineScale);
      this.sorterMarks.update(this.carriers,view.selectedSorter,view.removingSorters);
      const selected=view.selected?view.edit[0]??state.tiles[view.selected.x+','+view.selected.y]:undefined;
      this.setSelected(selected??null,view.selected?.storey??0);
      this.fields.update(state,this.time,type,cells,view.edit,view.delta,selected,view.edit.length?view.valid:!!view.ghostOk,
        grid,this.view,this.height,this.carriers);
    }
    this.updateWeather(state, dt, grid);
    if (this.mode === 'planet') {
      this.biome?.updateVisibility(this.view);
      this.cargo.project(this.camera,this.time,this.view);
      this.updateBotVisualOnly(dt);
      this.updateOreLod();
      this.updatePlaceFx(dt);
      this.stars.position.copy(this.camera.position);
      this.starDust.position.copy(this.camera.position);
      this.galaxyPoints.position.copy(this.camera.position);
      this.updateSky(state.galaxy,state.time,state.world?.ecology??'varied');
      if (this.quality === 'high' && !this.composer) this.setupComposer();
      if (this.quality === 'high' && this.composer && this.bloomPass) {
        this.composer.render(dt);
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    }
  }
  private updateBotVisualOnly(_dt: number) { /* reserved for future walk dust */ }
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
