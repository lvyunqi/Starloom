/**
 * Asset showcase stage: a standalone, read-only render stage for AI / visual testing.
 *
 * It reuses the procedural kits from render3d/ (building bodies, lights, rotors,
 * wind blades, ores, the engineer robot, the belt deck) but never touches the game
 * state, the save service, the service worker or the planet Stage. The scene is
 * driven by a plain config object (see ../showcase/config.ts) and renders
 * deterministically: animation only advances when `play` is true, otherwise it is
 * sampled at `config.time`.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { getBuildingKit } from './geoKit';
import { getAnimKit, type RotorPart } from './animKit';
import { getOreKit } from './oreKit';
import { buildRobot, poseRobot, type RobotModel } from './robot';
import { Gait } from './robotMotion';
import { buildDeck, makeBeltTexture } from './beltKit';
import { machineScale } from './scale';
import { PowerLights } from './powerLights';
import type { GridReport } from '../game/powerGrid';
import type { Tile } from '../game/types';
import { SHOWCASE_MATRIX_TINTS, orbitEye, type AssetSpec, type ShowcaseConfig } from '../showcase/config';
import { tilePoint, tileQuat } from '../geo/sphere';
import { BELT_SPEED, MAP_W } from '../game/data';
import type { BeltTile, GameState } from '../game/types';

export interface AssetInfo {
  type: string;
  index: number;
  /** World-space position of the asset origin (pedestal top + lift) at the footprint centre. */
  x: number; y: number; z: number;
  lift: number;
  rotY: number;
  scale: number;
  /** World-space bounds of the placed asset (after lift / scale / rotation). */
  bounds: { min: [number, number, number]; max: [number, number, number] };
}

export interface CameraInfo {
  eye: [number, number, number];
  target: [number, number, number];
  yaw: number; pitch: number; distance: number; fov: number;
}

interface Placed {
  spec: AssetSpec;
  info: AssetInfo;
  group: THREE.Group;
  rotors: { part: RotorPart; mesh: THREE.Mesh }[];
  windBlade?: THREE.Mesh;
  robot?: RobotModel;
  gait?: Gait;
  /** Meshes whose geometry is owned by this asset and must be disposed with it. */
  ownedGeometry: THREE.Object3D[];
  /** Material clones created for this asset (kept for custom tint materials). */
  clonedMaterials: THREE.Material[];
  phase: number;
  scale: number;
}

const BLOOM = { strength: 0.22, radius: 0.5, threshold: 0.9 };

export class ShowcaseStage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 4000);
  private readonly canvas: HTMLCanvasElement;
  private readonly kit = getBuildingKit();
  private readonly animKit = getAnimKit();
  private readonly oreKit = getOreKit();
  private readonly bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.22, roughness: 0.48, envMapIntensity: 0.6 });
  private readonly alloyMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.49, roughness: 0.33 });
  // Stage dims the emissive kit (matGlow.color.setScalar(0.62)); match it so the showcase previews the in-game look.
  private readonly glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, color: new THREE.Color(0.62, 0.62, 0.62) });
  private readonly oreMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.62, metalness: 0.22, envMapIntensity: 0.75 });
  private readonly oreGlowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.95 });
  private readonly sharedMaterials: THREE.Material[] = [this.bodyMat, this.alloyMat, this.glowMat, this.oreMat, this.oreGlowMat];
  /** Shared power-light materials for the research station and power masts (bound to synthetic tiles below). */
  private readonly powerLights = new PowerLights();
  /** Synthetic grid for PowerLights.update: no outage entries, so every visible asset is treated as powered. */
  private readonly poweredGrid = { byTile: new Map() } as unknown as GridReport;
  private readonly pedestalMat = new THREE.MeshStandardMaterial({ color: 0x18243a, roughness: 0.82, metalness: 0.18 });
  private readonly pedestalTopMat = new THREE.MeshStandardMaterial({ color: 0x223450, roughness: 0.72, metalness: 0.22 });
  private readonly gridMat = new THREE.LineBasicMaterial({ color: 0x3d5a86, transparent: true, opacity: 0.38 });
  private readonly hemi = new THREE.HemisphereLight(0xcfe3ff, 0x3a465c, 1.15);
  private readonly key = new THREE.DirectionalLight(0xfff0d6, 2.6);
  private readonly fill = new THREE.DirectionalLight(0x8fb6ff, 0.75);
  private readonly rim = new THREE.DirectionalLight(0x9ad8ff, 0.9);
  private readonly content = new THREE.Group();
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private placed: Placed[] = [];
  private config: ShowcaseConfig;
  private elapsed = 0;
  private disposed = false;
  private beltTexture: THREE.Texture | null = null;
  private beltDeckMat: THREE.MeshStandardMaterial | null = null;
  private cameraInfo: CameraInfo = { eye: [0, 0, 0], target: [0, 0, 0], yaw: 0, pitch: 0, distance: 0, fov: 40 };
  /** Centre of the laid-out assets on the pedestal top; default look-at target. */
  private readonly focus = new THREE.Vector3();
  /** World box used for automatic camera framing (assets + pedestal). */
  private readonly frameBox = new THREE.Box3();
  private width = 1;
  private height = 1;
  private contextLost = false;
  private environment: THREE.Texture | null = null;

  constructor(canvas: HTMLCanvasElement, config: ShowcaseConfig) {
    this.canvas = canvas;
    this.config = config;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);

    // Studio environment: a small procedural room gives PBR metals something to reflect.
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const room = new RoomEnvironment();
      this.environment = pmrem.fromScene(room, 0.04).texture;
      this.scene.environment = this.environment;
      (this.scene as unknown as { environmentIntensity: number }).environmentIntensity = 0.55;
      room.dispose();
      pmrem.dispose();
    } catch { /* environment is optional */ }

    this.scene.add(this.hemi, this.key, this.fill, this.rim);
    this.key.position.set(38, 60, 42);
    this.fill.position.set(-46, 28, 30);
    this.rim.position.set(-18, 36, -52);
    this.scene.add(this.content);
    this.rebuild();
  }

  private onContextLost = (event: Event) => { event.preventDefault(); this.contextLost = true; };
  private onContextRestored = () => { this.contextLost = false; };

  // ------------------------------------------------------------------ layout
  /**
   * Automatic shelf layout: rows from back (-Z) to front (+Z), the whole layout centred on the origin.
   * Each item contributes its measured X/Z footprint (world units); a row never exceeds `rowWidth` unless
   * it holds a single item. Rows are packed top-to-bottom by their real depth so nothing overlaps.
   */
  private autoLayout(items: { bounds: THREE.Box3 }[], rowWidth: number, gap: number): { x: number; z: number }[] {
    const footprint = (b: THREE.Box3) => ({ w: Math.max(0.1, b.max.x - b.min.x), d: Math.max(0.1, b.max.z - b.min.z), cx: (b.min.x + b.max.x) / 2, cz: (b.min.z + b.max.z) / 2 });
    const rows: number[][] = [];
    let current: number[] = [];
    let used = 0;
    items.forEach((it, index) => {
      const { w } = footprint(it.bounds);
      const need = current.length ? gap + w : w;
      if (current.length && used + need > rowWidth) { rows.push(current); current = []; used = 0; }
      used += current.length ? gap + w : w;
      current.push(index);
    });
    if (current.length) rows.push(current);
    const rowInfo = rows.map(row => {
      const widths = row.map(i => footprint(items[i].bounds).w);
      const depth = Math.max(...row.map(i => footprint(items[i].bounds).d));
      return { row, widths, depth, width: widths.reduce((a, b) => a + b, 0) + gap * Math.max(0, row.length - 1) };
    });
    const totalDepth = rowInfo.reduce((sum, r) => sum + r.depth, 0) + gap * Math.max(0, rowInfo.length - 1);
    const out: { x: number; z: number }[] = new Array(items.length);
    let z = -totalDepth / 2;
    for (const r of rowInfo) {
      let x = -r.width / 2;
      r.row.forEach((index, k) => {
        const f = footprint(items[index].bounds);
        // Place the measured footprint centre at the slot centre so rotation / asymmetric kits are respected.
        out[index] = { x: x + r.widths[k] / 2 - f.cx, z: z + r.depth / 2 - f.cz };
        x += r.widths[k] + gap;
      });
      z += r.depth + gap;
    }
    return out;
  }

  // ------------------------------------------------------------------ build
  /** Rebuild asset objects and pedestal from the current config. */
  private rebuild() {
    this.disposeContent();
    const cfg = this.config;
    this.scene.background = new THREE.Color(cfg.background);
    this.elapsed = cfg.time;

    const specs = cfg.assets;
    const topY = cfg.height;

    // Pass 1: build every asset at the origin in a scratch group to measure its real world bounds.
    // Real geometry is the source of truth for spacing (robots, wind blades and ore mounds all
    // differ from a coarse radius table); positions are assigned afterwards.
    const measured: { spec: AssetSpec; bounds: THREE.Box3; extent: THREE.Box3 }[] = specs.map((spec, index) => {
      const probe = new THREE.Group();
      probe.position.set(0, 0, 0);
      probe.rotation.y = THREE.MathUtils.degToRad(spec.rotY ?? 0);
      const probeSpec: AssetSpec = { ...spec, lift: 0, x: 0, z: 0 };
      const placed = this.buildAsset(probeSpec, probe, index, { x: 0, y: 0, z: 0 });
      const box = this.visibleBox(probe);
      this.disposePlaced(placed);
      return { spec, bounds: box, extent: box.clone() };
    });
    // Probes for the research station were bound to PowerLights temporarily; clear them before the real build.
    this.powerLights.reset();

    const rowWidth = cfg.rowWidth ?? Math.max(30, Math.sqrt(Math.max(1, specs.length)) * 42);
    const auto = this.autoLayout(measured, rowWidth, cfg.gap);
    const pos = specs.map((s, i) => ({ x: s.x ?? auto[i].x, z: s.z ?? auto[i].z }));

    // Pedestal covers the real footprint of every asset, including explicit placements.
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    measured.forEach((m, i) => {
      minX = Math.min(minX, pos[i].x + m.extent.min.x); maxX = Math.max(maxX, pos[i].x + m.extent.max.x);
      minZ = Math.min(minZ, pos[i].z + m.extent.min.z); maxZ = Math.max(maxZ, pos[i].z + m.extent.max.z);
    });
    if (!specs.length) { minX = -10; maxX = 10; minZ = -10; maxZ = 10; }
    const pad = 3;
    const pedestalWidth = maxX - minX + pad * 2, pedestalDepth = maxZ - minZ + pad * 2;
    const centerX = (minX + maxX) / 2, centerZ = (minZ + maxZ) / 2;

    if (cfg.pedestal) {
      const pedestal = new THREE.Group();
      pedestal.name = 'pedestal';
      const slabH = Math.max(0.6, Math.min(3, Math.min(pedestalWidth, pedestalDepth) * 0.02));
      const slab = new THREE.Mesh(new THREE.BoxGeometry(pedestalWidth, slabH, pedestalDepth), this.pedestalMat);
      slab.position.set(centerX, topY - slabH / 2, centerZ);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(pedestalWidth - 0.8, 0.18, pedestalDepth - 0.8), this.pedestalTopMat);
      plate.position.set(centerX, topY + 0.03, centerZ);
      pedestal.add(slab, plate);
      if (cfg.grid) {
        const grid = this.makeGrid(pedestalWidth - 1.2, pedestalDepth - 1.2, 4);
        grid.position.set(centerX, topY + 0.14, centerZ);
        pedestal.add(grid);
      }
      this.content.add(pedestal);
    }

    specs.forEach((spec, index) => {
      const { x, z } = pos[index];
      const group = new THREE.Group();
      group.name = `asset:${spec.type}:${index}`;
      group.position.set(x, topY + (spec.lift ?? 0), z);
      group.rotation.y = THREE.MathUtils.degToRad(spec.rotY ?? 0);
      const placed = this.buildAsset(spec, group, index, { x, y: topY + (spec.lift ?? 0), z });
      this.placed.push(placed);
      this.content.add(group);
    });

    this.focus.set(centerX, topY, centerZ);
    this.frameBox.min.set(minX - pad, topY - 2, minZ - pad);
    this.frameBox.max.set(maxX + pad, topY + 2, maxZ + pad);
    for (const p of this.placed) { this.measureBounds(p); this.frameBox.union(new THREE.Box3(new THREE.Vector3(...p.info.bounds.min), new THREE.Vector3(...p.info.bounds.max))); }
    this.applyConfig();
  }

  private makeGrid(width: number, depth: number, step: number): THREE.LineSegments {
    const pts: number[] = [];
    const hw = width / 2, hd = depth / 2;
    for (let x = -Math.floor(hw / step) * step; x <= hw + 1e-6; x += step) pts.push(x, 0, -hd, x, 0, hd);
    for (let z = -Math.floor(hd / step) * step; z <= hd + 1e-6; z += step) pts.push(-hw, 0, z, hw, 0, z);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return new THREE.LineSegments(geo, this.gridMat);
  }

  private buildAsset(spec: AssetSpec, group: THREE.Group, index: number, at: { x: number; y: number; z: number }): Placed {
    const type = spec.type;
    const placed: Placed = {
      spec, group, rotors: [], ownedGeometry: [], clonedMaterials: [], phase: spec.phase ?? 0, scale: 1,
      info: { type, index, x: at.x, y: at.y, z: at.z, lift: spec.lift ?? 0, rotY: spec.rotY ?? 0, scale: 1, bounds: { min: [0, 0, 0], max: [0, 0, 0] } },
    };

    if (type === 'robot') {
      const model = buildRobot();
      const scale = spec.scale ?? 1.9; // matches Stage's engineer scale
      model.group.scale.setScalar(scale);
      group.add(model.group);
      placed.robot = model; placed.gait = new Gait(); placed.scale = scale;
    } else if (type === 'belt') {
      const geo = this.buildBeltGeometry();
      const mesh = new THREE.Mesh(geo, this.beltMaterial());
      // In-game the belt deck is in tile units; the showcase scales it up so a single tile reads at gallery size.
      const scale = spec.scale ?? 3.2;
      mesh.scale.setScalar(scale);
      group.add(mesh);
      placed.scale = scale;
      placed.ownedGeometry.push(mesh);
    } else if (this.oreKit.bodies[type as keyof typeof this.oreKit.bodies]) {
      const key = type as keyof typeof this.oreKit.bodies;
      const body = new THREE.Mesh(this.oreKit.bodies[key], this.oreMat);
      const glow = new THREE.Mesh(this.oreKit.glows[key], this.oreGlowMat);
      const scale = spec.scale ?? 0.53; // Stage scatters ore at 0.49..0.56
      body.scale.setScalar(scale); glow.scale.setScalar(scale);
      group.add(body, glow);
      placed.scale = scale;
    } else if (type === 'lab') {
      placed.scale = this.buildResearchStation(spec, group);
    } else {
      const bodyGeo = this.kit.bodies[type];
      if (!bodyGeo) throw new Error(`No geometry for asset type ${type}`);
      const scale = spec.scale ?? machineScale(type);
      placed.scale = scale;
      const housingMat = type === 'storage' || type === 'assembler' ? this.alloyMat : this.bodyMat;
      const body = new THREE.Mesh(bodyGeo, housingMat);
      body.scale.setScalar(scale);
      group.add(body);
      // Upgraded smelter / assembler grades add a separate gilded frame geometry on top of the base body.
      const grade = type === 'smelter' || type === 'assembler' ? spec.tier ?? 1 : 1;
      if (grade >= 2) {
        const frame = this.kit.bodies[`${type}_${grade}`];
        if (frame) {
          const extra = new THREE.Mesh(frame, this.alloyMat);
          extra.scale.setScalar(scale);
          group.add(extra);
        }
      }
      const lightsGeo = this.kit.lights[type];
      if (lightsGeo) {
        const lights = new THREE.Mesh(lightsGeo, this.glowMat);
        lights.scale.setScalar(scale);
        group.add(lights);
      }
      if (type === 'wind') {
        const blade = new THREE.Mesh(this.kit.blades, this.bodyMat);
        blade.scale.setScalar(scale);
        group.add(blade);
        placed.windBlade = blade;
      }
      for (const part of this.animKit[type as keyof typeof this.animKit] ?? []) {
        const mesh = new THREE.Mesh(part.geometry, part.glow ? this.glowMat : housingMat);
        mesh.scale.setScalar(scale);
        mesh.position.copy(part.pivot).multiplyScalar(scale);
        group.add(mesh);
        placed.rotors.push({ part, mesh });
      }
    }
    group.updateMatrixWorld(true);
    const box = this.visibleBox(group);
    if (box.isEmpty()) box.set(new THREE.Vector3(at.x - 1, at.y, at.z - 1), new THREE.Vector3(at.x + 1, at.y + 1, at.z + 1));
    placed.info.scale = placed.scale;
    placed.info.bounds = { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
    return placed;
  }

  /**
   * The research station (`lab`) is not a plain vertex-colour kit: its casing, core, glass and aura are
   * driven by the PowerLights shader materials, which read `instanceMatrix` / `instanceColor`. Stage
   * binds them to real tiles and a live grid; here each station gets a synthetic "powered, producing
   * one matrix" tile and its own single-instance meshes, so the showcase shows the lit, animated look.
   */
  private buildResearchStation(spec: AssetSpec, group: THREE.Group): number {
    const scale = spec.scale ?? machineScale('lab');
    const tint = spec.tint ?? 'blue';
    const tile = { type: 'lab', x: 0, y: 0, facing: 1, recipe: `${tint}_matrix`, working: true, tier: 1 } as unknown as Tile;
    const state = { tiles: { '0,0': tile } } as unknown as GameState;
    const locations = [{ x: 0, y: 0 }];
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, 1);
      mesh.frustumCulled = false;
      mesh.scale.setScalar(scale);
      this.powerLights.bind(mesh, locations, state);
      group.add(mesh);
      return mesh;
    };
    add(this.kit.bodies.lab, this.powerLights.casing);
    add(this.kit.lights.lab, this.powerLights.core);
    const aura = add(this.powerLights.field, this.powerLights.aura);
    aura.raycast = () => {};
    const glass = add(this.powerLights.glazing, this.powerLights.glass);
    glass.renderOrder = 1;
    return scale;
  }

  /** One flat belt tile built by the game's own procedural deck, re-centred on the origin with travel along +Z. */
  private buildBeltGeometry(): THREE.BufferGeometry {
    // Build at an equator tile (a pole tile would be pinched by longitude convergence), then undo the
    // planet placement: translate the tile centre to the origin and rotate by the inverse tile frame.
    const tx = 160, ty = 80;
    const b = { type: 'belt', x: tx, y: ty, dir: 1, items: [] } as unknown as BeltTile;
    const state = { tiles: { [tx + ',' + ty]: b }, stats: { placed: 1, removed: 0 }, sorters: [] } as unknown as GameState;
    const raw = buildDeck(state, [b], false);
    const sx = MAP_W - 1 - tx; // the stage mirrors longitude before placing
    const p = tilePoint(sx, ty, 0);
    const q = new THREE.Quaternion(...tileQuat(sx, ty)).invert();
    raw.translate(-p[0], -p[1], -p[2]);
    raw.applyQuaternion(q);
    raw.computeBoundingBox();
    const bb = raw.boundingBox!;
    const center = bb.getCenter(new THREE.Vector3());
    raw.translate(-center.x, -bb.min.y, -center.z);
    raw.rotateY(-Math.PI / 2); // local +X (grid east) → +Z, the "front" of the other assets
    raw.computeBoundingBox();
    raw.computeBoundingSphere();
    return raw;
  }

  private beltMaterial(): THREE.MeshStandardMaterial {
    if (!this.beltDeckMat) {
      this.beltTexture = makeBeltTexture();
      this.beltDeckMat = new THREE.MeshStandardMaterial({
        map: this.beltTexture, emissiveMap: this.beltTexture, emissive: new THREE.Color(0x3f7f9e), emissiveIntensity: 0.32,
        roughness: 0.62, metalness: 0.25, envMapIntensity: 0.4, side: THREE.DoubleSide, vertexColors: true,
      });
    }
    return this.beltDeckMat;
  }

  // ------------------------------------------------------------------ apply
  /** Apply render-level settings that do not require rebuilding geometry. */
  private applyConfig() {
    const cfg = this.config;
    this.scene.background = new THREE.Color(cfg.background);
    this.setBloom(cfg.bloom);
    this.renderer.setPixelRatio(cfg.pixelRatio ?? Math.min(window.devicePixelRatio || 1, 2));
    this.resize(this.width, this.height);
    this.applyCamera();
    this.applyAnimation();
  }

  private applyCamera() {
    const c = this.config.camera;
    const target = new THREE.Vector3(...(c.target ?? [this.focus.x, this.focus.y, this.focus.z]));
    const fov = c.fov ?? 40;
    const yaw = c.yaw ?? 32, pitch = c.pitch ?? 22;
    this.camera.aspect = this.width / this.height;
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    let distance = c.distance;
    if (distance === undefined) {
      // Auto-framing: project the layout's real bounds corners onto the view basis so everything fits.
      const view = new THREE.Matrix4().lookAt(new THREE.Vector3(...orbitEye([0, 0, 0], yaw, pitch, 1)), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
      const inv = view.clone().invert();
      const tanV = Math.tan(fov * Math.PI / 360), tanH = tanV * this.camera.aspect;
      let need = 4;
      const p = new THREE.Vector3();
      const box = this.frameBox;
      for (let k = 0; k < 8; k++) {
        p.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).sub(target).applyMatrix4(inv);
        // Distance along the view axis needed so this corner sits inside the frustum.
        need = Math.max(need, p.z + Math.max(Math.abs(p.x) / tanH, Math.abs(p.y) / tanV));
      }
      distance = need * 1.06;
    }
    const eye = c.eye ?? orbitEye([target.x, target.y, target.z], yaw, pitch, distance);
    // Report the orbit values that actually describe the final eye position (an explicit eye wins over yaw/pitch/distance).
    const ox = eye[0] - target.x, oy = eye[1] - target.y, oz = eye[2] - target.z;
    const realDistance = Math.hypot(ox, oy, oz) || 1e-6;
    const realPitch = Math.asin(Math.max(-1, Math.min(1, oy / realDistance))) * 180 / Math.PI;
    const realYaw = Math.atan2(ox, oz) * 180 / Math.PI;
    this.camera.position.set(eye[0], eye[1], eye[2]);
    this.camera.near = Math.max(0.05, realDistance * 0.002);
    this.camera.far = Math.max(2000, realDistance * 8);
    this.camera.lookAt(target);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);
    this.cameraInfo = { eye: [eye[0], eye[1], eye[2]], target: [target.x, target.y, target.z], yaw: realYaw, pitch: realPitch, distance: realDistance, fov };
  }

  private setBloom(on: boolean) {
    if (on && !this.composer) {
      try {
        const comp = new EffectComposer(this.renderer);
        comp.addPass(new RenderPass(this.scene, this.camera));
        this.bloomPass = new UnrealBloomPass(new THREE.Vector2(this.width, this.height), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
        comp.addPass(this.bloomPass);
        comp.addPass(new OutputPass());
        comp.setPixelRatio(this.renderer.getPixelRatio());
        comp.setSize(this.width, this.height);
        this.composer = comp;
      } catch { this.composer = null; this.bloomPass = null; }
    }
  }

  private applyAnimation() {
    const t = this.elapsed;
    // Research station shaders (casing field, rotating rings, glass) and power-mast lamps read this clock.
    this.powerLights.update(this.poweredGrid, t, true);
    for (const p of this.placed) {
      for (const { part, mesh } of p.rotors) {
        const ang = part.pendulum !== undefined
          ? Math.sin(t * part.speed + (part.phase ?? 0) + p.phase) * part.pendulum
          : t * part.speed + (part.phase ?? 0) + p.phase;
        mesh.rotation.set(part.axis === 'x' ? ang : 0, part.axis === 'y' ? ang : 0, part.axis === 'z' ? ang : 0);
      }
      if (p.windBlade) {
        // Blades are hub-local: rotating around Z at the hub position equals T(hub*scale) * Rz * S.
        p.windBlade.position.copy(this.kit.bladeHub).multiplyScalar(p.scale);
        p.windBlade.rotation.set(0, 0, t * 2.6 + p.phase);
        p.windBlade.scale.setScalar(p.scale);
      }
      if (p.robot && p.gait) {
        const pose = p.spec.pose ?? {};
        p.gait.phase = pose.phase ?? p.phase;
        p.gait.weight = pose.speed ?? 0;
        p.gait.steer = pose.steer ?? 0;
        p.gait.landing = pose.landing ?? 0;
        poseRobot(p.robot, p.gait, t, pose.blend ?? 0, pose.tilt ?? 0, pose.bank ?? 0, pose.climb ?? 0, pose.throttle ?? 0);
      }
    }
    if (this.beltTexture) this.beltTexture.offset.y = -((t * BELT_SPEED) % 1);
  }

  /** World-space bounds of the currently visible geometry under `root` (hidden helpers such as idle jet plumes are ignored). */
  private visibleBox(root: THREE.Object3D): THREE.Box3 {
    const box = new THREE.Box3();
    root.updateWorldMatrix(true, true);
    root.traverse(o => {
      for (let n: THREE.Object3D | null = o; n; n = n.parent) if (!n.visible) return;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (!mesh.geometry.boundingBox) return;
      box.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
    });
    return box;
  }

  /** Refresh the reported bounds of one placed asset from its current pose. */
  private measureBounds(p: Placed): void {
    const box = this.visibleBox(p.group);
    if (box.isEmpty()) return;
    p.info.bounds = { min: [box.min.x, box.min.y, box.min.z], max: [box.max.x, box.max.y, box.max.z] };
  }

  // ------------------------------------------------------------------ runtime API
  setConfig(config: ShowcaseConfig) {
    const prev = this.config;
    this.config = config;
    const rebuildNeeded = JSON.stringify(prev.assets) !== JSON.stringify(config.assets)
      || prev.height !== config.height || prev.gap !== config.gap || prev.rowWidth !== config.rowWidth
      || prev.pedestal !== config.pedestal || prev.grid !== config.grid;
    if (!prev.play || prev.time !== config.time) this.elapsed = config.time;
    if (rebuildNeeded) this.rebuild();
    else this.applyConfig();
  }

  /** Advance the scene clock; only does something when config.play is true. */
  tick(dt: number) {
    if (!this.config.play || this.disposed) return;
    this.elapsed += dt;
    this.applyAnimation();
  }

  setTime(seconds: number) {
    this.elapsed = seconds;
    this.applyAnimation();
  }

  render() {
    if (this.disposed || this.contextLost) return;
    this.camera.updateMatrixWorld();
    // Collect draw statistics across all passes (bloom renders the scene twice).
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    if (this.config.bloom && this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.lastStats = { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }

  private lastStats = { calls: 0, triangles: 0 };

  resize(width: number, height: number) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(this.width, this.height); }
    // An auto-framed distance depends on aspect ratio; re-derive it. A caller-pinned camera stays untouched.
    if (this.config.camera.distance === undefined && this.config.camera.eye === undefined) this.applyCamera();
  }

  info() {
    for (const p of this.placed) this.measureBounds(p);
    return {
      assets: this.placed.map(p => ({ ...p.info })),
      camera: { ...this.cameraInfo },
      focus: this.focus.toArray() as [number, number, number],
      size: [this.width, this.height] as [number, number],
      elapsed: this.elapsed,
      draw: { ...this.lastStats },
    };
  }

  /** Project a world point to CSS pixels inside the canvas. */
  project(point: readonly [number, number, number]): [number, number] {
    const v = new THREE.Vector3(point[0], point[1], point[2]).project(this.camera);
    return [(v.x * 0.5 + 0.5) * this.width, (-v.y * 0.5 + 0.5) * this.height];
  }

  /** Find the asset under a CSS-pixel coordinate via raycasting the built meshes. */
  pick(px: number, py: number): number | null {
    const ndc = new THREE.Vector2(px / this.width * 2 - 1, -(py / this.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    let best: { index: number; distance: number } | null = null;
    for (const p of this.placed) {
      const hits = ray.intersectObject(p.group, true);
      if (hits.length && (!best || hits[0].distance < best.distance)) best = { index: p.info.index, distance: hits[0].distance };
    }
    return best ? best.index : null;
  }

  // ------------------------------------------------------------------ cleanup
  /** Dispose everything owned by one placed asset (not the shared kit geometry). */
  private disposePlaced(p: Placed) {
    if (p.robot) this.disposeRobot(p.robot);
    for (const o of p.ownedGeometry) (o as THREE.Mesh).geometry?.dispose();
    for (const m of p.clonedMaterials) m.dispose();
    // Single-instance meshes (research station parts) own their instance buffers only; geometries/materials are shared.
    p.group.traverse(o => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose(); });
  }

  private disposeContent() {
    for (const p of this.placed) {
      this.content.remove(p.group);
      this.disposePlaced(p);
    }
    this.placed = [];
    // Drop PowerLights' references to the meshes that just went away.
    this.powerLights.reset();
    for (const child of [...this.content.children]) {
      if (child.name !== 'pedestal') continue;
      this.content.remove(child);
      child.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh || (o as THREE.LineSegments).isLineSegments) mesh.geometry?.dispose();
      });
    }
  }

  private disposeRobot(model: RobotModel) {
    const mats = new Set<THREE.Material>();
    model.group.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(m)) m.forEach(x => mats.add(x)); else if (m) mats.add(m);
      }
      if ((o as THREE.Sprite).isSprite) {
        const sprite = o as THREE.Sprite;
        (sprite.material as THREE.SpriteMaterial).map?.dispose();
        mats.add(sprite.material);
      }
    });
    for (const m of mats) m.dispose();
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.disposeContent();
    this.powerLights.reset();
    this.powerLights.glazing.dispose(); this.powerLights.field.dispose();
    for (const m of [this.powerLights.material, this.powerLights.glass, this.powerLights.casing, this.powerLights.core, this.powerLights.aura]) m.dispose();
    this.beltTexture?.dispose(); this.beltDeckMat?.dispose();
    for (const m of this.sharedMaterials) m.dispose();
    this.pedestalMat.dispose(); this.pedestalTopMat.dispose(); this.gridMat.dispose();
    this.environment?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
