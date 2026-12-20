import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';

const server=await startServer(undefined,0);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',
  executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
page.setDefaultTimeout(12000);
const errors=[];
page.on('pageerror',err=>{errors.push(err.message);console.error(err);});
const action=name=>page.locator('[data-action="'+name+'"]').first().tap();
const cdp=await page.context().newCDPSession(page);
const finger=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
const shot=name=>page.screenshot({path:'dist/sorter-'+name+'.png'});
try {
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await action('start-new');await page.locator('#start-seed').fill('20261216');
  await action('start-new-confirm');await action('close-panel');
  await page.evaluate(()=>{
    const {stage,state:s,refreshUI}=window.__starloom;
    stage.setQuality('low');s.tiles={};s.kits={sorter:1};s.inv={};s._map.res.fill(null);
    for(const x of [20,24])s.tiles[x+',60']={type:'storage',x,y:60,wide:true,size:2,capacity:48,slots:{},pulse:0,stacked:1,upper:[{}]};
    s.sorters=[0,1].map(h=>({from:'20,60',to:'24,60',fromPort:{side:1,slot:1},toPort:{side:3,slot:1},
      fromStorey:h,toStorey:h,cargo:{id:h?'iron_ore':'coal',progress:.5}}));
    s.stats.placed+=2;stage.setBot(22,62);
    stage.cam.yaw=0;stage.cam.pitch=.84;stage.cam.dist=110;
    refreshUI();
  });
  await page.waitForFunction(()=>[...window.__starloom.stage.sorterCenters()].length===2);
  await frame();
  const [low,high]=await page.evaluate(()=>[...window.__starloom.stage.sorterCenters()]
    .sort((a,b)=>a.sorter.fromStorey-b.sorter.fromStorey).map(({px:x,py:y})=>({x,y})));
  const tap=p=>page.touchscreen.tap(p.x,p.y);
  const color=i=>page.evaluate(i=>{
    const {state:s,stage:v}=window.__starloom;
    return v.carriers.get(s.sorters[i]).pivot.children[0].material.color.getHex();
  },i);
  const initial=await color(0);
  await tap(high);await frame();await shot('inspect');
  assert.match(await page.locator('#inspector').innerText(),/2 层 东2口.*2 层 西2口/);
  assert.equal(await color(1),0x51ffc1);assert.equal(await color(0),initial);
  await page.evaluate(()=>{
    const {state:s,refreshUI}=window.__starloom;
    s.done.push('logistics_2');s.inv={steel:2,circuit:2,coil:1};refreshUI();
  });
  await action('upgrade-sorter');await frame();
  assert.deepEqual(await page.evaluate(()=>window.__starloom.state.sorters.map(f=>f.tier??1)),[1,2]);
  assert.equal(await color(1),0x51ffc1);
  await action('close-inspector');
  await action('sorter');await frame();
  await finger('touchStart',high);await page.locator('.selection-strip').waitFor();await finger('touchEnd');
  assert.equal(await page.locator('.selection-strip [data-action=move-building]').count(),0);
  await action('detach');await frame();
  assert.deepEqual(await page.evaluate(()=>{
    const {state:s,stage:v,selected}=window.__starloom;
    return [s.sorters.map(f=>f.fromStorey),s.kits.sorter,s.inv.iron_ore,v.carriers.size,selected];
  }),[[0],2,1,1,null]);
  await action('box-select');
  await tap(low);await frame();
  const label=page.locator('#demolish span');
  assert.equal(await label.innerText(),'分拣器 ×1');
  assert.equal(await color(0),0xff304b);
  assert.ok(await page.locator('[data-action=move-group]').isDisabled());
  await action('cancel-remove');await frame();
  assert.equal(await color(0),initial);
  await action('box-select');
  await finger('touchStart',{x:low.x-16,y:low.y-14});
  await finger('touchMove',{x:low.x+16,y:low.y+14});await finger('touchEnd');
  assert.equal(await label.innerText(),'分拣器 ×1');
  await page.evaluate(()=>{window.__starloom.state.inv={iron_ore:3900};});
  await action('confirm-remove');await frame();await shot('full');
  assert.equal(await label.innerText(),'分拣器 ×1');
  assert.equal(await page.evaluate(()=>window.__starloom.state.sorters[0].cargo.id),'coal');
  await page.evaluate(()=>{window.__starloom.state.inv={};});
  await action('confirm-remove');await frame();
  assert.deepEqual(await page.evaluate(()=>{
    const {state:s,stage:v}=window.__starloom;
    return [s.sorters.length,s.kits.sorter,s.inv,Object.keys(s.tiles).length,v.carriers.size];
  }),[0,3,{coal:1},2,0]);
  assert.deepEqual(errors,[]);
  console.log('Stacked sorter inspection, long press, marquee, cancellation, full bag and retry passed.');
} catch(err) {
  await shot('error');throw err;
} finally {await browser.close();server.close();}
