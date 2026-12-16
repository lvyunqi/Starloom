import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
const srv = await startServer(path.resolve('dist/web'), 4185);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN', screen: { width: 844, height: 390 } });
const page = await ctx.newPage();
const logs = []; page.on('console', m => { if (m.type() === 'error') logs.push('[err] ' + m.text().slice(0, 200)); }); page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
await page.goto('http://127.0.0.1:4185/', { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
await page.waitForTimeout(800);
if (await page.locator('[data-action="close-panel"]').count()) await page.click('[data-action="close-panel"]');
await page.evaluate(() => window.__starloom.stage.setQuality('low'));
await page.waitForTimeout(400);
// unlock everything + tons of resources via direct state mutation
const ids = await page.evaluate(() => Object.keys(window.__starloom.state.inv));
await page.evaluate(() => {
  const s = window.__starloom.state;
  s.done = ['assembly','matrix_lab','energy_matrix','structure_matrix','silicon','info_matrix','dyson_theory','sail_boost'];
  const inv = s.inv; for (const k of Object.keys(inv)) inv[k] = 9999;
  for (const k of ['solar_sail','blue_matrix','red_matrix','yellow_matrix','purple_matrix','graphite','silicon','glass','steel','magnet','copper_ingot','gear','coil','circuit','coal','stone','iron_ore','copper_ore']) inv[k] = 9999;
  window.__starloom.refreshUI();
});
await page.waitForTimeout(400);
const place = async (id, x, y, dir) => {
  await page.evaluate(([x, y]) => { const s = window.__starloom.stage; s.setBot(x + 0.5, y + 0.2); s.cam.yaw = 0; s.cam.pitch = 1.0; s.cam.dist = 300; s.cam.yawV = 0; s.cam.pitchV = 0; }, [x, y]);
  await page.waitForTimeout(350);
  await page.click('[data-action="build-button"][data-id="' + id + '"]');
  await page.waitForTimeout(200);
  if (dir !== undefined) { await page.click('[data-action="dir-button"][data-id="' + dir + '"]').catch(() => {}); await page.waitForTimeout(80); }
  const p = await page.evaluate(([x, y]) => window.__starloom.stage.projectDir(x, y, 0), [x, y]);
  await page.mouse.click(p.px, p.py); await page.waitForTimeout(300);
  await page.click('[data-action="cancel-build"]').catch(() => {});
  await page.waitForTimeout(100);
};
// museum row across the equator
await place('miner', 15, 21);
await place('smelter', 18, 21);
await place('assembler', 21, 21);
await place('lab', 24, 21);
await place('wind', 27, 21);
await place('solar', 30, 21);
await place('depot', 33, 21);
await place('ejector', 36, 21);
await place('belt', 16, 21, 1); await place('belt', 17, 21, 1); await place('belt', 19, 21, 1); await place('belt', 20, 21, 1); await place('belt', 19, 22, 1); await place('belt', 20, 22, 1); await place('belt', 21, 22, 1); await place('belt', 22, 22, 1);
const tl = await page.evaluate(() => Object.values(window.__starloom.state.tiles).map(t => t.type + '@' + t.x + ',' + t.y));
console.log('tiles:', tl.join(' '));
// overview close-ish
const view = async (x, y, dist, pitch, yaw, name) => {
  await page.evaluate(([x, y, dist, pitch, yaw]) => { const s = window.__starloom.stage; s.setBot(x, y + 1.35); s.cam.yaw = yaw; s.cam.pitch = pitch; s.cam.dist = dist; s.cam.yawV = 0; s.cam.pitchV = 0; }, [x, y, dist, pitch, yaw]);
  await page.waitForTimeout(1100);
  await page.screenshot({ path: 'tests/e2e/artifacts/' + name });
};
await view(24, 20.3, 150, 0.72, 0.0, 'gallery-01-row.png');
await view(15, 21, 34, 0.38, -0.5, 'gallery-02a-miner.png');
await view(18, 21, 34, 0.36, -0.7, 'gallery-02b-smelter.png');
await view(21, 21, 34, 0.36, -0.7, 'gallery-03a-assembler.png');
await view(24, 21, 36, 0.36, -0.7, 'gallery-03b-lab.png');
await view(27, 21, 58, 0.34, -0.6, 'gallery-04a-wind.png');
await view(30, 21, 34, 0.36, -0.7, 'gallery-04b-solar.png');
await view(33, 21, 36, 0.36, -0.7, 'gallery-05a-depot.png');
await view(36, 21, 44, 0.36, -0.7, 'gallery-05b-ejector.png');
await view(20.5, 22, 46, 0.5, 0.45, 'gallery-06-belts.png');
await page.evaluate(() => { const s = window.__starloom.stage; s.setBot(18.2, 22.7); s.cam.yaw = 0.15; s.cam.pitch = 0.55; s.cam.dist = 40; s.cam.yawV = 0; s.cam.pitchV = 0; });
await page.waitForTimeout(1300);
await page.screenshot({ path: 'tests/e2e/artifacts/gallery-07-ports.png' });
console.log('port meshes', await page.evaluate(() => window.__starloom.stage.portMeshes.map(m => m.count)));
console.log('logs', logs.slice(0, 6).join(' | '));
await browser.close(); srv.close();