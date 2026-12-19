import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import path from 'node:path';
import { startServer } from './serve.mjs';

const server = await startServer(path.resolve('dist/web'), 0);
const browser = await chromium.launch({
  channel: process.env.CHROMIUM_PATH ? undefined : 'chrome',
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=user-gesture-required'],
});
try {
  const page = await browser.newPage({ viewport: {width:844, height:390}, isMobile:true, hasTouch:true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    const trace = window.steps = { clips:[], active:0, buffers:new Set() };
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (Math.abs(this.buffer?.duration - 12.25) < .01) {
        trace.buffers.add(this.buffer);
        trace.ctx = this.context;
        trace.active++;
        trace.clips.push(Math.floor(args[1] / .875));
        this.addEventListener('ended', () => trace.active--, {once:true});
      }
      return start.apply(this, args);
    };
  });
  const tap = selector => page.locator(selector).first().tap();
  const wait = fn => page.waitForFunction(fn, undefined, {timeout:30000, polling:100});
  const read = () => page.evaluate(() => steps.clips);
  const silent = async () => {
    const count = (await read()).length;
    await page.waitForTimeout(1150);
    assert.equal((await read()).length, count);
    assert.equal(await page.evaluate(() => steps.active), 0);
  };
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await tap('[data-action=start-new]');
  await page.locator('#start-seed').fill('20261216');
  await tap('[data-action=start-new-confirm]');
  await tap('[data-action=close-panel]');
  await page.evaluate(() => window.__starloom.stage.setQuality('low'));
  assert.deepEqual(await read(), []);
  await page.keyboard.down('KeyD');
  await wait(() => steps.clips.length >= 5);
  await page.keyboard.up('KeyD');
  await wait(() => !window.__starloom.stage.botMoving && steps.active === 0);
  const clips = await read();
  const walk = clips.filter(id => id < 12);
  assert(walk.every((id,i) => !i || id % 2 !== walk[i-1] % 2));
  assert(clips.length - walk.length <= 1);
  assert.equal(await page.evaluate(() => steps.buffers.size), 1);
  assert(await page.evaluate(async () => (await caches.keys()).some(k => k.includes('precache')) &&
    !!await caches.match(performance.getEntriesByType('resource').find(e => e.name.includes('/patrol-')).name)));
  await silent();
  await tap('[data-panel=menu]');
  await tap('[data-action=music-toggle]');
  await wait(() => steps.ctx.state === 'suspended');
  await tap('[data-action=close-panel]');
  await page.keyboard.down('KeyA');
  await wait(() => window.__starloom.stage.botMoving);
  await silent();
  await page.keyboard.up('KeyA');
  await tap('[data-panel=menu]');
  await tap('[data-action=music-toggle]');
  await tap('[data-action=close-panel]');
  await page.keyboard.down('KeyD');
  await wait(() => steps.active > 0);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await wait(() => steps.ctx.state === 'suspended');
  const before = (await read()).length;
  await page.waitForTimeout(750);
  assert.equal((await read()).length, before);
  await page.keyboard.up('KeyD');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow')));
  await wait(() => steps.ctx.state === 'running' && steps.active === 0);
  await tap('#btn-fly');
  await wait(() => window.__starloom.stage.botAlt > 1);
  await page.keyboard.down('KeyW');
  await silent();
  await page.keyboard.up('KeyW');
  assert.deepEqual(errors, []);
  console.log('Walking, stop, precache, mute, background and flight passed', clips);
} finally {
  await browser.close();
  server.close();
}
