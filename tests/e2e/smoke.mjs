import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import fs from 'node:fs';
const ART = path.resolve('tests/e2e/artifacts'); fs.mkdirSync(ART, { recursive: true });
const srv = await startServer(path.resolve('dist/web'), 4173);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN' });
const page = await ctx.newPage();
const logs = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push('[' + m.type() + '] ' + m.text()); });
page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
await page.goto('http://127.0.0.1:4173/', { waitUntil: 'load' });
await page.waitForTimeout(1200);
await page.click('[data-action="close-panel"]');
await page.waitForTimeout(400);
async function setCam(dist, pitch) {
  await page.evaluate(([dist, pitch]) => { const o = window.__starloom.stage.orbit; o.dist = dist; if (pitch) o.pitch = pitch; o.yawV = 0; o.pitchV = 0; }, [dist, pitch]);
  await page.waitForTimeout(500);
}
async function pos(x, y) { return await page.evaluate(([x, y]) => window.__starloom.stage.projectDir(x, y, 0), [x, y]); }
async function clickTile(x, y) { const p = await pos(x, y); await page.mouse.click(p.px, p.py); await page.waitForTimeout(220); }
async function pickBuild(id) { await page.click('[data-action="build-button"][data-id="' + id + '"]'); await page.waitForTimeout(150); }
async function tiles() { return await page.evaluate(() => Object.values(window.__starloom.state.tiles).map(t => t.type + '@' + t.x + ',' + t.y + (t.dir !== undefined ? ':' + t.dir : '')).sort()); }
async function inv() { return await page.evaluate(() => window.__starloom.state.inv); }
const step = (m) => console.log('--- ' + m);

await setCam(640, 0.42);
await page.screenshot({ path: path.join(ART, '10-planet-dist640.png') });
step('place miner/smelter/wind via clicks');
await pickBuild('wind'); await clickTile(26, 19);
await pickBuild('miner'); await clickTile(17, 20);
await pickBuild('smelter'); await clickTile(18, 20);
console.log(await tiles());
await page.screenshot({ path: path.join(ART, '11-buildings.png') });
// click smelter to open inspector
await page.click('[data-action="cancel-build"]');
await clickTile(18, 20);
await page.screenshot({ path: path.join(ART, '12-inspector.png') });
console.log('inspector visible:', await page.locator('#inspector .ins-card').count(), 'text:', (await page.locator('#inspector').innerText()).slice(0, 120).replace(/\n/g, ' | '));
await page.click('[data-action="close-inspector"]');
step('drag belts 19,20 -> 23,20 -> 24,20 -> 24,19');
await pickBuild('belt');
let p = await pos(19, 20);
await page.mouse.move(p.px, p.py); await page.mouse.down();
for (const [x, y] of [[19,20],[20,20],[21,20],[22,20],[23,20],[24,20],[24,19]]) { p = await pos(x, y); await page.mouse.move(p.px, p.py, { steps: 4 }); await page.waitForTimeout(120); }
await page.mouse.up();
await page.waitForTimeout(400);
console.log(await tiles());
await page.screenshot({ path: path.join(ART, '13-belts.png') });
await page.click('[data-action="cancel-build"]');
step('wait for production...');
await page.waitForTimeout(6000);
const inv1 = await inv(); console.log('inv iron_ingot', inv1.iron_ingot, 'time', await page.evaluate(() => window.__starloom.state.time));
await page.screenshot({ path: path.join(ART, '14-production.png') });
console.log('LOGS', logs.slice(0, 10).join('\n'));
await browser.close(); srv.close();
