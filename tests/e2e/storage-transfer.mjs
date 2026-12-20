import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';

const server=await startServer(undefined,0);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',
  executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
page.setDefaultTimeout(12000);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const tap=action=>page.locator('[data-action="'+action+'"]').first().tap();
const stack=key=>page.locator('[data-stack="'+key+'"]');
const counts=()=>page.evaluate(()=>{
  const s=window.__starloom.state,t=s.tiles['21,70'];
  return [t.slots.coal,t.upper[0].coal,s.inv.coal??0,s.drops?.length??0];
});
try {
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await tap('start-new');await page.locator('#start-seed').fill('20261216');
  await tap('start-new-confirm');await tap('close-panel');
  await page.evaluate(()=>{
    const g=window.__starloom,s=g.state;
    g.stage.setQuality('low');
    s.tiles={'21,70':{type:'storage',x:21,y:70,size:2,wide:true,slots:{coal:237},capacity:48,stacked:1,upper:[{coal:13}],pulse:0}};
    s.inv={};s.kits={belt:1};s.stats.placed++;g.select(21,70);
  });
  const tail=page.locator('[data-layer="0"] button.slot').last();
  await tail.tap();
  assert.deepEqual(await counts(),[237,13,0,0]);
  assert.equal(await page.locator('[data-transfer]').isVisible(),true,'tapping one stack must enable withdrawal');
  assert.equal(await page.locator('.stock-pair [data-action=pick-stack]').count(),0);
  await page.locator('[data-transfer]').tap();
  assert.deepEqual(await counts(),[200,13,37,0]);
  const cdp=await page.context().newCDPSession(page);
  const touch=(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
  const center=async loc=>{
    await loc.scrollIntoViewIfNeeded();
    const b=await loc.boundingBox();
    return {x:b.x+b.width/2,y:b.y+b.height/2};
  };
  await touch('touchStart',await center(stack('coal:1:0')));
  await page.locator('.half').waitFor({state:'visible'});
  await touch('touchEnd');
  await page.locator('.half').tap();
  assert.equal(await page.locator('.split-tools strong').innerText(),'7');
  await page.screenshot({path:'dist/check-storage-transfer.png'});
  await page.locator('[data-transfer]').tap();
  assert.deepEqual(await counts(),[200,6,44,0]);
  const drag=async (source,target)=>{
    const b=await center(target),a=await center(source);
    await touch('touchStart',a);
    await touch('touchMove',{x:(a.x+b.x)/2,y:b.y});
    await touch('touchMove',b);
    await touch('touchEnd');
  };
  await drag(stack('coal:-1:0'),stack('coal:1:0'));
  assert.deepEqual(await counts(),[200,50,0,0]);
  await drag(stack('coal:1:0'),page.locator('[data-side=bag] .slot').first());
  assert.deepEqual(await counts(),[200,0,50,0]);
  await tap('close-inspector');
  await page.locator('[data-panel=bag]').tap();
  await page.locator('[data-action=pick-stack][data-id="coal:0"]').tap();
  assert.equal(await page.locator('[data-action=discard][data-value="50"]').isVisible(),true);
  assert.deepEqual(errors,[]);
  console.log('Mobile withdrawal, split, two-way drag and separate discard controls passed.');
} finally {await browser.close();server.close();}
