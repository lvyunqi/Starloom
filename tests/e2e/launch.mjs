// Run against a Vite dev server or a deployed build with STARLOOM_URL.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';

const browser = await chromium.launch({
  channel: process.env.CHROMIUM_PATH ? undefined : 'chrome', executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage({hasTouch:true});
  const errors = [];
  page.on('pageerror', e=>errors.push(e.message));
  page.on('console', m=>{if (m.type()==='error') errors.push(m.text());});
  const action = id => page.locator('[data-action="start-'+id+'"]');
  const shot = name => page.screenshot({path:'tests/e2e/artifacts/'+name+'.png'});
  await page.goto(process.env.STARLOOM_URL || 'http://127.0.0.1:5173/');
  await action('new').waitFor();
  const sizes = [[1280,720],[844,390],[390,844],[699,693],[768,1024],[568,320],[320,568]];
  for (const mode of ['menu','map']) {
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      await page.waitForTimeout(300);
      const result = await page.evaluate(async () => {
        const root = document.querySelector('#start-screen');
        const overflow = [...root.querySelectorAll('button,input:not([hidden]),select,.start-brand,output')].filter(el=>{
          const b = el.getBoundingClientRect();
          return b.top<0 || b.left<0 || b.right>innerWidth+1 || b.bottom>innerHeight+1;
        });
        const canvas = document.querySelector('#gl');
        const sample = document.createElement('canvas');
        sample.width=200; sample.height=120;
        const ctx=sample.getContext('2d');
        const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>{
          ctx.drawImage(canvas,0,0,200,120);
          resolve(ctx.getImageData(0,0,200,120).data);
        }));
        const before=await frame();
        await new Promise(resolve=>setTimeout(resolve,250));
        const after=await frame();
        return {outside:overflow.map(el=>el.outerHTML),bright:after.filter((v,i)=>i%4!==3 && v>130).length,
          changes:after.filter((v,i)=>Math.abs(v-before[i])>10).length};
      });
      console.log(mode,width,result);
      await shot('launch-'+mode+width);
      assert.deepEqual(errors,[]);
      assert.deepEqual(result.outside,[]);
      assert(result.bright>1);
      if (mode==='menu') assert(result.changes>10);
      else assert(result.bright<2900, 'Map markers should not flood the screen');
    }
    if (mode==='menu') await action('new').tap();
  }
  await page.locator('#start-seed').fill('0');
  assert(await action('new-confirm').isDisabled());
  await action('random').tap();
  const seed = await page.locator('#start-seed').inputValue();
  await page.setViewportSize({width:844,height:390});
  assert.equal(await page.locator('#start-seed').inputValue(),seed);
  await page.mouse.move(410,170);
  await page.mouse.down();
  await page.mouse.move(530,210,{steps:5});
  await page.mouse.up();
  assert(await page.evaluate(()=>Math.abs(window.__starloom.ui.previewRotation.x)>0.1
    || Math.abs(window.__starloom.ui.previewRotation.y)>0.1));
  const beforeVertical = await page.evaluate(()=>window.__starloom.ui.previewRotation.toArray());
  await page.mouse.move(470,190);
  await page.mouse.down();
  await page.mouse.move(470,-150,{steps:8});
  await page.mouse.up();
  assert.notDeepEqual(await page.evaluate(()=>window.__starloom.ui.previewRotation.toArray()),beforeVertical,
    'Map drag should keep rotating through the poles');
  await page.mouse.move(410,175);
  await page.mouse.wheel(0,-300);
  await page.waitForFunction(()=>window.__starloom.ui.previewZoom>1);
  await page.locator('[data-action=map-reset]').tap();
  assert.equal(await page.evaluate(()=>window.__starloom.ui.previewZoom),1);
  await action('new-confirm').tap();
  await page.locator('[data-action=close-panel]').first().waitFor();
  assert.equal(await page.evaluate(()=>window.__starloom.state.seed),Number(seed));
  await page.locator('[data-action=close-panel]').first().tap();
  await page.locator('#buildbar').waitFor();
  await page.evaluate(()=>window.__starloom.save.saveNow(window.__starloom.state,window.__starloom.getView()));
  await page.reload();
  await action('new').tap();
  assert.equal(await page.locator('#start-new-slot').inputValue(),'2');
  await page.locator('#start-new-slot').selectOption('1');
  page.once('dialog',dialog=>dialog.dismiss());
  await action('new-confirm').tap();
  await action('back').tap();
  await action('load').tap();
  assert.equal(await page.locator('.save-slot-card').count(),8);
  await shot('launch-slots');
  const download = page.waitForEvent('download');
  await action('export').tap();
  const file = await (await download).path();
  await page.locator('.save-slot-card[data-id="8"]').tap();
  assert(await action('export').isDisabled());
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#start-import-file').setInputFiles(file);
  await page.locator('#buildbar').waitFor();
  assert.equal(await page.evaluate(()=>window.__starloom.save.activeSlot),8);
  await page.reload();
  await action('continue').tap();
  assert.equal(await page.evaluate(()=>window.__starloom.save.activeSlot),8);
  assert.equal(await page.evaluate(()=>window.__starloom.state.seed),Number(seed));
  await page.locator('.pill.sail').tap();
  for (const count of [0,20,38,55,80,100]) {
    await page.evaluate(n=>{window.__starloom.state.dyson.sails=n;window.__starloom.refreshUI();},count);
    await page.waitForTimeout(350);
    assert.match(await page.locator('#dyson-build').innerText(),new RegExp(count+' / 100'));
    await shot('launch-dyson'+count);
  }
  await page.mouse.move(400,180);
  await page.mouse.down();
  await page.mouse.move(510,270,{steps:5});
  await page.mouse.up();
  await page.mouse.wheel(0,-260);
  await page.waitForTimeout(350);
  await shot('launch-zoom');
  await page.locator('#dyson-exit').tap();
  await page.locator('#buildbar').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Rotation, world creation, overwrite cancellation and resume passed.');
} finally {
  await browser.close();
}
