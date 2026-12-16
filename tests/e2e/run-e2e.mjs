// End-to-end acceptance test for Starloom (built web bundle) on a mobile viewport.
// Usage: node tests/e2e/run-e2e.mjs   (expects dist/web to exist; set CHROMIUM_PATH to a Chromium executable)
import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import fs from 'node:fs';

const ART = path.resolve('tests/e2e/artifacts'); fs.mkdirSync(ART, { recursive: true });
let passed = 0, failed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ok ' + msg); } else { failed++; console.log('  FAIL ' + msg); } };

const srv = await startServer(path.resolve('dist/web'), 4174);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN', acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
page.on('dialog', d => d.accept());
const URL = 'http://127.0.0.1:4174/';
const shot = (n) => page.screenshot({ path: path.join(ART, n + '.png') });

console.log('1. load');
await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
await page.waitForTimeout(800);
ok(await page.locator('.sheet h2').innerText().then(t => t.includes('玩法帮助')), 'first run help sheet shown');
await shot('e01-first-run');
await page.click('[data-action="close-panel"]');
await page.waitForTimeout(500);
ok((await page.locator('#buildbar .bb').count()) >= 5, 'build bar rendered');
ok(await page.evaluate(() => window.__starloom.stage.mode === 'planet'), 'planet mode active');
const gl = await page.evaluate(() => !!window.__starloom.stage.renderer.getContext());
ok(gl, 'WebGL context alive');

const setCam = async (dist, pitch) => { await page.evaluate(([d, p]) => { const o = window.__starloom.stage.orbit; o.dist = d; if (p) o.pitch = p; o.yawV = 0; o.pitchV = 0; }, [dist, pitch]); await page.waitForTimeout(350); };
const pos = (x, y) => page.evaluate(([x, y]) => window.__starloom.stage.projectDir(x, y, 0), [x, y]);
const clickTile = async (x, y) => { const p = await pos(x, y); await page.mouse.click(p.px, p.py); await page.waitForTimeout(200); };
const pickBuild = async (id) => { await page.click('[data-action="build-button"][data-id="' + id + '"]'); await page.waitForTimeout(120); };
const tileList = () => page.evaluate(() => Object.values(window.__starloom.state.tiles).map(t => t.type + '@' + t.x + ',' + t.y + (t.dir !== undefined ? ':' + t.dir : '')));
await setCam(640, 0.42);

console.log('2. build a factory by tapping');
await pickBuild('wind'); await clickTile(26, 19);
await pickBuild('miner'); await clickTile(17, 20);
await pickBuild('smelter'); await clickTile(18, 20);
let tl = await tileList();
ok(tl.includes('wind@26,19') && tl.includes('miner@17,20') && tl.includes('smelter@18,20'), 'wind/miner/smelter placed: ' + tl.join(' '));
ok(await page.evaluate(() => { const m = window.__starloom.state._map; return !!m.res[20 * 44 + 17]; }), 'tile 17,20 is an ore tile in the sim map (terrain mirror consistent)');
await shot('e02-building');
await clickTile(18, 20); await page.click('[data-action="cancel-build"]'); await page.waitForTimeout(200); await clickTile(18, 20);
ok(await page.locator('#inspector .ins-card').count() === 1, 'inspector opens for smelter');
ok((await page.locator('#inspector').innerText()).includes('电弧熔炉'), 'inspector shows building name');
await shot('e03-inspector');
await page.click('[data-action="close-inspector"]');

console.log('3. drag to paint belts');
await pickBuild('belt');
let p = await pos(19, 20);
await page.mouse.move(p.px, p.py); await page.mouse.down();
for (const [x, y] of [[19,20],[20,20],[21,20],[22,20],[23,20],[24,20],[24,19]]) { p = await pos(x, y); await page.mouse.move(p.px, p.py, { steps: 3 }); await page.waitForTimeout(90); }
await page.mouse.up(); await page.waitForTimeout(300);
tl = await tileList();
ok(['19,20','20,20','21,20','22,20','23,20'].every(k => tl.some(t => t.startsWith('belt@' + k + ':1'))), 'belt row eastward dir=1');
ok(tl.includes('belt@24,20:0') && tl.includes('belt@24,19:0'), 'belt turns north (dir=0) into the depot column: ' + tl.filter(t => t.startsWith('belt@24')).join(' '));
await shot('e04-belts');
await page.click('[data-action="cancel-build"]');
await page.waitForTimeout(4500);
const prod = await page.evaluate(() => ({ ingot: window.__starloom.state.inv.iron_ingot, delivered: window.__starloom.state.stats.delivered, t: window.__starloom.state.time }));
ok(prod.delivered > 0, 'items delivered to depot: ' + JSON.stringify(prod));
await shot('e05-producing');

console.log('4. rotate the planet by dragging + pinch-zoom');
const before = await page.evaluate(() => ({ yaw: window.__starloom.stage.orbit.yaw, dist: window.__starloom.stage.orbit.dist }));
await page.mouse.move(120, 380); await page.mouse.down(); await page.mouse.move(220, 420, { steps: 6 }); await page.mouse.up();
await page.waitForTimeout(200);
const after = await page.evaluate(() => ({ yaw: window.__starloom.stage.orbit.yaw, pitch: window.__starloom.stage.orbit.pitch }));
ok(Math.abs(after.yaw - before.yaw) > 0.05, 'orbit drag rotates camera (yaw ' + before.yaw.toFixed(2) + ' → ' + after.yaw.toFixed(2) + ')');
await page.evaluate(() => { window.__starloom.stage.orbit.yawV = 0; window.__starloom.stage.orbit.pitchV = 0; });
// pinch via wheel (zoom) and reset
await page.mouse.wheel(0, -480); await page.waitForTimeout(200);
const zd = await page.evaluate(() => window.__starloom.stage.orbit.dist);
ok(zd < before.dist, 'zoom-in reduces camera distance (' + before.dist.toFixed(0) + ' → ' + zd.toFixed(0) + ')');
await setCam(640, 0.42);

console.log('5. tech tree research');
await page.click('#topbar [data-action="panel"][data-panel="tech"]'); await page.waitForTimeout(300);
ok(await page.locator('.tech-card').count() >= 8, 'tech cards listed');
await shot('e06-tech');
// scroll the tech list to the bottom and ensure periodic HUD refresh does not reset it
await page.evaluate(() => { const b = document.querySelector('.sheet-body'); b.scrollTop = b.scrollHeight; });
await page.waitForTimeout(700);
const keptScroll = await page.evaluate(() => { const b = document.querySelector('.sheet-body'); return b.scrollTop > 50 && Math.abs(b.scrollTop - (b.scrollHeight - b.clientHeight)) < 60; });
ok(keptScroll, 'tech list scroll position is preserved across HUD refreshes');
await page.evaluate(() => { document.querySelector('.sheet-body').scrollTop = 0; });
const beforeInv = await page.evaluate(() => window.__starloom.state.inv.iron_ingot);
await page.click('.tech-card [data-action="research"][data-id="assembly"]'); await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__starloom.state.active?.id === 'assembly'), 'research started');
ok(await page.evaluate((b) => window.__starloom.state.inv.iron_ingot < b, beforeInv), 'research cost deducted');
await page.click('[data-action="close-panel"]'); await page.waitForTimeout(200);
await page.waitForFunction(() => window.__starloom.state.done.includes('assembly'), null, { timeout: 20000 });
ok(true, 'research completes over time and unlocks assembler');
await page.waitForTimeout(700);
ok(await page.evaluate(() => !document.querySelector('.bb[data-id="assembler"]').classList.contains('locked')), 'assembler unlocked in build bar');

console.log('6. auto-save survives reload');
await page.waitForTimeout(4200);
const loadedTiles = await page.evaluate(() => Object.keys(window.__starloom.state.tiles).length);
const savedLS = await page.evaluate(() => !!localStorage.getItem('starloom.save'));
ok(savedLS, 'autosave written to localStorage');
await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
await page.waitForTimeout(800);
const afterReload = await page.evaluate(() => ({ n: Object.keys(window.__starloom.state.tiles).length, done: window.__starloom.state.done, active: !!window.__starloom.state.active, panel: window.__starloom.ui.panel }));
ok(afterReload.n === loadedTiles && afterReload.n >= 10, 'tiles restored after reload (' + afterReload.n + ')');
ok(afterReload.done.includes('assembly'), 'research kept after reload');
if (afterReload.panel) await page.click('[data-action="close-panel"]');

console.log('7. export / import');
await page.click('#topbar [data-action="panel"][data-panel="menu"]'); await page.waitForTimeout(250);
await page.click('[data-panel="save"]'); await page.waitForTimeout(250);
await shot('e07-save-panel');
const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('[data-action="export-file"]')]);
const dlPath = await download.path();
const exported = fs.readFileSync(dlPath, 'utf8');
const envJson = JSON.parse(exported);
ok(envJson.format === 'starloom-save' && envJson.version === 1 && envJson.game.tiles, 'exported file is a valid envelope (' + download.suggestedFilename() + ', ' + exported.length + ' bytes)');
ok(envJson.game._map === undefined, 'map cache not in export');
// mutate export: add a tile to prove import replaces state
const injected = JSON.parse(exported);
injected.game.tiles['23,20'] = { type: 'wind', x: 23, y: 20 };
injected.game.seed = 424242;
const beforeSeed = await page.evaluate(() => window.__starloom.state.seed);
await page.fill('#import-text', JSON.stringify(injected));
await page.click('[data-action="import-text"]');
await page.waitForTimeout(800);
const imported = await page.evaluate(() => ({ seed: window.__starloom.state.seed, tile: window.__starloom.state.tiles['23,20']?.type, panel: window.__starloom.ui.panel }));
ok(imported.seed === 424242 && imported.tile === 'wind', 'import applied: ' + JSON.stringify(imported));
// invalid import must be rejected and not change state
await page.click('#topbar [data-action="panel"][data-panel="menu"]'); await page.waitForTimeout(200);
await page.click('[data-panel="save"]'); await page.waitForTimeout(200);
await page.fill('#import-text', '{"format":"starloom-save","version":1,"nope":true}');
await page.click('[data-action="import-text"]'); await page.waitForTimeout(400);
ok(await page.evaluate(() => window.__starloom.state.seed === 424242), 'invalid import rejected, state unchanged');
await page.click('[data-action="close-panel"]'); await page.waitForTimeout(200);

console.log('8. Dyson sphere view');
await page.evaluate(() => { const s = window.__starloom; s.state.dyson.sails = 64; s.setDyson(true); });
await page.waitForTimeout(800);
ok(await page.evaluate(() => window.__starloom.stage.mode === 'dyson'), 'dyson view active');
ok(await page.locator('#dyson-exit').isVisible(), 'dyson view has a visible return-to-planet button');
await shot('e08-dyson64');
await page.evaluate(() => { const s = window.__starloom; s.state.dyson.sails = 100; s.state.flags.victory = true; });
await page.waitForTimeout(600);
await shot('e09-dyson100');
await page.evaluate(() => { window.__starloom.setDyson(false); });
await page.waitForTimeout(300);
await shot('e09b-dyson100');
await page.evaluate(() => { window.__starloom.setDyson(true); });
await page.waitForTimeout(300);
await page.click('#dyson-exit');
await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__starloom.stage.mode === 'planet'), 'return button leaves the dyson view');

console.log('9. landscape layout screenshot');
await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(600);
await shot('e10-landscape');
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400);

console.log('10. console errors');
ok(errors.length === 0, 'no console errors / page errors' + (errors.length ? ': ' + errors.slice(0, 6).join(' || ') : ''));

await browser.close(); srv.close();
console.log('\nE2E RESULT: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
