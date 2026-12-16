// End-to-end acceptance test for Starloom v2 (whole-sphere planet, third-person engineer robot).
// Usage: node tests/e2e/run-e2e.mjs   (expects dist/web; set CHROMIUM_PATH)
import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import fs from 'node:fs';

const ART = path.resolve('tests/e2e/artifacts'); fs.mkdirSync(ART, { recursive: true });
let passed = 0, failed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ok ' + msg); } else { failed++; console.log('  FAIL ' + msg); } };

const srv = await startServer(path.resolve('dist/web'), 4174);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
// NOTE: deviceScaleFactor 1 — headless Chromium uses SwiftShader software GL (fill-rate bound); real phones use the GPU.
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'zh-CN', acceptDownloads: true, screen: { width: 844, height: 390 } });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message + '\n' + (e.stack || '').split('\n').slice(0, 4).join('\n')));
page.on('dialog', d => d.accept());
const URL = 'http://127.0.0.1:4174/';
const shot = (n) => page.screenshot({ path: path.join(ART, n + '.png') });
const bot = () => page.evaluate(() => ({ ...window.__starloom.bot }));
const cam = () => page.evaluate(() => ({ yaw: window.__starloom.stage.cam.yaw, pitch: window.__starloom.stage.cam.pitch, dist: window.__starloom.stage.cam.dist }));
// place the robot exactly at a tile (teleport) — used to set up factory layouts quickly
const teleport = (x, y) => page.evaluate(([x, y]) => { window.__starloom.stage.setBot(x + 0.5, y); }, [x, y]);
const pos = (x, y) => page.evaluate(([x, y]) => window.__starloom.stage.projectDir(x, y, 0), [x, y]);
const clickTile = async (x, y) => { const p = await pos(x, y); await page.mouse.click(p.px, p.py); await page.waitForTimeout(220); };
const pickBuild = async (id) => { await page.click('[data-action="build-button"][data-id="' + id + '"]'); await page.waitForTimeout(140); };
const tileList = () => page.evaluate(() => Object.values(window.__starloom.state.tiles).map(t => t.type + '@' + t.x + ',' + t.y + (t.dir !== undefined ? ':' + t.dir : '')));

console.log('1. load');
await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
await page.waitForTimeout(1000);
ok((await page.locator('.sheet h2').innerText()).includes('玩法帮助'), 'first-run help sheet shown');
await shot('v2-01-first-run');
await page.click('[data-action="close-panel"]');
await page.waitForTimeout(700);
ok(await page.evaluate(() => !!window.__starloom.stage.botModel), 'third-person robot model exists');
ok(await page.locator('#joy').isVisible(), 'virtual joystick visible');
ok(await page.evaluate(() => window.__starloom.stage.mode === 'planet' && window.__starloom.stage.quality === 'high'), 'planet mode + high quality');
ok(await page.evaluate(() => !!window.__starloom.stage.renderer.getContext()), 'WebGL context alive');
ok(await page.evaluate(() => !!window.__starloom.stage.composer), 'post-processing composer active (bloom)');
ok(await page.evaluate(() => (window.__starloom.stage.oreMeshes || []).length >= 4), '3D ore models instanced (near hi-detail + far LOD + glints): ' + await page.evaluate(() => (window.__starloom.stage.oreMeshes || []).length) + ' meshes');
const b0 = await bot();
ok(Math.abs(b0.x - 24.5) < 0.01, 'robot starts near the depot: ' + JSON.stringify(b0));
await shot('v2-02-start');
await page.evaluate(() => window.__starloom.stage.setQuality('low')); // software WebGL in headless: skip bloom for the rest of the test
await page.waitForTimeout(300);

console.log('2. third-person movement: keyboard + joystick');
let p = await bot();
await page.waitForTimeout(300);
await page.keyboard.down('KeyW');
await page.waitForFunction((y0) => window.__starloom.bot.y < y0 - 0.3, p.y, { timeout: 30000 }).catch(() => {});
await page.keyboard.up('KeyW'); await page.waitForTimeout(250);
let q = await bot();
ok(q.y < p.y - 0.3, 'W walks forward (screen up): y ' + p.y.toFixed(2) + ' → ' + q.y.toFixed(2));
const box = await page.locator('#joy').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down();
await page.mouse.move(box.x + box.width / 2 + 44, box.y + box.height / 2, { steps: 3 });
const jStart = await bot();
await page.waitForFunction((x0) => window.__starloom.bot.x > x0, jStart.x + 0.25, { timeout: 30000 }).catch(() => {});
await page.waitForTimeout(200);
const during = await page.evaluate(() => ({ active: window.__starloom.joystick.value.active, moving: window.__starloom.stage.botMoving }));
await shot('v2-03-joystick');
await page.mouse.up(); await page.waitForTimeout(150);
q = await bot();
ok(during.active && during.moving, 'joystick drives the robot: ' + JSON.stringify(during));
ok(q.x > jStart.x + 0.1, 'joystick right moves robot east: x ' + jStart.x.toFixed(2) + ' → ' + q.x.toFixed(2));
ok(!(await page.evaluate(() => window.__starloom.joystick.value.active)), 'joystick releases to neutral');
await shot('v2-04-walked');

console.log('3. camera orbit (drag right = world follows finger to the right) + zoom');
const c0 = await cam();
await page.mouse.move(520, 150); await page.mouse.down(); await page.mouse.move(640, 150, { steps: 6 }); await page.mouse.up();
await page.waitForTimeout(500);
const c1 = await cam();
ok(c1.yaw < c0.yaw - 0.1, 'drag right grabs the world to the right (camera yaw decreases): ' + c0.yaw.toFixed(2) + ' → ' + c1.yaw.toFixed(2));
await shot('v2-05-camera');
await page.mouse.move(520, 150); await page.mouse.wheel(0, -600); await page.waitForTimeout(500);
const c2 = await cam();
ok(c2.dist < c1.dist, 'wheel zoom in: ' + c1.dist.toFixed(0) + ' → ' + c2.dist.toFixed(0));
// reset camera looking north
await page.evaluate(() => { const s = window.__starloom.stage; s.cam.yaw = 0; s.cam.pitch = 0.42; s.cam.dist = 150; s.cam.yawV = 0; s.cam.pitchV = 0; });
await page.waitForTimeout(500);

console.log('4. build factory with tap placement (teleport to view each area)');
// camera helper: face a tile from the south, top-down-ish so many tiles are comfortably on screen
const lookAtTile = async (x, y, dist = 260, pitch = 0.9) => {
  await page.evaluate(([x, y, dist, pitch]) => { const s = window.__starloom.stage; s.setBot(x + 0.5, y + 0.2); s.cam.yaw = 0; s.cam.pitch = pitch; s.cam.dist = dist; s.cam.yawV = 0; s.cam.pitchV = 0; }, [x, y, dist, pitch]);
  await page.waitForTimeout(500);
};
await lookAtTile(21, 19.5, 300, 1.0);
console.log('  dbg before build:', (await tileList()).join(' '), JSON.stringify(await pos(17, 20)), JSON.stringify(await pos(26, 19)));
await pickBuild('wind'); await clickTile(26, 19);
await pickBuild('miner'); await clickTile(17, 20);
console.log('  dbg after build:', (await tileList()).join(' '), 'buildMode=', await page.evaluate(() => window.__starloom.buildMode), 'after toast=', (await page.locator('#toast').innerText()));
await pickBuild('smelter'); await clickTile(18, 20);
let tl = await tileList();
ok(tl.includes('wind@26,19') && tl.includes('miner@17,20') && tl.includes('smelter@18,20'), 'tap-placed wind/miner/smelter: ' + tl.join(' '));
await shot('v2-06-factory');
await page.click('[data-action="cancel-build"]'); await page.waitForTimeout(200);
await clickTile(18, 20);
ok(await page.locator('#inspector .ins-card').count() === 1, 'inspector opens for smelter');
ok((await page.locator('#inspector').innerText()).includes('电弧熔炉'), 'inspector shows building name');
await shot('v2-07-inspector');
await page.click('[data-action="close-inspector"]'); await page.waitForTimeout(300);

console.log('5. belt painting + production');
await pickBuild('belt');
p = await pos(19, 20);
await page.mouse.move(p.px, p.py); await page.mouse.down();
for (const [x, y] of [[19,20],[20,20],[21,20],[22,20],[23,20],[24,20],[24,19]]) { p = await pos(x, y); await page.mouse.move(p.px, p.py, { steps: 3 }); await page.waitForTimeout(90); }
await page.mouse.up(); await page.waitForTimeout(300);
tl = await tileList();
ok(['19,20','20,20','21,20','22,20','23,20'].every(k => tl.some(t => t.startsWith('belt@' + k + ':1'))), 'belt row eastward dir=1');
ok(tl.includes('belt@24,20:0') && tl.includes('belt@24,19:0'), 'belt turns north into the depot column');
await shot('v2-08-belts');
await page.click('[data-action="cancel-build"]');
await page.waitForFunction(() => window.__starloom.state.stats.delivered > 0, null, { timeout: 60000 }).catch(() => {});
const prod = await page.evaluate(() => ({ ingot: window.__starloom.state.inv.iron_ingot, delivered: window.__starloom.state.stats.delivered, t: window.__starloom.state.time, power: window.__starloom.stage.quality }));
ok(prod.delivered > 0, 'items delivered to depot and inventory grows: ' + JSON.stringify(prod));
await shot('v2-09-producing');

console.log('6. auto-place mode: robot walks and drops belts');
await teleport(28, 21); await page.waitForTimeout(200);
await pickBuild('belt'); await page.click('[data-action="auto-place"]'); await page.waitForTimeout(200);
const beforeAP = await bot();
await page.waitForTimeout(250);
await page.keyboard.down('KeyD');
await page.waitForFunction((x0) => window.__starloom.bot.x > x0 + 0.5, beforeAP.x, { timeout: 30000 }).catch(() => {});
await page.keyboard.up('KeyD'); await page.waitForTimeout(450);
const afterAP = await bot();
const apTiles = await tileList();
ok(afterAP.x > beforeAP.x + 0.35, 'robot walked east in auto-place: x ' + beforeAP.x.toFixed(2) + ' → ' + afterAP.x.toFixed(2));
ok(await page.evaluate(() => window.__starloom.stage.oreGroups.length === 4), 'ore LOD groups present (4 ore types)');
ok(apTiles.some(t => t.startsWith('belt@28,21') || t.startsWith('belt@29,21')), 'auto-place laid belts along the path: ' + apTiles.filter(t => /^belt@(28|29|30),21/.test(t)).join(' '));
await shot('v2-10-autoplace');
await page.click('[data-action="auto-place"]'); await page.click('[data-action="cancel-build"]'); await page.waitForTimeout(200);

console.log('7. research');
await page.click('#topbar [data-action="panel"][data-panel="tech"]'); await page.waitForTimeout(300);
ok(await page.locator('.tech-card').count() >= 8, 'tech cards listed');
await page.evaluate(() => { const b = document.querySelector('.sheet-body'); b.scrollTop = b.scrollHeight; });
await page.waitForTimeout(600);
const keptScroll = await page.evaluate(() => { const b = document.querySelector('.sheet-body'); return b.scrollTop > 50 && Math.abs(b.scrollTop - (b.scrollHeight - b.clientHeight)) < 60; });
ok(keptScroll, 'tech list scroll preserved across periodic refresh');
await page.evaluate(() => { document.querySelector('.sheet-body').scrollTop = 0; });
await shot('v2-11-tech');
await page.click('.tech-card [data-action="research"][data-id="assembly"]'); await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__starloom.state.active?.id === 'assembly'), 'research started');
await page.click('[data-action="close-panel"]'); await page.waitForTimeout(200);
await page.waitForFunction(() => window.__starloom.state.done.includes('assembly'), null, { timeout: 120000 });
await page.waitForTimeout(700);
ok(await page.evaluate(() => !document.querySelector('.bb[data-id="assembler"]').classList.contains('locked')), 'assembler unlocked in build bar');

console.log('8. autosave, reload, bot position persists');
await page.waitForTimeout(4200);
const tilesBefore = await page.evaluate(() => Object.keys(window.__starloom.state.tiles).length);
ok(await page.evaluate(() => !!localStorage.getItem('starloom.save')), 'autosave written');
const botBefore = await bot();
await page.reload({ waitUntil: 'load' });
await page.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
await page.waitForTimeout(1200);
const afterReload = await page.evaluate(() => ({ n: Object.keys(window.__starloom.state.tiles).length, done: window.__starloom.state.done, panel: window.__starloom.ui.panel, bot: { ...window.__starloom.bot } }));
ok(afterReload.n === tilesBefore && afterReload.n >= 12, 'tiles restored after reload (' + afterReload.n + ')');
ok(afterReload.done.includes('assembly'), 'research kept');
ok(Math.abs(afterReload.bot.x - botBefore.x) < 0.2, 'robot position restored after reload: ' + afterReload.bot.x.toFixed(2));
if (afterReload.panel) await page.click('[data-action="close-panel"]');
await page.waitForTimeout(500);

console.log('9. export / import');
await page.click('#topbar [data-action="panel"][data-panel="menu"]'); await page.waitForTimeout(250);
await page.click('[data-panel="save"]'); await page.waitForTimeout(250);
const [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.click('[data-action="export-file"]')]);
const exported = fs.readFileSync(await download.path(), 'utf8');
const envJson = JSON.parse(exported);
ok(envJson.format === 'starloom-save' && envJson.version === 1 && envJson.game.tiles, 'exported envelope valid (' + exported.length + ' bytes)');
ok(envJson.view && typeof envJson.view.bx === 'number', 'export contains robot + camera view');
const injected = JSON.parse(exported); injected.game.seed = 424242; injected.game.tiles['23,20'] = { type: 'wind', x: 23, y: 20 };
await page.fill('#import-text', JSON.stringify(injected)); await page.click('[data-action="import-text"]'); await page.waitForTimeout(800);
ok(await page.evaluate(() => window.__starloom.state.seed === 424242), 'import applied seed');
await page.click('#topbar [data-action="panel"][data-panel="menu"]'); await page.waitForTimeout(200);
await page.click('[data-panel="save"]'); await page.waitForTimeout(200);
await page.fill('#import-text', '{"format":"starloom-save","version":1,"nope":true}'); await page.click('[data-action="import-text"]'); await page.waitForTimeout(400);
ok(await page.evaluate(() => window.__starloom.state.seed === 424242), 'invalid import rejected, state unchanged');
await page.click('[data-action="close-panel"]'); await page.waitForTimeout(200);

console.log('10. Dyson view + return');
await page.evaluate(() => { const s = window.__starloom; s.state.dyson.sails = 72; s.setDyson(true); });
await page.waitForTimeout(1200);
ok(await page.evaluate(() => window.__starloom.stage.mode === 'dyson'), 'dyson view active');
ok(await page.locator('#dyson-exit').isVisible(), 'dyson view return button visible');
await shot('v2-12-dyson');
await page.click('#dyson-exit'); await page.waitForTimeout(400);
ok(await page.evaluate(() => window.__starloom.stage.mode === 'planet'), 'returned to third-person planet');
await shot('v2-13-back');

console.log('11. portrait phone shows the rotate-to-landscape hint');
{
  const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'zh-CN' });
  const pp = await pctx.newPage();
  await pp.goto(URL, { waitUntil: 'load' });
  await pp.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
  await pp.waitForTimeout(800);
  ok(await pp.locator('#rotate-hint').isVisible(), 'portrait shows 请横屏游玩 overlay');
  await pp.screenshot({ path: path.join(ART, 'v2-15-portrait-hint.png') });
  await pctx.close();
}

console.log('12. console errors');
ok(errors.length === 0, 'no console/page errors' + (errors.length ? ': ' + errors.slice(0, 8).join(' || ') : ''));

await browser.close(); srv.close();
console.log('\nE2E RESULT: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);