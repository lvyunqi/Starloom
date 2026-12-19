import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {startServer} from './serve.mjs';

const server=await startServer(undefined,4196);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',
  executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const tap=action=>page.locator('[data-action="'+action+'"]').first().tap();
try {
  await page.goto('http://127.0.0.1:4196/');
  await tap('start-new');
  await tap('start-new-confirm');
  await tap('close-panel');
  await page.evaluate(()=>{
    const game=window.__starloom;
    game.stage.setQuality('low');
    game.state.inv={iron_ore:16};
    game.state.done=['assembly'];
    game.ui.openPanel('bag');
    game.refreshUI();
  });
  const recipe=page.locator('.recipe[data-id=storage]');
  assert.equal(await recipe.locator('em').textContent(),'补造 10 · 13.1s');
  await recipe.tap();
  await recipe.tap();
  const cells=page.locator('.jobs .slot[data-id]');
  const order=page.locator('.jobs button[data-id=storage]');
  assert.equal(await cells.count(),3);
  assert.equal(await order.locator('b').textContent(),'+2');
  assert.equal(await page.locator('.jobs [data-id=gear] b').textContent(),'+4');
  assert.match(await page.locator('.remaining').textContent(),/补造 铁锭 → 储存箱/);
  assert.equal(await page.evaluate(()=>window.__starloom.state.inv.iron_ore),0);
  await page.screenshot({path:'dist/queue-stacks.png'});
  await order.tap();
  assert.equal(await order.locator('b').textContent(),'+1');
  assert.equal(await page.evaluate(()=>window.__starloom.state.inv.iron_ore),8);
  await page.setViewportSize({width:640,height:320});
  await page.screenshot({path:'dist/queue-compact.png'});
  assert.ok(await page.locator('.bag-recipes').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await order.tap();
  assert.equal(await cells.count(),0);
  assert.equal(await page.locator('.remaining').textContent(),'空闲');
  assert.deepEqual(errors,[]);
  console.log('Touch queue: preview, repeated orders, merged counters, compact layout and cancellation passed.');
} finally {
  await browser.close();
  server.close();
}
