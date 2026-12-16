import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
const srv = await startServer(path.resolve('dist/web'), 4199);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'zh-CN', screen: { width: 844, height: 390 } });
const page = await ctx.newPage();
const logs = []; page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push('[' + m.type() + '] ' + m.text().slice(0, 200)); }); page.on('pageerror', e => logs.push('PE ' + e.message + ' ' + (e.stack||'').split('\n')[1]));
await page.goto('http://127.0.0.1:4199/', { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
await page.waitForTimeout(1000);
if (await page.locator('[data-action="close-panel"]').count()) await page.click('[data-action="close-panel"]');
await page.evaluate(() => window.__starloom.stage.setQuality('low'));
// unlock tech and place machines
await page.evaluate(() => { const s = window.__starloom.state; s.done = ['assembly','matrix_lab','energy_matrix','structure_matrix','silicon','info_matrix','dyson_theory','sail_boost']; for (const k of Object.keys(s.inv)) s.inv[k] = 999; window.__starloom.refreshUI(); });
const tiles = [['miner', 15, 20], ['smelter', 18, 20], ['assembler', 21, 20], ['lab', 24, 20], ['wind', 27, 20], ['solar', 30, 20], ['depot', 33, 20], ['ejector', 36, 20], ['belt', 19, 21], ['belt', 20, 21], ['belt', 21, 21], ['belt', 22, 21]];
for (const [id, x, y] of tiles) {
  await page.evaluate(([id, x, y]) => { const s = window.__starloom.stage; s.setBot(x + 0.5, y + 2); s.cam.yaw = 0.2; s.cam.pitch = 1.0; s.cam.dist = 260; s.cam.yawV = 0; s.cam.pitchV = 0; }, [id, x, y]);
  await page.waitForTimeout(220);
  await page.click('[data-action="build-button"][data-id="' + id + '"]'); await page.waitForTimeout(120);
  const p = await page.evaluate(([x, y]) => window.__starloom.stage.projectDir(x, y, 0), [x, y]);
  await page.mouse.click(p.px, p.py); await page.waitForTimeout(200);
  await page.click('[data-action="cancel-build"]').catch(() => {});
}
console.log('tiles', await page.evaluate(() => Object.keys(window.__starloom.state.tiles).length), 'ports', await page.evaluate(() => window.__starloom.stage.portMeshes.map(m => m.count)), 'rotors', await page.evaluate(() => window.__starloom.stage.rotors.map(r => r.part.pivot.y | 0)));
await page.evaluate(() => { const s = window.__starloom.stage; s.setBot(22, 24.5); s.cam.yaw = 0; s.cam.pitch = 0.8; s.cam.dist = 150; s.cam.yawV = 0; s.cam.pitchV = 0; });
await page.waitForTimeout(1200);
await page.screenshot({ path: 'tests/e2e/artifacts/v4-01-factory-ports.png' });
// trigger place FX near robot for screenshot
await page.evaluate(() => { const s = window.__starloom.stage; s.placePulse(22, 24, 0x6ff2ff); s.placePulse(23, 24, 0xffd27a); });
await page.waitForTimeout(180);
await page.screenshot({ path: 'tests/e2e/artifacts/v4-02-place-fx.png' });
console.log('logs', logs.slice(0, 5).join(' | '));
await browser.close(); srv.close();
