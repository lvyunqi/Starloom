import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
const srv = await startServer(path.resolve('dist/web'), 4189);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN', screen: { width: 844, height: 390 } });
const page = await ctx.newPage();
const logs = []; page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push('[' + m.type() + '] ' + m.text().slice(0, 200)); }); page.on('pageerror', e => logs.push('PE ' + e.message));
await page.goto('http://127.0.0.1:4189/', { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
await page.waitForTimeout(1200);
if (await page.locator('[data-action="close-panel"]').count()) await page.click('[data-action="close-panel"]');
await page.waitForTimeout(700);
const view = async (x, y, dist, pitch, yaw, name) => {
  await page.evaluate(([x, y, dist, pitch, yaw]) => { const s = window.__starloom.stage; s.setBot(x, y); s.cam.yaw = yaw; s.cam.pitch = pitch; s.cam.dist = dist; s.cam.yawV = 0; s.cam.pitchV = 0; }, [x, y, dist, pitch, yaw]);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: 'tests/e2e/artifacts/ore-' + name + '.png' });
};
// iron near home (17,21 area): iron patch is around 17,21 : stand at its south edge
await view(17.5, 24.2, 90, 0.42, 0.2, '01-iron');
// copper patch center 18,12
await view(18.5, 15.2, 90, 0.42, 0.2, '02-copper');
// coal 31,12
await view(31, 15.2, 90, 0.42, 0.2, '03-coal');
// stone 31,25
await view(31, 28.2, 90, 0.42, 0.2, '04-stone');
console.log('logs', logs.slice(0, 6).join(' | '));
await browser.close(); srv.close();
