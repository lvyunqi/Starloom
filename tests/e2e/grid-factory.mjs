import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

const server=await startServer(path.resolve('dist/web'),4192);
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'],
});
try {
  const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  await page.goto('http://127.0.0.1:4192/');
  await page.waitForFunction(()=>!!window.__starloom);
  await page.locator('[data-action="start-new"]').tap();
  await page.locator('[data-action="start-new-confirm"]').tap();
  await page.locator('[data-action="close-panel"]').first().tap();
  await page.evaluate(()=>{
    const g=window.__starloom,s=structuredClone(g.state);
    s.tiles={};s.sorters=[];s.kits={belt:30,sorter:4,storage:4};
    s._map.res.fill(null);
    s.tiles['21,62']={type:'wind',x:21,y:62};
    s.tiles['23,62']={type:'wind',x:23,y:62};
    s.tiles['20,60']={type:'storage',x:20,y:60,wide:true,size:2,capacity:24,slots:{iron_ingot:12},pulse:0};
    const machine={wide:true,tier:1,inbuf:{},outbuf:{},progress:0,working:false};
    s.tiles['24,60']={...machine,x:24,y:60,type:'assembler',recipe:'gear',size:4};
    s.tiles['19,64']={...machine,x:19,y:64,type:'smelter',recipe:'smelt_iron',size:2,inbuf:{}};
    s.tiles['21,64']={x:21,y:64,type:'belt',items:[{id:'iron_ore',p:.65}],dir:2};
    s.tiles['22,64']={x:22,y:64,type:'belt',items:[{id:'gear',p:.65}],dir:2};
    g.applyLoaded(s);g.stage.setQuality('low');g.stage.setBot(22,62);
    g.stage.cam.yaw=0;g.stage.cam.pitch=1.1;g.stage.cam.dist=125;
  });
  const cdp=await page.context().newCDPSession(page);
  const pos=(x,y,h=0)=>page.evaluate(([x,y,h])=>{const p=window.__starloom.stage.projectDir(x,y,h);return {x:p.px,y:p.py};},[x,y,h]);
  const finger=async(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[await p]:[]});
  const down=p=>finger('touchStart',p),move=p=>finger('touchMove',p),up=()=>finger('touchEnd');
  const tap=async p=>{const a=await p;await page.touchscreen.tap(a.x,a.y);};
  const action=id=>page.locator('[data-action="'+id+'"]').first().tap();
  const build=id=>page.locator('[data-action="build-button"][data-id="'+id+'"]').tap();
  const shot=name=>page.screenshot({path:'dist/grid-'+name+'.png'});
  const info=()=>page.evaluate(()=>{const g=window.__starloom,{reason,anchor,height,summary,moving}=g.ui.info;
    return {reason,anchor,height,summary,moving,focus:g.stage.portHints.currentFocus?.key,selected:g.selected,buildMode:g.buildMode,panel:g.ui.panel};});
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  await frame();await shot('factory');
  const drag=async(a,b)=>{
    await down(pos(...a));
    for(let j=1;j<=4;j++) await move(pos(...a.map((v,i)=>v+(b[i]-v)*j/4)));
    await up();await frame();
    console.log(await info());
  };
  // An idle hold is no longer destructive. Box selection requires an explicit tool.
  await down(pos(18,62));await page.waitForTimeout(560);await up();
  assert.equal(await page.locator('#demolish').isVisible(),false);
  await action('box-select');
  await drag([18,59,0],[21,61,0]);
  assert.equal(await page.locator('#demolish').isVisible(),true);
  await action('cancel-remove');
  await build('belt');await frame();
  for(const yaw of [0,.78,-.56]) {
    await page.evaluate(y=>{window.__lastPad=null;window.__starloom.stage.cam.yaw=y;},yaw);
    await frame();
    await page.waitForFunction(()=>{
      const pt=window.__starloom.stage.projectDir(20.83,60.5,2.6);
      const prev=window.__lastPad;
      window.__lastPad=pt;
      return prev && Math.hypot(pt.px-prev.px,pt.py-prev.py)<.05;
    });
    await drag([20.83,60.5,2.6],[22.19,61,2.6]);
    await shot('dock-'+yaw);
    const state=await info();
    assert.equal(state.reason,'');
    assert.equal(state.anchor.x,22);
    assert.equal(state.anchor.y,61);
    assert.match(state.summary,/东3口出料/);
    if(yaw!==-.56) await action('clear-plan');
  }
  await action('confirm-line');
  await action('sorter');await frame();
  await drag([22,61,1.2],[22.19,61,2.6]);
  await shot('sorter');
  assert.equal((await info()).reason,'');
  await action('confirm-line');
  await page.waitForFunction(()=>window.__starloom.state.tiles['24,60'].inbuf.iron_ingot>=1);
  await action('cancel-build');
  await page.evaluate(()=>{window.__starloom.stage.cam.yaw=0;window.__starloom.stage.setBot(21,63);});
  await frame();await shot('cargo');await action('sorter');await frame();
  await drag([21,64,1.2],[19.83,64,2.6]);
  assert.equal((await info()).reason,'');
  await action('confirm-line');
  await page.waitForFunction(()=>window.__starloom.state.tiles['19,64'].inbuf.iron_ore===1);
  await action('cancel-build');await frame();await shot('working');
  assert.deepEqual(errors,[]);
  console.log('Three camera angles, belt pickup, machine inputs, explicit selection passed');
} finally {
  await browser.close();server.close();
}
