// Run after npm run build. The original failure is one bad landscape pixel
// at (11, 253) in the HDR target, long before the HUD is drawn.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const server = await startServer(path.resolve('dist/web'), 0);
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 589 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true,
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.locator('[data-action="start-new"]').tap();
  await page.locator('#start-seed').fill('20261216');
  await page.locator('[data-action="start-new-confirm"]').tap();
  await page.locator('[data-action="close-panel"]').first().tap();

  const frames = await page.evaluate(() => {
    const { stage, state } = window.__starloom;
    stage.setQuality('high');
    stage.setBot(22.21, 69.52);
    stage.botSmooth.set(0, 0, 0);
    const bloom = stage.bloomPass;
    const render = bloom.render.bind(bloom);
    const frames = [];
    // Synchronous readback only in this test. Inspect scene and blur separately
    // so merely masking a broken terrain shader cannot make this test pass.
    bloom.render = (renderer, write, read, ...rest) => {
      const gl = renderer.getContext();
      function measure(target) {
        renderer.setRenderTarget(target);
        const data = new Float32Array(target.width * target.height * 4);
        gl.readPixels(0, 0, target.width, target.height, gl.RGBA, gl.FLOAT, data);
        if (gl.getError() !== gl.NO_ERROR) throw new Error('HDR readback failed');
        let invalid = 0, peak = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (!Number.isFinite(data[i] + data[i+1] + data[i+2])) invalid++;
          else peak = Math.max(peak, data[i], data[i+1], data[i+2]);
        }
        return { invalid, peak };
      }

      const scene = measure(read);
      const stress = frames.length === 3;
      if (stress) {
        // Exercise the second line of defence independently of the terrain.
        const box = gl.getParameter(gl.SCISSOR_BOX);
        gl.enable(gl.SCISSOR_TEST);
        for (const [i, value] of [NaN, Infinity, 4].entries()) {
          gl.scissor(600 + i * 16, 300, 4, 4);
          gl.clearBufferfv(gl.COLOR, 0, new Float32Array([value, value, value, 1]));
        }
        gl.scissor(...box);
        gl.disable(gl.SCISSOR_TEST);
      }
      const input = stress ? measure(read) : scene;
      render(renderer, write, read, ...rest);
      const bright = measure(bloom.renderTargetBright);
      const result = measure(read);
      frames.push({ scene, input, bright, result });
    };
    try {
      for (const [yaw, pitch, dist] of [[-.8, .42, 172], [-Math.PI/4, .42, 172], [-.77, .42, 172], [0, .08, 1000]]) {
        Object.assign(stage.cam, { yaw, pitch, dist, yawV: 0, pitchV: 0 });
        stage.camReady = false;
        stage.render(state, .016);
      }
    } finally {
      bloom.render = render;
    }
    return frames;
  });

  console.log(JSON.stringify(frames));
  assert.deepEqual(errors, []);
  assert.equal(frames.length, 4);
  for (const { scene, input, bright, result } of frames) {
    assert.equal(scene.invalid, 0, 'non-finite scene pixels during camera rotation');
    assert.equal(bright.invalid, 0, 'invalid HDR sample entered the blur pyramid');
    assert.equal(result.invalid, input.invalid, 'bloom spread a bad pixel to its neighbours');
  }
  assert.ok(frames[3].input.invalid > 0, 'test must actually inject invalid pixels');
  assert.ok(frames[3].bright.peak >= 3.9, 'valid HDR lights must still bloom');
} finally {
  await browser.close();
  server.close();
}
