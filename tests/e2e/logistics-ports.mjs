import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

const server=await startServer(path.resolve('dist/web'),4183);
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'],
});
try {
  const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4183/');
  await page.waitForFunction(()=>!!window.__starloom);
  await page.locator('[data-action="start-new"]').tap();
  await page.locator('[data-action="start-new-confirm"]').tap();
  await page.locator('[data-action="close-panel"]').first().tap();
  await page.evaluate(()=>{
    const g=window.__starloom,s=structuredClone(g.state);
    s.tiles={};s.sorters=[];s.kits={belt:8,sorter:2,storage:2,smelter:1};
    s._map.res.fill(null);
    s.tiles['20,62']={type:'wind',x:20,y:62};
    s.tiles['20,60']={type:'smelter',x:20,y:60,wide:true,size:2,recipe:'smelt_iron',tier:1,inbuf:{},outbuf:{},progress:0,working:false};
    s.tiles['23,60']={type:'storage',x:23,y:60,wide:true,size:2,capacity:24,slots:{},pulse:0,stacked:0};
    g.applyLoaded(s);
    g.stage.setQuality('low');g.stage.setBot(21,62);
    g.stage.cam.yaw=0;g.stage.cam.pitch=1.1;g.stage.cam.dist=125;
  });
  await page.locator('[data-action="build-button"][data-id="belt"]').tap();
  const pos=(x,y)=>page.evaluate(([x,y])=>window.__starloom.stage.projectDir(x,y),[x,y]);
  const cdp=await page.context().newCDPSession(page);
  async function drag(x1,y1,x2,y2) {
    const a=await pos(x1,y1),b=await pos(x2,y2);
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:a.px,y:a.py}]});
    for(let i=1;i<=5;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',
      touchPoints:[{x:a.px+(b.px-a.px)*i/5,y:a.py+(b.py-a.py)*i/5}]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    return page.evaluate(()=>{const {anchor,beltDir,summary,pathCount,reason}=window.__starloom.ui.info;
      return {anchor,beltDir,summary,pathCount,reason};});
  }
  const confirm=()=>page.locator('[data-action=confirm-line]').tap();
  const clear=()=>page.locator('[data-action=clear-plan]').tap();
  const shot=name=>page.screenshot({path:'dist/logistics-'+name+'.png'});
  await page.waitForTimeout(600);
  const reverse=await drag(23,60,20,60);
  console.log('Reverse',reverse);
  assert.equal(reverse.beltDir,3);
  await clear();
  for(const start of [20,21]) {
    const draft=await drag(start,60,23,60);
    console.log('Forward',draft);
    assert.equal(draft.reason,'');
    assert.equal(draft.pathCount,1);
    assert.equal(draft.beltDir,1);
    assert.equal(draft.anchor.x,21);
    assert.match(draft.summary,/进料/);
    assert.doesNotMatch(draft.summary,/口出料/);
    if(start===20) await clear();
  }
  await shot('furnace');
  await confirm();
  assert.deepEqual(await page.evaluate(()=>{
    const s=window.__starloom.state,t=s.tiles['21,60'];
    return [t.dir,t.feed??null,s.kits.belt,s.sorters.length];
  }),[1,null,7,0]);
  await page.locator('[data-action="sorter"]').tap();
  const arm=await drag(20,60,21,60);
  assert.equal(arm.reason,'');
  await confirm();
  await page.evaluate(()=>window.__starloom.state.tiles['20,60'].outbuf.iron_ingot=1);
  await page.waitForFunction(()=>window.__starloom.state.tiles['23,60'].slots.iron_ingot===1);
  await page.locator('[data-action="cancel-build"]').tap();
  // The short beam overlaps both its furnace and the belt in screen space.
  const beam=await page.evaluate(()=>{
    const [arm]=window.__starloom.stage.sorterCenters();
    return {x:arm.px,y:arm.py};
  });
  await page.touchscreen.tap(beam.x,beam.y);
  assert.match(await page.locator('#inspector').innerText(),/熔炉 .*口 → 地面传送带/);
  await page.locator('[data-action="close-inspector"]').tap();
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[beam]});
  await page.locator('.selection-strip [data-action="detach"]').waitFor({timeout:5000});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.locator('.selection-strip [data-action="detach"]').tap();
  assert.deepEqual(await page.evaluate(()=>{
    const s=window.__starloom.state;
    return [s.sorters.length,s.kits.sorter,s.tiles['21,60'].type,s.tiles['20,60'].type];
  }),[0,2,'belt','smelter']);

  await page.evaluate(()=>{
    const g=window.__starloom,s=structuredClone(g.state);
    s.tiles={};s.sorters=[];s.kits={belt:8,sorter:2,storage:2};
    s.tiles['20,60']={type:'miner',x:20,y:60,facing:1,recipe:null,tier:1,inbuf:{},outbuf:{},progress:0,working:false};
    s.tiles['22,60']={type:'storage',x:22,y:60,wide:true,size:2,capacity:24,slots:{},pulse:0,stacked:0};
    g.applyLoaded(s);
    g.stage.setQuality('low');g.stage.setBot(21,62);
    g.stage.cam.yaw=0;g.stage.cam.pitch=1.1;g.stage.cam.dist=125;
  });
  await page.locator('[data-action="build-button"][data-id="belt"]').tap();
  await page.waitForTimeout(600);
  const short=await drag(20,60,22,60);
  console.log('Short',short);
  assert.equal(short.reason,'');
  assert.equal(short.pathCount,1);
  await shot('short-preview');
  await confirm();
  await page.evaluate(()=>window.__starloom.state.tiles['20,60'].outbuf.iron_ore=1);
  await page.waitForFunction(()=>window.__starloom.state.tiles['22,60'].slots.iron_ore===1,null,{timeout:10000});
  await shot('delivery');
  await page.locator('[data-action="cancel-build"]').tap();
  await page.evaluate(()=>{
    const g=window.__starloom,s=structuredClone(g.state);
    s.tiles={'22,60':s.tiles['22,60']};s.tiles['22,60'].slots={};
    g.applyLoaded(s);
    g.stage.setBot(21,62);g.stage.cam.yaw=0;g.stage.cam.pitch=1.1;g.stage.cam.dist=125;
  });
  await page.locator('[data-action="build-button"][data-id="belt"]').tap();
  await page.waitForTimeout(600);
  for(const y of [59,60]){
    const result=await drag(19,y,22,y);
    console.log('Parallel',result);
    assert.equal(result.reason,'');
    assert.match(result.summary,y===59?/西1口进料/:/西2口进料/);
    await confirm();
  }
  await page.evaluate(()=>{
    const t=window.__starloom.state.tiles;
    for(const y of [59,60]) t['19,'+y].items.push({id:'coal',p:0});
  });
  await page.waitForFunction(()=>window.__starloom.state.tiles['22,60'].slots.coal===2);
  await page.locator('[data-action="cancel-build"]').tap();
  await shot('parallel');
  assert.deepEqual(errors,[]);
  console.log('Belt direction, close miner/storage connection, and delivery passed');
} finally {
  await browser.close();server.close();
}
