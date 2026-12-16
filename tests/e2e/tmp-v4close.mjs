import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
const srv = await startServer(path.resolve('dist/web'), 4202);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'zh-CN', screen: { width: 844, height: 390 } });
const page = await ctx.newPage();
await page.goto('http://127.0.0.1:4202/', { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
await page.waitForTimeout(1000);
if (await page.locator('[data-action="close-panel"]').count()) await page.click('[data-action="close-panel"]');
await page.evaluate(() => window.__starloom.stage.setQuality('low'));
await page.evaluate(() => { const s = window.__starloom.state; s.done = ['assembly','matrix_lab','energy_matrix','structure_matrix','silicon','info_matrix','dyson_theory','sail_boost']; for (const k of Object.keys(s.inv)) s.inv[k] = 999; window.__starloom.refreshUI(); });
// place via internal window helper using stage.projectDir
const place = async (id, x, y) => {
  await page.click('[data-action="build-button"][data-id="' + id + '"]'); await page.waitForTimeout(100);
  const p = await page.evaluate(([x, y]) => window.__starloom.stage.projectDir(x, y, 0), [x, y]);
  await page.mouse.click(p.px, p.py); await page.waitForTimeout(180);
  await page.click('[data-action="cancel-build"]').catch(() => {});
};
// camera: face south, so north is up the screen. Place smelter at (18,21); belts on its west (17,21 eastward) and east (19,21 eastward).
await page.evaluate(() => { const s = window.__starloom.stage; s.setBot(18.5, 24); s.cam.yaw = 0; s.cam.pitch = 0.9; s.cam.dist = 300; });
await page.waitForTimeout(600);
await place('smelter', 18, 21);
await place('belt', 17, 21); await place('belt', 19, 21); await place('belt', 20, 21); await place('belt', 21, 21);
// move robot aside so it doesn't block the smelter: robot south-west
await page.evaluate(() => { const s = window.__starloom.stage; s.setBot(15.6, 23.6); s.cam.yaw = 0.0; s.cam.pitch = 0.50; s.cam.dist = 38; s.cam.yawV = 0; s.cam.pitchV = 0; });
await page.waitForTimeout(1400);
console.log('ports', await page.evaluate(() => window.__starloom.stage.portMeshes.map(m => m.count)));
await page.screenshot({ path: 'tests/e2e/artifacts/v4-06-ports.png' });
await browser.close(); srv.close();
