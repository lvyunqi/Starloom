import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';

const server=await startServer(undefined,0);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',
  executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
page.setDefaultTimeout(15000);
const tap=action=>page.locator('[data-action="'+action+'"]').first().tap();
const shot=name=>page.screenshot({path:'dist/check-'+name+'.png',animations:'disabled'});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await tap('start-new');await page.locator('#start-seed').fill('20261216');
  await tap('start-new-confirm');await tap('close-panel');
  await page.evaluate(()=>{
    const {stage:v,state:s,refreshUI}=window.__starloom;
    v.setQuality('low');s.tiles={};s._map.res.fill(null);
    s.tiles['21,70']={type:'storage',x:21,y:70,size:2,wide:true,slots:{coal:32},capacity:48,stacked:1,upper:[{iron_ore:13}],pulse:0};
    s.tiles['26,72']={type:'wind',x:26,y:72};
    s.kits={};s.inv={};s.charge=20;s.stats.placed+=2;
    v.setBot(24,72);v.cam.pitch=.72;v.cam.dist=110;
    refreshUI();
  });
  await page.waitForFunction(()=>document.querySelector('.pill.energy')?.title.includes('210 kW'));
  await page.locator('.pill.energy').tap();
  await page.locator('[data-grid-charge]').waitFor();
  assert.match(await page.locator('[data-grid-charge]').innerText(),/210 kW/);
  await shot('grid-charge');
  await tap('close-panel');
  const cdp=await page.context().newCDPSession(page);
  const pt=await page.evaluate(()=>window.__starloom.stage.projectDir(21,70,15));
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:pt.px,y:pt.py}]});
  await page.locator('.floor-switch').waitFor();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  const floor=()=>page.evaluate(()=>window.__starloom.selected?.storey);
  assert.equal(await floor(),1);
  await page.waitForFunction(()=>window.__starloom.stage.editing.group.children.length===1);
  await shot('upper');
  await page.locator('[data-action=select-floor][data-id="0"]').tap();
  assert.equal(await floor(),0);
  await page.locator('[data-action=select-floor][data-id="1"]').tap();
  assert.equal(await floor(),1);
  await tap('remove-building');
  const result=await page.evaluate(()=>{
    const {state:s}=window.__starloom;
    return {box:s.tiles['21,70'],kits:s.kits,inv:s.inv,drops:s.drops,charge:s.charge};
  });
  assert.deepEqual(result.box.slots,{coal:32});
  assert.equal(result.box.capacity,24);
  assert.equal(result.kits.storage,1);
  assert.deepEqual(result.inv,{});
  assert.deepEqual(result.drops.map(d=>[d.id,d.count]),[['iron_ore',13]]);
  assert.ok(result.charge>20);
  await page.waitForFunction(()=>window.__starloom.stage.editing.group.children.length===0);
  await shot('lower');
  assert.deepEqual(errors,[]);
  console.log('Long press, single-layer highlight, floor switching, refund and local recharge passed.');
}finally{await browser.close();server.close();}
