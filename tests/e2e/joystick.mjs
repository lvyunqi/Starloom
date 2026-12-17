import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

const srv=await startServer(path.resolve(process.argv[2] || 'dist/web'),4183);
const browser=await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']
});
try {
  const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  const cdp=await p.context().newCDPSession(p);
  const touch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const state=()=>p.evaluate(()=>{
    const g=window.__starloom;
    const box=document.querySelector('#joy-base').getBoundingClientRect();
    return {center:[box.x,box.y],active:g.joystick.value.active,mode:g.buildMode,bot:g.bot,anchor:g.ui.info.anchor,placed:g.state.stats.placed};
  });
  await p.goto('http://127.0.0.1:4183');
  await p.locator('[data-action=close-panel]').tap();
  await p.evaluate(()=>{
    window.__starloom.state.kits.wind=1;
    window.contacts=[];
    for (const event of ['pointerdown','pointerup','lostpointercapture','pointercancel'])
      document.addEventListener(event,e=>window.contacts.push([event,e.pointerId,e.target.id||e.target.tagName]),true);
  });
  const left={id:1,x:90,y:210};
  await touch('touchStart',left);
  const before=await state();
  left.x+=40;
  await touch('touchMove',left);
  const tap=async(x,y)=>{
    await touch('touchStart',left,{id:2,x,y});
    await touch('touchEnd',{id:2,x,y});
    console.log(await p.evaluate(()=>window.contacts.splice(0)));
    assert.deepEqual((await state()).center,before.center);
    assert.equal((await state()).active,true);
  };
  const button=async selector=>{
    const r=await p.locator(selector).boundingBox();
    await tap(r.x+r.width/2,r.y+r.height/2);
  };
  await button('[data-action=build-button][data-id=wind]');
  assert.equal((await state()).mode,'wind');
  await tap(242,207);
  const plan=await state();
  assert.ok(plan.anchor);
  assert.equal(plan.placed,0);
  assert.notDeepEqual(plan.bot,before.bot);
  await p.screenshot({path:'dist/check-joystick.png'});
  await button('[data-action=confirm-line]');
  assert.equal((await state()).placed,1);
  await touch('touchEnd');
  assert.equal((await state()).active,false);
  await p.locator('[data-action=cancel-build]').tap();
  await touch('touchStart',{id:3,x:215,y:182});
  const again=await state();
  assert.notDeepEqual(again.center,before.center);
  assert.equal(again.active,true);
  await touch('touchCancel');
  assert.equal((await state()).active,false);
  console.log('Two-finger placement, release, reposition and cancel passed', plan);
} finally { await browser.close(); srv.close(); }
