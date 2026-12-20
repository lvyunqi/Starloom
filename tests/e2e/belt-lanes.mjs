import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';

const server=await startServer(undefined,0);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',
  executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1000,height:474},isMobile:true,hasTouch:true});
page.setDefaultTimeout(16000);
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
const tap=action=>page.locator('[data-action="'+action+'"]').first().tap();
const shot=name=>page.screenshot({path:'dist/check-'+name+'.png',animations:'disabled'});
const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
try {
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await tap('start-new');await page.locator('#start-seed').fill('20261216');
  await tap('start-new-confirm');await tap('close-panel');
  await page.evaluate(()=>{
    const g=window.__starloom,s=g.state;
    g.stage.setQuality('low');s.tiles={};s.sorters=[];s._map.res.fill(null);
    s.tiles['25,72']={type:'storage',x:25,y:72,size:2,wide:true,slots:{magnet:428},capacity:24,stacked:0,pulse:0};
    s.inv={};s.kits={belt:90};s.stats.placed++;
    for(let y=74;y<=76;y++)s.tiles['26,'+y]={type:'belt',x:26,y,dir:2,items:[]};
    g.stage.setBot(25,75);g.stage.cam.yaw=0;g.stage.cam.pitch=1.2;g.stage.cam.dist=76;g.refreshUI();
  });
  await page.waitForFunction(()=>window.__starloom.state.tiles['26,74'].items.length>=3);
  await frame();
  const sample=await page.evaluate(()=>{
    const {state:s,stage:v}=window.__starloom,c=v.cargo,l=c.labels.mesh;
    return {ids:s.tiles['26,74'].items.map(i=>i.id),count:l.count,colors:[...c.packages.instanceColor.array.slice(0,6)],uv:[...l.geometry.attributes.atlasCell.array.slice(0,6)],atlas:c.atlas.image.width};
  });
  assert(sample.ids.every(id=>id==='magnet'));
  assert(sample.colors[0]>2*sample.colors[1]);
  assert.deepEqual(sample.uv.slice(0,2),[0,5]);
  await shot('magnet');
  await page.locator('[data-action=build-button][data-id=belt]').tap();
  await frame();
  const pos=(x,y,h=0)=>page.evaluate(([x,y,h])=>{const p=window.__starloom.stage.projectDir(x,y,h);return {x:p.px,y:p.py};},[x,y,h]);
  const cdp=await page.context().newCDPSession(page);
  const touch=async(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[await p]:[]});
  const drag=async (a,b)=>{
    await touch('touchStart',pos(...a));
    for(let i=1;i<=5;i++)await touch('touchMove',pos(...a.map((v,j)=>v+(b[j]-v)*i/5)));
    await touch('touchEnd');await frame();
    const info=await page.evaluate(()=>{
      const g=window.__starloom,{anchor,reason,summary,pathCount}=g.ui.info;
      return {anchor,reason,summary,pathCount,focus:g.stage.portHints.currentFocus?.key};
    });
    console.log(info);return info;
  };
  const port=()=>pos(25,72.83,2.6);
  const checkPort=async (count)=>{
    await frame();
    const info=await page.evaluate(()=>{
      const {reason,summary,pathCount,anchor}=window.__starloom.ui.info;
      return {reason,summary,pathCount,anchor};
    });
    console.log('Outlet',info);
    assert.equal(info.reason,'');
    assert.equal(info.pathCount,count);
    assert.deepEqual(info.anchor,{x:25,y:73});
    assert.equal(info.summary,'南2口出料 · 传送带 ×'+count);
  };
  await touch('touchStart',port());
  await touch('touchMove',pos(25.75,73));
  await touch('touchEnd');await checkPort(4);
  await tap('clear-plan');await tap('fine-lanes');await frame();
  await touch('touchStart',port());
  await touch('touchMove',pos(25.75,73));
  await checkPort(4);
  await touch('touchMove',pos(25.75,74));
  await checkPort(8);
  await touch('touchMove',pos(25.25,73));
  await checkPort(2);
  await touch('touchMove',port());
  await checkPort(1);
  await touch('touchMove',pos(24.25,73));
  await touch('touchEnd');await checkPort(4);
  await shot('outlet-turn');
  await tap('clear-plan');await tap('fine-lanes');await frame();
  const first=await drag([24,73.25,0],[25.5,73.25,0]);
  assert.deepEqual(first.anchor,{x:24,y:73.25});
  assert.equal(first.pathCount,7);
  assert.equal(first.focus,undefined);
  assert.equal(first.reason,'');
  const nudge=async (...offsets)=>{
    const box=await page.locator('.belt-nudge').boundingBox();
    const pt={x:box.x+box.width/2,y:box.y+box.height/2};
    await touch('touchStart',pt);
    for(const dy of offsets)await touch('touchMove',{...pt,y:pt.y+dy});
    await touch('touchEnd');await frame();
    return page.evaluate(()=>{const {anchor,reason,pathCount}=window.__starloom.ui.info;return {anchor:{x:anchor.x,y:anchor.y},reason,pathCount}});
  };
  assert.deepEqual((await nudge(-19,0)).anchor,first.anchor);
  const edge=await nudge(-19);
  assert.equal(edge.reason,'');
  assert.deepEqual(edge.anchor,{x:24,y:73});
  assert.equal(edge.pathCount,7);
  await tap('confirm-line');await frame();
  await tap('fine-lanes');await frame();
  const lane=await drag([24,73.25,0],[25.5,73.25,0]);
  assert.deepEqual(lane.anchor,first.anchor);
  assert.equal(lane.reason,'');
  assert.match((await nudge(-19)).reason,/已有传送带|占用/);
  assert.equal((await nudge(19)).reason,'');
  await tap('confirm-line');await frame();
  const installed=await page.evaluate(()=>{
    const s=window.__starloom.state;
    return {lanes:Object.values(s.tiles).filter(t=>t.fine).map(t=>[t.y,t.items.length]),stock:s.kits.belt,rest:s.beltQuarters};
  });
  assert.equal(installed.stock,76);assert.equal(installed.rest,undefined);
  assert.deepEqual(installed.lanes,[...Array(7).fill([73,0]),...Array(7).fill([73.25,0])]);
  await page.waitForTimeout(550);
  await shot('front-lane');
  const checkTip=async (count,joined)=>{
    await frame();
    const info=await page.evaluate(()=>{const {pathCount,summary,reason}=window.__starloom.ui.info;return {pathCount,summary,reason}});
    console.log(info);
    assert.equal(info.reason,'');assert.equal(info.pathCount,count);
    assert.equal(info.summary.includes('已接入'),joined);
  };
  await touch('touchStart',pos(24,73.5));
  for(const [x,y] of [[24.25,73.5],[24.5,73.34],[24.75,73.27],[25,73.5]])await touch('touchMove',pos(x,y));
  await checkTip(5,false);
  await touch('touchMove',pos(25,73.25));await checkTip(5,true);
  await touch('touchMove',pos(25,73.5));await touch('touchMove',pos(25.25,73.5));
  await checkTip(6,false);
  await touch('touchMove',pos(25.25,73.25));await touch('touchEnd');await checkTip(6,true);
  await tap('confirm-line');await frame();
  assert.deepEqual(await page.evaluate(()=>{
    const s=window.__starloom.state;
    return [s.tiles['25.25,73.5'].dir,s.tiles['25.25,73.25'].dir];
  }),[0,1]);
  await shot('side-join');
  await tap('cancel-build');await frame();
  const at=await pos(26,75,1.3);await page.touchscreen.tap(at.x,at.y);await frame();
  assert.match(await page.locator('[data-dyn="b0"]').innerText(),/磁铁 ×/);
  await shot('inspector');
  assert.deepEqual(errors,[]);
}finally{await browser.close();server.close();}
