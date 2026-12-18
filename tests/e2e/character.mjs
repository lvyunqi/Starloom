import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
const srv=await startServer(path.resolve('dist/web'),4189);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
const errors=[];
p.on('pageerror',e=>{console.log(e);errors.push(e.message)});
p.setDefaultTimeout(15000);
const tap=sel=>p.locator(sel).first().tap();
const shot=name=>p.screenshot({path:'dist/'+name+'.png'});
try{
  await p.goto('http://127.0.0.1:4189/');
  await tap('[data-action=start-new]');
  await tap('[data-action=start-new-confirm]');
  await tap('[data-action=close-panel]');
  await p.evaluate(()=>{
    const g=window.__starloom,s=g.state;
    Object.assign(s.inv,{coal:103,boost_cell:52,rod:3});
    s.tiles={'24,68':{type:'storage',x:24,y:68,wide:true,size:2,capacity:24,slots:{coal:237},stacked:0,pulse:0}};
    g.refreshUI();
  });
  await tap('[data-panel=fuel]');
  await shot('pilot');
  await tap('.mech-slot[data-id="5"]');
  await tap('[data-action=fuel-load-to][data-id=coal]');
  await tap('.mech-slot[data-id="6"]');
  await tap('[data-action=fuel-boost-load]');
  assert.deepEqual(await p.evaluate(()=>{const s=window.__starloom.state;return [s.chambers[5].count,s.burstCount,s.inv.coal,s.inv.boost_cell]}),[99,50,4,2]);
  const sizes=[[844,390],[640,360],[1280,720],[568,320]];
  for(const [width,height] of sizes){
    await p.setViewportSize({width,height});
    await shot('pilot'+width);
    const cells=await p.locator('.mech-slot').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().toJSON()));
    assert.equal(cells.length,7);
    assert.ok(cells.every(c=>c.width===c.height&&c.bottom<=height&&c.right<=width),JSON.stringify(cells));
  }
  await tap('[data-action=fuel-unload]');
  await tap('[data-action=fuel-boost-unload]');
  await tap('.character-sheet [data-action=close-panel]');
  await p.evaluate(()=>{const g=window.__starloom;g.state.inv.coal=0;g.select(24,68)});
  for(const [width,height] of sizes){
    await p.setViewportSize({width,height});
    await shot('chest'+width);
    const b=await p.locator('.ins-card').boundingBox();
    console.log(width,height,b);
    assert.ok(Math.abs(2*b.x+b.width-width)<2&&Math.abs(2*b.y+b.height-height)<2);
  }
  await p.setViewportSize({width:844,height:390});
  const stack=p.locator('[data-stack="coal:0:200"]');
  await stack.tap();
  const counts=()=>p.evaluate(()=>{const s=window.__starloom.state;return [s.tiles['24,68'].slots.coal,s.inv.coal||0]});
  assert.deepEqual(await counts(),[237,0]);
  await tap('[data-clear]');
  await stack.hover();await p.mouse.down();
  await p.locator('.half').waitFor({state:'visible'});
  await p.mouse.up();
  await tap('.half');
  assert.equal(await p.locator('.split-tools strong').innerText(),'19');
  await shot('split');
  await tap('[data-transfer]');
  assert.deepEqual(await counts(),[218,19]);
  await p.locator('[data-stack="coal:-1:0"]').dragTo(p.locator('[data-layer="0"]'));
  assert.deepEqual(await counts(),[237,0]);
  assert.deepEqual(errors,[]);
} catch(e){await shot('character-error');throw e} finally {await browser.close();srv.close()}
