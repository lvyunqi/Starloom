import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',executablePath:process.env.CHROMIUM_PATH,args:['--enable-unsafe-swiftshader']});
try {
  const p=await browser.newPage({hasTouch:true,viewport:{width:844,height:390}});
  const errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  p.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text())}});
  p.setDefaultTimeout(10000);
  const tap=s=>p.locator(s).first().tap();
  const shot=async name=>{await p.waitForTimeout(550);await p.screenshot({path:'tests/e2e/artifacts/planet-'+name+'.png'});};
  await p.goto(process.env.STARLOOM_URL||'http://127.0.0.1:5173/');
  await tap('[data-action=start-new]');
  await tap('.map-label.home');
  await tap('[data-action=planet][data-id="0,1"]');
  assert.match(await p.locator('.survey-info').innerText(),/钛矿/);
  await tap('[data-action=hide-survey]');
  await tap('[data-action=start-new-confirm]');
  await tap('[data-action=close-panel]');
  await p.waitForTimeout(2400);
  await shot('landing');
  for(const panel of ['atlas','industry','bag','tech','fuel']) {
    await tap('[data-panel='+panel+']');
    await shot(panel);
    if(panel==='atlas') {
      await tap('.stock summary');
      assert.match(await p.locator('.stock').innerText(),/17, 68/);
      await tap('.map-label:not(.home):not(.black_hole)');
      await tap('[data-action=planet]');
      await shot('remote');
    }
    if(panel==='industry') {
      await p.locator('.formula-search').fill('曲率芯');
      await tap('.formula:visible summary');
      await shot('warp');
    }
    await tap('[data-action=close-panel]');
  }
  // Grant the test pilot researched equipment, then use the real HUD controls.
  await p.evaluate(()=>{
    const a=window.__starloom;
    a.state.done.push('assembly','jetpack','fusion','curvature');
    Object.assign(a.state.inv,{coal:2,rod:1,warp:2});
    a.syncFlightTier();a.refreshUI();
  });
  await tap('[data-panel=fuel]');
  await tap('.mech-slot[data-id="0"]');
  await tap('[data-action=fuel-load-to][data-id=coal]');
  assert.equal(await p.evaluate(()=>window.__starloom.state.chambers[0].count),2);
  await tap('[data-action=close-panel]');
  await tap('#btn-fly');
  await p.waitForFunction(()=>window.__starloom.stage.botFlying);
  await tap('#btn-fly');
  await tap('[data-panel=atlas]');
  await tap('[data-action=planet][data-id="0,1"]');
  await tap('[data-action=dispatch]');
  assert.equal(await p.evaluate(()=>window.__starloom.state.voyage.amount),600);
  await p.evaluate(()=>{
    const a=window.__starloom;
    a.state.dyson.sails=100;a.state.done.push('orbital');
    Object.assign(a.state.inv,{rocket:40,panel:240});a.refreshUI();
  });
  await tap('[data-panel=industry]');
  await tap('[data-action=deliver]');
  await tap('[data-action=view-dyson]');
  await shot('shell');
  await tap('#dyson-exit');
  await p.setViewportSize({width:390,height:844});
  await shot('portrait');
  for(const panel of ['industry','atlas','bag']){
    await tap('[data-panel='+panel+']');
    await shot('portrait-'+panel);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await tap('[data-action=close-panel]');
  }
  await p.setViewportSize({width:1280,height:720});
  await p.evaluate(()=>window.__starloom.stage.cam.dist=420);
  await shot('wide');
  assert.deepEqual(errors,[]);
  console.log('Planet, survey, recipe and HUD checks passed');
}finally{await browser.close()}
