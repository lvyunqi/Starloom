// End-to-end acceptance for the asset showcase (showcase.html).
// Usage: node tests/e2e/showcase.mjs   (expects dist/web; set CHROMIUM_PATH)
import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const ART = path.resolve('tests/e2e/artifacts'); fs.mkdirSync(ART, { recursive: true });
let passed = 0, failed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ok ' + msg); } else { failed++; console.log('  FAIL ' + msg); } };
const sha = b => createHash('sha256').update(b).digest('hex');

const srv = await startServer(path.resolve('dist/web'), 4197);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message));
const BASE = 'http://127.0.0.1:4197';
const shot = n => page.screenshot({ path: path.join(ART, n + '.png') });
const pngBytes = async n => fs.readFileSync(path.join(ART, n + '.png'));
const api = (fn, arg) => page.evaluate(fn, arg);

console.log('1. load + default gallery');
await page.goto(BASE + '/showcase.html', { waitUntil: 'load' });
await api(() => window.showcaseReady);
let info = await api(() => window.showcase.info());
ok(info.error === null && await api(() => window.showcase.ready), 'showcase ready without config error');
ok(info.config.assets.length === 24, 'default gallery lists 24 building assets (incl. power poles)');
ok(info.assets.length === 24 && info.assets.every(a => a.type), 'all default assets were placed');
ok(['pole', 'pylon', 'spaceRelay'].every(id => info.config.assets.some(a => a.type === id)), 'power masts are part of the default gallery');
ok(info.assets.find(a => a.type === 'lab').bounds.max[1] > 15, 'research station renders with its full height');
ok(info.config.play === false && info.elapsed === 0, 'animation frozen at t=0 by default');
ok(info.renderer.calls > 10 && info.renderer.triangles > 10000, 'renderer drew geometry: ' + info.renderer.calls + ' calls / ' + info.renderer.triangles + ' tris');
ok(info.camera.distance > 20 && Number.isFinite(info.camera.distance), 'auto-framed camera distance ' + info.camera.distance.toFixed(1));
const defShot = await shot('showcase-01-default');

console.log('2. determinism');
const a1 = await api(() => window.showcase.screenshot());
const a2 = await api(() => window.showcase.screenshot());
ok(a1 === a2 && a1.startsWith('data:image/png;base64,'), 'two renders at frozen time are byte-identical');
await page.waitForTimeout(400);
const a3 = await api(() => window.showcase.screenshot());
ok(a3 === a1, 'nothing animates while play=false');
const nonBlack = await api(() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 40;
  const g = c.getContext('2d'); const img = new Image();
  return new Promise(res => { img.onload = () => { g.drawImage(img, 0, 0, 64, 40); const d = g.getImageData(0, 0, 64, 40).data; let bright = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 90) bright++; res(bright); }; img.src = window.showcase.screenshot(); });
});
ok(nonBlack > 50, 'image is not blank (' + nonBlack + '/2560 sampled pixels lit)');

console.log('3. height + lift');
const baseY = info.assets[0].bounds.min[1];
await api(() => window.showcase.setHeight(25));
info = await api(() => window.showcase.info());
ok(info.config.height === 25 && Math.abs(info.assets[0].y - 25) < 1e-9, 'setHeight moves the asset origin to the requested elevation');
ok(Math.abs(info.assets[0].bounds.min[1] - (baseY + 25)) < 1e-6, 'bounds follow the height change');
await api(() => window.showcase.setAssets([{ type: 'relay', lift: 12 }, { type: 'assembler', lift: 0 }, 'robot', 'wind', 'belt', 'iron_ore']));
info = await api(() => window.showcase.info());
ok(info.assets[0].y === 37 && info.assets[0].lift === 12, 'per-asset lift stacks on top of height');
ok(Math.abs((info.assets[0].bounds.min[1] - info.assets[0].y) - (-0.0)) < 0.3, 'lifted relay bounds start at its lifted origin');
const pedTop = await api(() => { const s = window.showcase; s.setCamera('iso'); return s.info().focus[1]; });
ok(pedTop === 25, 'pedestal top tracks height');
await shot('showcase-02-height-lift');
// Assets rest on the pedestal: every non-robot kit puts its feet at local y=0 (ore rims dip slightly by design).
// The robot is a floating engineer: buildRobot()'s lowest vertex is its body, ~2 units above its feet origin
// (Stage adds the ground ring / flight height), so it is excluded here.
const grounded = info.assets.filter(a => a.type !== 'robot');
ok(grounded.every(a => a.bounds.min[1] >= 25 - 0.6), 'no grounded asset sinks noticeably below the pedestal top: ' + grounded.map(a => a.type + ':' + (a.bounds.min[1] - 25).toFixed(2)).join(' '));
const robot = info.assets.find(a => a.type === 'robot');
ok(!!robot && robot.y === 25 && robot.bounds.min[1] >= 25 - 0.05 && robot.bounds.max[1] - robot.bounds.min[1] > 8, 'robot stands on the pedestal: visible bounds ' + (robot ? robot.bounds.min[1].toFixed(2) + '..' + robot.bounds.max[1].toFixed(2) : 'missing'));

console.log('4. camera presets and explicit camera');
for (const view of ['front', 'top', 'side', 'iso']) {
  await api(v => window.showcase.setCamera(v), view);
  const c = (await api(() => window.showcase.info())).camera;
  const expect = { front: [0, 10], top: [0, 88], side: [90, 10], iso: [35, 25] }[view];
  ok(Math.abs(c.yaw - expect[0]) < 1e-6 && Math.abs(c.pitch - expect[1]) < 1e-6, `camera preset ${view}: yaw ${c.yaw}, pitch ${c.pitch}`);
  if (view === 'front' || view === 'top') await shot('showcase-03-' + view);
}
await api(() => window.showcase.setCamera({ yaw: 60, pitch: 15, distance: 140, target: [0, 25, 0] }));
let cam = (await api(() => window.showcase.info())).camera;
ok(Math.abs(cam.distance - 140) < 1e-6 && cam.target[1] === 25, 'explicit camera distance + target applied');
const eyeDist = Math.hypot(cam.eye[0] - cam.target[0], cam.eye[1] - cam.target[1], cam.eye[2] - cam.target[2]);
ok(Math.abs(eyeDist - 140) < 1e-3, 'eye lies on the orbit sphere');
await api(() => window.showcase.setCamera({ eye: [0, 120, 90], target: [0, 0, 0] }));
cam = (await api(() => window.showcase.info())).camera;
ok(cam.eye[0] === 0 && cam.eye[1] === 120 && cam.eye[2] === 90, 'explicit eye position honoured');
ok(Math.abs(Math.hypot(120, 90) - cam.distance) < 1e-6 && cam.pitch > 50 && cam.pitch < 55, 'explicit eye reports the effective orbit values (dist ' + cam.distance.toFixed(1) + ', pitch ' + cam.pitch.toFixed(1) + ')');
await api(() => window.showcase.setCamera('iso'));
cam = (await api(() => window.showcase.info())).camera;
ok(cam.eye[0] !== 0 && cam.yaw === 35 && cam.pitch === 25, 'preset after explicit eye restores an orbit camera');
await api(() => window.showcase.setCamera({ yaw: 0, pitch: 15, distance: 180, target: [0, 8, 0] }));

console.log('5. animation clock');
await api(() => window.showcase.reset({ assets: ['wind', 'smelter', 'robot'], time: 0 }));
const t0 = await api(() => window.showcase.screenshot());
await api(() => window.showcase.setTime(1.5));
const t1 = await api(() => window.showcase.screenshot());
ok(t0 !== t1, 'setTime changes rotor / blade pose');
await shot('showcase-04-time-1.5');
await api(() => window.showcase.setTime(0));
ok(await api(() => window.showcase.screenshot()) === t0, 'returning to t=0 reproduces the exact frame');
await api(() => window.showcase.setConfig({ play: true }));
await page.waitForTimeout(500);
await api(() => window.showcase.setConfig({ play: false }));
info = await api(() => window.showcase.info());
ok(info.elapsed > 0, 'play=true advances the clock: elapsed ' + info.elapsed.toFixed(3));
const frozen = await api(() => window.showcase.screenshot());
await page.waitForTimeout(300);
ok(await api(() => window.showcase.screenshot()) === frozen, 'pausing freezes the frame again');

console.log('6. placement, rotation and projection');
await api(() => window.showcase.reset({ assets: [{ type: 'smelter', x: 0, z: 0 }, { type: 'wind', x: 40, z: 0, rotY: 90 }, { type: 'robot', x: -40, z: 0 }], height: 0, camera: { yaw: 0, pitch: 15, distance: 180, target: [0, 8, 0] }, bloom: false }));
info = await api(() => window.showcase.info());
ok(info.assets[0].x === 0 && info.assets[0].z === 0 && info.assets[1].x === 40 && info.assets[2].x === -40, 'explicit x/z honoured');
ok(info.assets[1].rotY === 90, 'rotY stored');
const p = await api(() => window.showcase.project([0, 12, 0]));
ok(p[0] > 500 && p[0] < 780 && p[1] > 100 && p[1] < 700, 'project() maps the smelter top into the viewport: ' + p.map(n => n.toFixed(0)));
const picked = await api(pt => window.showcase.pick(pt[0], pt[1]), p);
ok(picked === 0, 'pick() returns the smelter under its projected point (got ' + picked + ')');
await shot('showcase-05-explicit');
const noPick = await api(() => window.showcase.pick(2, 2));
ok(noPick === null, 'pick() on empty background returns null');

console.log('7. grades, tints, ores, belt, robot and effects');
await api(() => window.showcase.reset({ assets: [{ type: 'smelter', tier: 1, x: -26, z: 0 }, { type: 'smelter', tier: 2, x: 0, z: 0 }, { type: 'smelter', tier: 3, x: 26, z: 0 }], camera: { yaw: 0, pitch: 18, distance: 120, target: [0, 9, 0] } }));
const tiers = await api(() => window.showcase.screenshot());
await shot('showcase-06-tiers');
const tierInfo = await api(() => window.showcase.info());
ok(tierInfo.assets[0].bounds.max[1] === tierInfo.assets[1].bounds.max[1] && tierInfo.assets.every(a => a.scale === 2), 'smelter grades share the body silhouette (gilded frames sit inside it)');
await api(() => window.showcase.setConfig({ assets: [{ type: 'smelter', x: -26, z: 0 }, { type: 'smelter', x: 0, z: 0 }, { type: 'smelter', x: 26, z: 0 }] }));
ok(tiers !== await api(() => window.showcase.screenshot()), 'smelter tier field swaps in the grade 2/3 frame geometry');
await api(() => window.showcase.reset({ assets: [{ type: 'assembler', tier: 1, x: -52, z: 0 }, { type: 'assembler', tier: 2, x: 0, z: 0 }, { type: 'assembler', tier: 3, x: 52, z: 0 }], camera: { yaw: 20, pitch: 24, distance: 235, target: [0, 8, 0] } }));
const grades = await api(() => window.showcase.info());
ok(grades.assets[2].bounds.max[1] > grades.assets[0].bounds.max[1] + 2, 'assembler grade 3 fins rise above grade 1 (top ' + grades.assets[0].bounds.max[1].toFixed(2) + ' → ' + grades.assets[2].bounds.max[1].toFixed(2) + ')');
await shot('showcase-06b-assembler-tiers');
await api(() => window.showcase.reset({ assets: [{ type: 'lab', tint: 'red', x: -48, z: 0 }, { type: 'lab', tint: 'blue', x: 0, z: 0 }, { type: 'lab', tint: 'green', x: 48, z: 0 }], camera: { yaw: 24, pitch: 24, distance: 215, target: [0, 8, 0] }, time: 0.8 }));
await shot('showcase-06c-lab-tints');
const tinted = await api(() => window.showcase.screenshot());
const labInfo = await api(() => window.showcase.info());
ok(labInfo.assets.every(a => a.type === 'lab' && a.scale === 2) && labInfo.assets[0].bounds.max[1] > 15, 'research station uses the shared lab scale and its full height');
await api(() => window.showcase.setConfig({ assets: [{ type: 'lab', x: -48, z: 0 }, { type: 'lab', x: 0, z: 0 }, { type: 'lab', x: 48, z: 0 }] }));
ok(tinted !== await api(() => window.showcase.screenshot()), 'lab matrix tint changes the rendered frame');
await api(() => window.showcase.reset({ assets: [{ type: 'iron_ore', x: -45, z: 0 }, { type: 'copper_ore', x: -15, z: 0 }, { type: 'titanium_ore', x: 15, z: 0 }, { type: 'water', x: 45, z: 0 }], camera: { yaw: 15, pitch: 28, distance: 150, target: [0, 2, 0] } }));
await shot('showcase-07-ores');
await api(() => window.showcase.reset({ assets: [{ type: 'robot', x: -30, z: 0, pose: { speed: 1, phase: 1.2 } }, { type: 'robot', x: 0, z: 0, pose: { throttle: 0.8, blend: 1 } }, { type: 'belt', x: 30, z: 0, phase: 0.3 }, { type: 'wind', x: 55, z: 0 }], camera: { yaw: 10, pitch: 14, distance: 115, target: [10, 6, 0] }, time: 0.4 }));
await shot('showcase-08-robot-belt-wind');
info = await api(() => window.showcase.info());
ok(info.assets.length === 4 && info.assets[2].type === 'belt', 'robot / belt / wind placed through the public API');

console.log('8. options: hud, grid, pedestal, bloom, background, pixel ratio');
await api(() => window.showcase.reset({ assets: ['relay', 'lab'], hud: true, grid: false, pedestal: false, bloom: false, background: '#331122', pixelRatio: 1.5 }));
info = await api(() => window.showcase.info());
ok(info.config.hud === true && info.renderer.pixelRatio === 1.5, 'hud + pixelRatio applied');
ok(await page.locator('#label').isVisible(), 'HUD label visible when hud=true');
await shot('showcase-09-options');
await api(() => window.showcase.setConfig({ hud: false }));
ok(!(await page.locator('#label').isVisible()), 'HUD label hidden when hud=false');

console.log('9. URL parameters');
await page.goto(BASE + '/showcase.html?asset=miner@0,0&asset=relay@30,0,10&height=8&yaw=25&pitch=20&distance=120&hud=1&bloom=0', { waitUntil: 'load' });
await api(() => window.showcaseReady);
info = await api(() => window.showcase.info());
ok(info.error === null && info.assets.length === 2, 'URL scene placed 2 assets');
ok(info.assets[1].lift === 10 && info.assets[1].y === 18, 'URL lift stacks on URL height (18)');
ok(Math.abs(info.camera.distance - 120) < 1e-6 && Math.abs(info.camera.yaw - 25) < 1e-6 && info.config.bloom === false, 'URL camera + flags applied');
await shot('showcase-10-url');
await page.goto(BASE + '/showcase.html?scene=' + encodeURIComponent(JSON.stringify({ assets: [{ type: 'tower', lift: 4 }], height: 6, camera: { yaw: 0, pitch: 30, distance: 90 } })), { waitUntil: 'load' });
await api(() => window.showcaseReady);
info = await api(() => window.showcase.info());
ok(info.error === null && info.assets.length === 1 && info.assets[0].y === 10, 'scene JSON blob works');
await page.goto(BASE + '/showcase.html?asset=not_a_building', { waitUntil: 'load' });
await api(() => window.showcaseReady);
ok(await api(() => window.showcase.ready === false && /unknown asset/.test(window.showcase.error)), 'bad asset id reports a readable error instead of a blank page');
ok(await page.locator('#label').isVisible(), 'error label visible');
await page.goto(BASE + '/showcase.html?asset=miner@bad,1', { waitUntil: 'load' });
await api(() => window.showcaseReady);
const badNumber = await api(() => window.showcase.error);
ok(/finite number/.test(badNumber) && /miner@bad,1/.test(badNumber), 'bad number reports a readable error: ' + badNumber);

console.log('10. API robustness');
await page.goto(BASE + '/showcase.html', { waitUntil: 'load' });
await api(() => window.showcaseReady);
const errs = await api(() => {
  const out = [];
  const s = window.showcase;
  for (const fn of [
    () => s.setAssets(['bogus']), () => s.setHeight('abc'), () => s.setHeight(NaN), () => s.setTime(Infinity),
    () => s.setCamera('diagonal'), () => s.setCamera({ pitch: 200 }), () => s.setConfig({ bloom: 'maybe' }),
    () => s.setConfig({ assets: 'miner' }), () => s.setAssets('miner'), () => s.setConfig({ background: 'red' }),
  ]) { try { fn(); out.push('no-throw'); } catch (e) { out.push(e instanceof Error ? e.name : 'not-error'); } }
  return out;
});
ok(errs.every(e => e === 'ShowcaseConfigError'), 'invalid API input throws ShowcaseConfigError: ' + errs.join(','));
info = await api(() => window.showcase.info());
ok(info.config.assets.length === 24 && info.error === null, 'failed mutations leave the previous config intact');
const frozenCfg = await api(() => window.showcase.getConfig());
frozenCfg.assets[0].type = 'wind';
ok((await api(() => window.showcase.getConfig())).assets[0].type === 'miner', 'getConfig returns a defensive copy');

console.log('11. isolation: no save data, no PWA on the showcase page');
const storage = await api(() => ({ local: localStorage.length, session: sessionStorage.length, sw: 'serviceWorker' in navigator ? navigator.serviceWorker.controller !== null : false, game: typeof window.__starloom }));
ok(storage.local === 0 && storage.session === 0, 'showcase writes nothing to local/session storage');
ok(storage.sw === false, 'showcase page is not controlled by a service worker');
ok(storage.game === 'undefined', 'game runtime (__starloom) is not loaded on the showcase page');

console.log('12. main game untouched');
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
ok(await api(() => typeof window.__starloom.stage.render === 'function' && !!window.__starloom.state), 'main game boots with its own runtime');
ok(await api(() => typeof window.showcase === 'undefined'), 'showcase API is absent from the main game');
const swState = await api(async () => {
  if (!('serviceWorker' in navigator)) return 'unsupported';
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(() => r(null), 8000))]);
  return reg ? (reg.active ? 'active' : 'installing') : 'timeout';
});
console.log('  (service worker on main page: ' + swState + ')');
const swJs = fs.readFileSync('dist/web/sw.js', 'utf8');
ok(!/showcase-[^"']+\.(js|css)/.test(swJs) && !/url:"showcase\.html"/.test(swJs), 'service worker precache excludes showcase.html and its chunks');
ok(/showcase\\\.html/.test(swJs), 'service worker navigation fallback denies showcase.html');
// With the main game's service worker active and controlling this origin, navigating to showcase.html
// must still land on the real showcase page (not the cached game shell).
await api(() => navigator.serviceWorker.ready.then(() => true));
await page.goto(BASE + '/showcase.html?hud=1', { waitUntil: 'load' });
await api(() => window.showcaseReady);
info = await api(() => window.showcase.info());
ok(info.error === null && info.config.hud === true && (await api(() => typeof window.__starloom === 'undefined')), 'showcase.html still loads as itself after the main page registered its service worker');
const swController = await api(() => 'serviceWorker' in navigator && navigator.serviceWorker.controller !== null);
console.log('  (showcase navigation controlled by SW after main page: ' + swController + ')');
const showcaseHtml = fs.readFileSync('dist/web/showcase.html', 'utf8');
ok(!/rel="manifest"/.test(showcaseHtml) && !/registerSW/.test(showcaseHtml) && !/vite-plugin-pwa/.test(showcaseHtml), 'showcase.html carries no manifest / SW registration');
ok(!fs.readFileSync('index.html', 'utf8').includes('showcase'), 'index.html has no link to the showcase');

console.log('13. resize + cleanup');
await page.goto(BASE + '/showcase.html', { waitUntil: 'load' });
await api(() => window.showcaseReady);
await page.setViewportSize({ width: 800, height: 600 });
await page.waitForFunction(() => window.showcase.info().size[0] === 800 && window.showcase.info().size[1] === 600, null, { timeout: 5000 }).catch(() => {});
info = await api(() => window.showcase.info());
ok(info.size[0] === 800 && info.size[1] === 600, 'canvas follows viewport resize (got ' + info.size.join('x') + ')');
const before = info.camera.distance;
await api(() => window.showcase.reset({ assets: ['miner'], camera: { distance: 60 } }));
await page.setViewportSize({ width: 1000, height: 500 });
await page.waitForFunction(() => window.showcase.info().size[0] === 1000 && window.showcase.info().size[1] === 500, null, { timeout: 5000 }).catch(() => {});
info = await api(() => window.showcase.info());
ok(info.size[0] === 1000 && info.size[1] === 500 && info.camera.distance === 60, 'pinned camera distance survives resize (got ' + info.size.join('x') + ', dist ' + info.camera.distance + ')');
ok(before !== 60, 'auto distance differs from pinned (sanity)');
const disposed = await api(() => { try { window.showcase.dispose(); window.showcase.render(); return window.showcase.ready === false; } catch (e) { return String(e); } });
ok(disposed === true, 'dispose() is safe and stops rendering');

// Malformed URL input is reported to the user (label + console.error); only those two deliberate errors are tolerated.
const realErrors = errors.filter(e => !/favicon/.test(e) && !/\[showcase\] ShowcaseConfigError: (assets\[0\]\.type: unknown asset "not_a_building"|asset "miner@bad,1" x must be a finite number)/.test(e));
ok(errors.length === 2 && realErrors.length === 0, 'only the two deliberate bad-URL errors reached the console' + (realErrors.length ? ': ' + realErrors.slice(0, 4).join(' | ') : ''));

await browser.close();
srv.close();
console.log(`\nshowcase e2e: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
