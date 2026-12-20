/**
 * Pure configuration contract for the asset showcase (no DOM, no three.js).
 * Shared by the page, the browser API and the Node tests.
 */

export const SHOWCASE_VERSION = 1;

/** Building ids that have procedural geometry in render3d/geoKit on this revision (25 incl. power poles). */
export const SHOWCASE_BUILDING_IDS = [
  'miner', 'pump', 'well', 'smelter', 'assembler', 'refinery', 'chemical', 'separator', 'lab',
  'thermal', 'nuclear', 'fusionPlant', 'wind', 'solar', 'tank', 'storage', 'tower', 'relay',
  'exchange', 'ejector', 'launchpad', 'pole', 'pylon', 'spaceRelay',
] as const;

/** Ore / fluid deposit ids that have geometry in render3d/oreKit. */
export const SHOWCASE_ORE_IDS = ['iron_ore', 'copper_ore', 'coal', 'stone', 'titanium_ore', 'oil', 'water'] as const;

/** Extra renderable assets that are not buildings. */
export const SHOWCASE_EXTRA_IDS = ['robot', 'belt'] as const;

export const SHOWCASE_ASSET_IDS: readonly string[] = [
  ...SHOWCASE_BUILDING_IDS, ...SHOWCASE_ORE_IDS, ...SHOWCASE_EXTRA_IDS,
];

export type ShowcaseGroup = 'building' | 'ore' | 'extra';

/** Matrix colours the research station's rings can be tinted with (matches ITEMS[*_matrix].color). */
export const SHOWCASE_MATRIX_TINTS: Record<string, string> = {
  green: '#bda2ff', blue: '#4ea8ff', red: '#ff6077', yellow: '#ffd34d', purple: '#c68bff',
};

export function assetGroup(type: string): ShowcaseGroup {
  if ((SHOWCASE_BUILDING_IDS as readonly string[]).includes(type)) return 'building';
  if ((SHOWCASE_ORE_IDS as readonly string[]).includes(type)) return 'ore';
  return 'extra';
}

export interface RobotPose {
  /** Gait phase in radians (walking). */
  phase?: number;
  /** 0 = idle, 1 = full stride (drives gait.weight). */
  speed?: number;
  /** Steering offset -1..1 (gait.steer). */
  steer?: number;
  /** Landing compression 0..1 (gait.landing). */
  landing?: number;
  /** 0 = grounded pose, 1 = flight pose. */
  blend?: number;
  tilt?: number;
  bank?: number;
  climb?: number;
  /** 0..1 jet intensity. */
  throttle?: number;
}

export interface AssetSpec {
  type: string;
  /** Footprint centre on the pedestal (world X). Omit both x and z for auto layout. */
  x?: number;
  z?: number;
  /** Extra height above the pedestal top, in world units. */
  lift?: number;
  /** Yaw in degrees around +Y. */
  rotY?: number;
  /** Uniform visual scale. Defaults to the in-game scale of the asset. */
  scale?: number;
  /** Upgrade grade for assembler / smelter (1..3): 2 and 3 swap in the gilded frame geometry. */
  tier?: number;
  /** Matrix tint for the research station (`lab`): which matrix colour its rings/glass show. */
  tint?: string;
  /** Animation phase offset in radians. */
  phase?: number;
  /** Robot-only pose overrides. */
  pose?: RobotPose;
}

export interface CameraSpec {
  /** Degrees. 0 looks from +Z toward -Z. */
  yaw?: number;
  /** Degrees above the horizon. */
  pitch?: number;
  /** Distance from the target in world units. */
  distance?: number;
  /** Vertical field of view in degrees. */
  fov?: number;
  /** Explicit look-at point; defaults to the centre of the laid-out assets. */
  target?: [number, number, number];
  /** Explicit absolute camera position; overrides yaw/pitch/distance. */
  eye?: [number, number, number];
}

export interface ShowcaseConfig {
  assets: AssetSpec[];
  /** Elevation of the pedestal top, in world units. */
  height: number;
  /** Frozen animation clock in seconds. */
  time: number;
  camera: CameraSpec;
  background: string;
  pedestal: boolean;
  grid: boolean;
  hud: boolean;
  bloom: boolean;
  /** Advance `time` with wall-clock frames (off by default for reproducible renders). */
  play: boolean;
  /** Auto-layout gap in world units. */
  gap: number;
  /** Auto-layout maximum row width; omitted = derived from the asset count. */
  rowWidth?: number;
  /** Renderer pixel ratio; omitted = min(devicePixelRatio, 2). */
  pixelRatio?: number;
}

export const VIEW_PRESETS: Record<string, Pick<CameraSpec, 'yaw' | 'pitch'>> = {
  front: { yaw: 0, pitch: 10 },
  back: { yaw: 180, pitch: 10 },
  side: { yaw: 90, pitch: 10 },
  top: { yaw: 0, pitch: 88 },
  iso: { yaw: 35, pitch: 25 },
};

export const DEFAULT_CONFIG: ShowcaseConfig = {
  assets: SHOWCASE_BUILDING_IDS.map(type => ({ type })),
  height: 0,
  time: 0,
  camera: {},
  background: '#0a0f1c',
  pedestal: true,
  grid: true,
  hud: false,
  bloom: true,
  play: false,
  gap: 4,
};

export class ShowcaseConfigError extends Error {
  constructor(message: string) { super(message); this.name = 'ShowcaseConfigError'; }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function num(value: unknown, what: string): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new ShowcaseConfigError(`${what} must be a finite number (got ${JSON.stringify(value)})`);
  return n;
}

function optionalNum(value: unknown, what: string): number | undefined {
  return value === undefined || value === null || value === '' ? undefined : num(value, what);
}

function bool(value: unknown, what: string): boolean {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  throw new ShowcaseConfigError(`${what} must be true/false or 1/0 (got ${JSON.stringify(value)})`);
}

function vec3(value: unknown, what: string): [number, number, number] {
  let parts: unknown[];
  if (typeof value === 'string') parts = value.split(',');
  else if (Array.isArray(value)) parts = value;
  else throw new ShowcaseConfigError(`${what} must be [x, y, z] or "x,y,z"`);
  if (parts.length !== 3) throw new ShowcaseConfigError(`${what} must have exactly 3 numbers`);
  return [num(parts[0], what + '[0]'), num(parts[1], what + '[1]'), num(parts[2], what + '[2]')];
}

/** Validate and normalize one asset spec. Unknown ids throw instead of rendering a blank. */
export function normalizeAsset(raw: unknown, index = 0): AssetSpec {
  const where = `assets[${index}]`;
  if (typeof raw === 'string') return normalizeAsset({ type: raw }, index);
  if (!isRecord(raw)) throw new ShowcaseConfigError(`${where} must be an object or a type string`);
  const type = raw.type;
  if (typeof type !== 'string' || !SHOWCASE_ASSET_IDS.includes(type)) {
    throw new ShowcaseConfigError(`${where}.type: unknown asset ${JSON.stringify(type)}. Known: ${SHOWCASE_ASSET_IDS.join(', ')}`);
  }
  const out: AssetSpec = { type };
  const x = optionalNum(raw.x, `${where}.x`), z = optionalNum(raw.z, `${where}.z`);
  if (x !== undefined) out.x = x;
  if (z !== undefined) out.z = z;
  const lift = optionalNum(raw.lift, `${where}.lift`);
  if (lift !== undefined) out.lift = lift;
  const rotY = optionalNum(raw.rotY, `${where}.rotY`);
  if (rotY !== undefined) out.rotY = rotY;
  const scale = optionalNum(raw.scale, `${where}.scale`);
  if (scale !== undefined) {
    if (scale <= 0) throw new ShowcaseConfigError(`${where}.scale must be > 0`);
    out.scale = scale;
  }
  const phase = optionalNum(raw.phase, `${where}.phase`);
  if (phase !== undefined) out.phase = phase;
  const tier = optionalNum(raw.tier, `${where}.tier`);
  if (tier !== undefined) {
    if (!Number.isInteger(tier) || tier < 1 || tier > 3) throw new ShowcaseConfigError(`${where}.tier must be 1, 2 or 3`);
    out.tier = tier;
  }
  if (raw.tint !== undefined) {
    if (typeof raw.tint !== 'string' || !SHOWCASE_MATRIX_TINTS[raw.tint]) {
      throw new ShowcaseConfigError(`${where}.tint must be one of: ${Object.keys(SHOWCASE_MATRIX_TINTS).join(', ')}`);
    }
    out.tint = raw.tint;
  }
  if (raw.pose !== undefined) {
    if (!isRecord(raw.pose)) throw new ShowcaseConfigError(`${where}.pose must be an object`);
    const pose: RobotPose = {};
    for (const key of ['phase', 'speed', 'steer', 'landing', 'blend', 'tilt', 'bank', 'climb', 'throttle'] as const) {
      const v = optionalNum(raw.pose[key], `${where}.pose.${key}`);
      if (v !== undefined) pose[key] = v;
    }
    out.pose = pose;
  }
  return out;
}

export function normalizeCamera(raw: unknown): CameraSpec {
  if (raw === undefined || raw === null) return {};
  if (!isRecord(raw)) throw new ShowcaseConfigError('camera must be an object');
  const out: CameraSpec = {};
  const yaw = optionalNum(raw.yaw, 'camera.yaw'); if (yaw !== undefined) out.yaw = yaw;
  const pitch = optionalNum(raw.pitch, 'camera.pitch');
  if (pitch !== undefined) {
    if (pitch < -85 || pitch > 89) throw new ShowcaseConfigError('camera.pitch must be within -85..89 degrees');
    out.pitch = pitch;
  }
  const distance = optionalNum(raw.distance, 'camera.distance');
  if (distance !== undefined) {
    if (distance <= 0) throw new ShowcaseConfigError('camera.distance must be > 0');
    out.distance = distance;
  }
  const fov = optionalNum(raw.fov, 'camera.fov');
  if (fov !== undefined) {
    if (fov < 5 || fov > 120) throw new ShowcaseConfigError('camera.fov must be within 5..120 degrees');
    out.fov = fov;
  }
  if (raw.target !== undefined) out.target = vec3(raw.target, 'camera.target');
  if (raw.eye !== undefined) out.eye = vec3(raw.eye, 'camera.eye');
  return out;
}

/** Merge a partial patch over a base config and validate every field. */
export function normalizeConfig(raw: unknown, base: ShowcaseConfig = DEFAULT_CONFIG): ShowcaseConfig {
  if (raw === undefined || raw === null) return cloneConfig(base);
  if (!isRecord(raw)) throw new ShowcaseConfigError('config must be an object');
  const pick = <K extends keyof ShowcaseConfig>(key: K, fallback: ShowcaseConfig[K]) => raw[key] === undefined ? fallback : raw[key];
  const assetsRaw = pick('assets', base.assets);
  if (!Array.isArray(assetsRaw)) throw new ShowcaseConfigError('assets must be an array');
  const camPatch = normalizeCamera(raw.camera);
  const mergedCamera = raw.camera === undefined ? cloneCamera(base.camera) : { ...cloneCamera(base.camera), ...camPatch };
  if (raw.camera !== undefined) {
    const orbitPatch = camPatch.yaw !== undefined || camPatch.pitch !== undefined || camPatch.distance !== undefined;
    // Orbit fields and an explicit eye are mutually exclusive: whichever the patch specifies replaces the other.
    if (camPatch.eye !== undefined) { delete mergedCamera.yaw; delete mergedCamera.pitch; delete mergedCamera.distance; }
    else if (orbitPatch) { delete mergedCamera.eye; }
  }
  const out: ShowcaseConfig = {
    assets: assetsRaw.map((a, i) => normalizeAsset(a, i)),
    height: num(pick('height', base.height), 'height'),
    time: num(pick('time', base.time), 'time'),
    camera: mergedCamera,
    background: String(pick('background', base.background)),
    pedestal: bool(pick('pedestal', base.pedestal), 'pedestal'),
    grid: bool(pick('grid', base.grid), 'grid'),
    hud: bool(pick('hud', base.hud), 'hud'),
    bloom: bool(pick('bloom', base.bloom), 'bloom'),
    play: bool(pick('play', base.play), 'play'),
    gap: num(pick('gap', base.gap), 'gap'),
  };
  if (!/^#[0-9a-fA-F]{6}$/.test(out.background)) throw new ShowcaseConfigError('background must be a #rrggbb hex colour');
  if (out.gap < 0) throw new ShowcaseConfigError('gap must be >= 0');
  const rowWidth = optionalNum(pick('rowWidth', base.rowWidth), 'rowWidth');
  if (rowWidth !== undefined) {
    if (rowWidth <= 0) throw new ShowcaseConfigError('rowWidth must be > 0');
    out.rowWidth = rowWidth;
  }
  const pixelRatio = optionalNum(pick('pixelRatio', base.pixelRatio), 'pixelRatio');
  if (pixelRatio !== undefined) {
    if (pixelRatio < 0.25 || pixelRatio > 4) throw new ShowcaseConfigError('pixelRatio must be within 0.25..4');
    out.pixelRatio = pixelRatio;
  }
  return out;
}

function cloneCamera(c: CameraSpec): CameraSpec {
  const out: CameraSpec = { ...c };
  if (c.target) out.target = [...c.target];
  if (c.eye) out.eye = [...c.eye];
  return out;
}

export function cloneConfig(c: ShowcaseConfig): ShowcaseConfig {
  return {
    ...c,
    assets: c.assets.map(a => ({ ...a, pose: a.pose ? { ...a.pose } : undefined })),
    camera: cloneCamera(c.camera),
  };
}

/** Expand a shorthand asset token (`all`, `buildings`, `ores`) into concrete ids. */
export function expandAssetToken(token: string): string[] {
  const t = token.trim();
  if (t === 'all') return [...SHOWCASE_ASSET_IDS];
  if (t === 'buildings') return [...SHOWCASE_BUILDING_IDS];
  if (t === 'ores') return [...SHOWCASE_ORE_IDS];
  return [t];
}

/**
 * Parse a URL query string (with or without the leading `?`) into a partial config.
 * Throws ShowcaseConfigError for malformed values so the page can show the mistake.
 */
export function parseShowcaseQuery(search: string): Partial<ShowcaseConfig> {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  if (params.has('scene')) {
    let parsed: unknown;
    try { parsed = JSON.parse(params.get('scene')!); }
    catch (e) { throw new ShowcaseConfigError('scene is not valid JSON: ' + (e as Error).message); }
    return parsed as Partial<ShowcaseConfig>;
  }
  const out: Partial<ShowcaseConfig> = {};
  const camera: CameraSpec = {};
  const tokens = [...params.getAll('asset'), ...params.getAll('assets').flatMap(v => v.split(','))].map(s => s.trim()).filter(Boolean);
  if (tokens.length) {
    const assets: AssetSpec[] = [];
    for (const token of tokens) {
      // `type@x,z` or `type@x,z,lift`; anything else is a plain type (auto layout).
      // Split on the last '@' so a malformed coordinate can never be mistaken for a plain type.
      const at = token.lastIndexOf('@');
      const head = at >= 0 ? token.slice(0, at) : token;
      const coords = at >= 0 ? token.slice(at + 1) : undefined;
      if (coords !== undefined) {
        const parts = coords.split(',');
        if (parts.length !== 2 && parts.length !== 3) throw new ShowcaseConfigError(`Invalid placement "${token}" (use type@x,z or type@x,z,lift)`);
        const x = num(parts[0], `asset "${token}" x`), z = num(parts[1], `asset "${token}" z`);
        const lift = parts.length === 3 ? num(parts[2], `asset "${token}" lift`) : undefined;
        for (const type of expandAssetToken(head)) {
          const asset: AssetSpec = { type, x, z };
          if (lift !== undefined) asset.lift = lift;
          assets.push(asset);
        }
      } else {
        for (const type of expandAssetToken(token)) assets.push({ type });
      }
    }
    out.assets = assets;
  }
  const view = params.get('view');
  if (view) {
    const preset = VIEW_PRESETS[view];
    if (!preset) throw new ShowcaseConfigError(`Unknown view "${view}". Known: ${Object.keys(VIEW_PRESETS).join(', ')}`);
    camera.yaw = preset.yaw; camera.pitch = preset.pitch;
  }
  for (const key of ['yaw', 'pitch', 'distance', 'fov'] as const) {
    const v = optionalNum(params.get(key), key);
    if (v !== undefined) camera[key] = v;
  }
  if (params.has('target')) camera.target = vec3(params.get('target')!, 'target');
  if (params.has('eye')) camera.eye = vec3(params.get('eye')!, 'eye');
  if (Object.keys(camera).length) out.camera = camera;
  for (const key of ['height', 'time', 'gap', 'rowWidth', 'pixelRatio'] as const) {
    const v = optionalNum(params.get(key), key);
    if (v !== undefined) out[key] = v;
  }
  if (params.has('dpr')) out.pixelRatio = num(params.get('dpr'), 'dpr');
  if (params.has('bg')) out.background = params.get('bg')!;
  for (const key of ['pedestal', 'grid', 'hud', 'bloom', 'play'] as const) {
    const v = params.get(key);
    if (v !== null) out[key] = bool(v, key);
  }
  return out;
}

/** Resolve a camera yaw/pitch/distance orbit around a target into an absolute eye position. */
export function orbitEye(target: readonly [number, number, number], yawDeg: number, pitchDeg: number, distance: number): [number, number, number] {
  const yaw = yawDeg * Math.PI / 180, pitch = pitchDeg * Math.PI / 180;
  const horizontal = Math.cos(pitch) * distance;
  return [target[0] + Math.sin(yaw) * horizontal, target[1] + Math.sin(pitch) * distance, target[2] + Math.cos(yaw) * horizontal];
}
