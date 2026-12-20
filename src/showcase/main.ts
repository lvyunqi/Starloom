/**
 * Asset showcase entry (showcase.html). Read-only, parameter driven, not linked from the game.
 * AI / tests drive it through `window.showcase` or URL query parameters; see docs/showcase.md.
 */
import './showcase.css';
import {
  DEFAULT_CONFIG, SHOWCASE_VERSION, ShowcaseConfigError, VIEW_PRESETS, cloneConfig, normalizeAsset, normalizeCamera,
  normalizeConfig, parseShowcaseQuery, type AssetSpec, type CameraSpec, type ShowcaseConfig,
} from './config';
import { ShowcaseStage } from '../render3d/showcase';

interface ShowcaseInfo {
  version: number;
  config: ShowcaseConfig;
  assets: ReturnType<ShowcaseStage['info']>['assets'];
  camera: ReturnType<ShowcaseStage['info']>['camera'];
  focus: [number, number, number];
  size: [number, number];
  elapsed: number;
  renderer: { calls: number; triangles: number; pixelRatio: number };
  error: string | null;
}

interface ShowcaseApi {
  readonly version: number;
  ready: boolean;
  error: string | null;
  getConfig(): ShowcaseConfig;
  /** Patch the config. Unspecified fields keep their current values. Re-renders synchronously. */
  setConfig(patch: Partial<ShowcaseConfig>): ShowcaseConfig;
  /** Replace all assets. Accepts type strings or full asset specs. */
  setAssets(assets: (string | AssetSpec)[]): ShowcaseConfig;
  /** Pedestal-top elevation in world units (may be negative). */
  setHeight(height: number): ShowcaseConfig;
  /** Freeze the animation clock at `seconds`. */
  setTime(seconds: number): ShowcaseConfig;
  /** Patch camera fields; a preset name ("front" | "back" | "side" | "top" | "iso") sets yaw/pitch. */
  setCamera(camera: CameraSpec | keyof typeof VIEW_PRESETS): ShowcaseConfig;
  /** Reset to the default gallery, optionally with a patch. */
  reset(patch?: Partial<ShowcaseConfig>): ShowcaseConfig;
  /** Render one frame now. */
  render(): void;
  /** Config, placed-asset world bounds, camera and renderer statistics. */
  info(): ShowcaseInfo;
  /** PNG data URL of the current drawing buffer. */
  screenshot(): string;
  /** World point → CSS pixels inside the canvas. */
  project(point: readonly [number, number, number]): [number, number];
  /** Asset index under a CSS-pixel coordinate (null for background / pedestal). */
  pick(px: number, py: number): number | null;
  dispose(): void;
}

declare global {
  interface Window {
    showcase: ShowcaseApi;
    showcaseReady: Promise<ShowcaseApi>;
  }
}

const canvas = document.getElementById('gl') as HTMLCanvasElement;
const label = document.getElementById('label') as HTMLElement;
let stage: ShowcaseStage | null = null;
let config: ShowcaseConfig = cloneConfig(DEFAULT_CONFIG);
let error: string | null = null;

function showError(message: string) {
  error = message;
  label.classList.add('visible', 'error');
  label.textContent = 'showcase 配置错误：' + message;
}

function updateLabel() {
  if (!stage || !config.hud) { label.classList.remove('visible'); return; }
  const info = stage.info();
  label.classList.remove('error');
  label.classList.add('visible');
  const names = config.assets.map(a => a.type).join(', ');
  label.textContent = `${config.assets.length} 个资产 · 高度 ${config.height} · time ${info.elapsed.toFixed(2)}s · 相机 yaw ${info.camera.yaw.toFixed(0)}° pitch ${info.camera.pitch.toFixed(0)}° dist ${info.camera.distance.toFixed(1)}\n${names}`;
}

function draw() {
  if (!stage) return;
  stage.render();
  updateLabel();
}

const api: ShowcaseApi = {
  version: SHOWCASE_VERSION,
  ready: false,
  get error() { return error; },
  getConfig() { return cloneConfig(config); },
  setConfig(patch) {
    if (!stage) throw new Error('showcase is not ready: ' + (error ?? 'unknown error'));
    const next = normalizeConfig(patch, config);
    stage.setConfig(next);
    config = next;
    draw();
    return cloneConfig(config);
  },
  setAssets(assets) {
    if (!Array.isArray(assets)) throw new ShowcaseConfigError('setAssets expects an array of type strings or asset specs');
    return api.setConfig({ assets: assets.map((a, i) => normalizeAsset(a, i)) });
  },
  setHeight(height) { return api.setConfig({ height }); },
  setTime(seconds) { return api.setConfig({ time: seconds }); },
  setCamera(camera) {
    if (typeof camera === 'string') {
      const preset = VIEW_PRESETS[camera];
      if (!preset) throw new ShowcaseConfigError(`Unknown view "${camera}". Known: ${Object.keys(VIEW_PRESETS).join(', ')}`);
      // Presets only set orientation; the orbit angles replace any explicit eye via normalizeConfig.
      const { eye: _eye, ...rest } = config.camera;
      void _eye;
      return api.setConfig({ camera: { ...rest, ...preset } });
    }
    return api.setConfig({ camera: normalizeCamera(camera) });
  },
  reset(patch = {}) {
    if (!stage) throw new Error('showcase is not ready: ' + (error ?? 'unknown error'));
    const next = normalizeConfig(patch, DEFAULT_CONFIG);
    stage.setConfig(next);
    config = next;
    draw();
    return cloneConfig(config);
  },
  render() { draw(); },
  info() {
    if (!stage) throw new Error('showcase is not ready: ' + (error ?? 'unknown error'));
    const i = stage.info();
    return {
      version: SHOWCASE_VERSION, config: cloneConfig(config), assets: i.assets, camera: i.camera, focus: i.focus,
      size: i.size, elapsed: i.elapsed, error,
      renderer: { calls: i.draw.calls, triangles: i.draw.triangles, pixelRatio: stage.renderer.getPixelRatio() },
    };
  },
  screenshot() {
    if (!stage) throw new Error('showcase is not ready: ' + (error ?? 'unknown error'));
    draw();
    return stage.renderer.domElement.toDataURL('image/png');
  },
  project(point) {
    if (!stage) throw new Error('showcase is not ready');
    return stage.project(point);
  },
  pick(px, py) {
    if (!stage) throw new Error('showcase is not ready');
    return stage.pick(px, py);
  },
  dispose() {
    stage?.dispose();
    stage = null;
    api.ready = false;
  },
};

window.showcase = api;
window.showcaseReady = (async () => {
  try {
    const query = parseShowcaseQuery(window.location.search);
    config = normalizeConfig(query, DEFAULT_CONFIG);
    stage = new ShowcaseStage(canvas, config);
    stage.resize(window.innerWidth, window.innerHeight);
    stage.setConfig(config);
    stage.tick(0);
    draw();
    api.ready = true;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    showError(message);
    console.error('[showcase]', e);
    // Keep `api` in place but not ready; `error` carries the reason for automated callers.
  }
  return api;
})();

// ---- resize (keeps drawing-buffer size in sync with the viewport) ----
const onResize = () => { if (!stage) return; stage.resize(window.innerWidth, window.innerHeight); draw(); };
window.addEventListener('resize', onResize);
window.visualViewport?.addEventListener('resize', onResize);

// ---- optional human inspection: drag to orbit, wheel to zoom ----
// AI callers use the API above; pointer input only edits the camera fields.
let drag: { id: number; x: number; y: number } | null = null;
canvas.addEventListener('pointerdown', e => {
  if (!stage) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', e => {
  if (!stage || !drag || drag.id !== e.pointerId) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  const cur = stage.info().camera;
  const yaw = cur.yaw + dx * 0.3;
  const pitch = Math.max(-85, Math.min(89, cur.pitch + dy * 0.3));
  const { eye: _eye, ...rest } = config.camera;
  void _eye;
  api.setConfig({ camera: { ...rest, yaw, pitch, distance: cur.distance } });
});
const endDrag = (e: PointerEvent) => { if (drag && drag.id === e.pointerId) drag = null; };
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('wheel', e => {
  if (!stage) return;
  e.preventDefault();
  const cur = stage.info().camera;
  const distance = Math.max(2, cur.distance * Math.exp(e.deltaY * 0.001));
  const { eye: _eye, ...rest } = config.camera;
  void _eye;
  api.setConfig({ camera: { ...rest, yaw: cur.yaw, pitch: cur.pitch, distance } });
}, { passive: false });

// ---- animation: off by default for reproducible captures; `play: true` or `showcase.setConfig({ play: true })` ----
let last = performance.now();
function loop(now: number) {
  requestAnimationFrame(loop);
  if (!stage || !config.play) { last = now; return; }
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  stage.tick(dt);
  draw();
}
requestAnimationFrame(loop);
