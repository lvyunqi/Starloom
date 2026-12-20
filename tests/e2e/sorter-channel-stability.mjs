import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

const server=await startServer(path.resolve('dist/web'),4188);
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'],
});
try {
  const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4188/');
  await page.waitForFunction(()=>!!window.__starloom);
  await page.locator('[data-action="start-new"]').tap();
  await page.locator('[data-action="start-new-confirm"]').tap();
  await page.locator('[data-action="close-panel"]').first().tap();
  await page.evaluate(()=>{
    const g=window.__starloom,s=structuredClone(g.state);
    s.tiles={};s.sorters=[];s.kits={belt:8,sorter:4};
    s.tiles['20,60']={type:'smelter',x:20,y:60,wide:true,size:2,recipe:'smelt_iron',tier:1,inbuf:{},outbuf:{},progress:0,working:false};
    s.tiles['20,63']={type:'belt',x:20,y:63,dir:1,items:[]};
    s.tiles['19,63']={type:'belt',x:19,y:63,dir:1,items:[]};
    s.tiles['22,60']={type:'smelter',x:22,y:60,wide:true,size:2,recipe:'smelt_iron',tier:1,inbuf:{},outbuf:{},progress:0,working:false};

    g.applyLoaded(s);g.stage.setQuality('low');g.stage.setBot(24,63);
    g.stage.cam.yaw=0;g.stage.cam.pitch=1.1;g.stage.cam.dist=125;
  });
  await page.locator('[data-action="sorter"]').tap();
  const pos=(x,y,h=2.6)=>page.evaluate(([x,y,h])=>{
    const p=window.__starloom.stage.projectDir(x,y,h);return {x:p.px,y:p.py};
  },[x,y,h]);
  const cdp=await page.context().newCDPSession(page);
  const touch=async(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const source=await pos(19.5,60.83);
  const centre=await pos(20,60);
  const target=await pos(19.5,63,1.4);
  await touch('touchStart',source);await frame();
  const first=await page.evaluate(()=>window.__starloom.ui.info.summary);
  await touch('touchMove',centre);await frame();
  const throughBody=await page.evaluate(()=>({summary:window.__starloom.ui.info.summary,focus:window.__starloom.stage.portHints.currentFocus?.key,anchor:window.__starloom.ui.info.anchor}));
  await touch('touchMove',target);await frame();
  const connected=await page.evaluate(()=>window.__starloom.ui.info.summary);
  await touch('touchEnd');
  console.log({first,throughBody,connected});
  assert.match(first,/南1口/);
  assert.match(throughBody.summary,/南1口/);
  assert.match(connected,/南1口/);
  assert.equal(await page.evaluate(()=>window.__starloom.ui.info.reason),'');
  await page.locator('[data-action="confirm-line"]').tap();await frame();
  const link=await page.evaluate(()=>window.__starloom.state.sorters[0]);
  assert.equal(link.fromPort.slot,-1);
  assert.equal(link.fromPort.side,2);
  assert.ok(['19,63','20,63'].includes(link.to));
  assert.deepEqual(errors,[]);
  console.log('Sorter source remains stable while dragging across the furnace body');
} finally {
  await browser.close();server.close();
}
