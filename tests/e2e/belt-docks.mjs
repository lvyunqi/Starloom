import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';

const server=await startServer(undefined,0);
const browser=await chromium.launch({
  channel:process.env.CHROMIUM_PATH?undefined:'chrome',executablePath:process.env.CHROMIUM_PATH,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
});
const page=await browser.newPage({viewport:{width:1000,height:474},isMobile:true,hasTouch:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  const tap=id=>page.locator('[data-action="'+id+'"]').first().tap();
  await tap('start-new');await page.locator('#start-seed').fill('20261216');
  await tap('start-new-confirm');await tap('close-panel');
  await page.evaluate(()=>{
    const g=window.__starloom,s=g.state;
    g.stage.setQuality('low');s.tiles={};s.sorters=[];s._map.res.fill(null);
    for(const x of [25,27])s.tiles[x+',72']={type:'storage',x,y:72,size:2,wide:true,
      slots:x===25?{magnet:5}:{},capacity:24,stacked:0,pulse:0};
    s.inv={};s.kits={belt:7};s.stats.placed++;
    g.stage.setBot(25,75);g.stage.cam.yaw=.6;g.stage.cam.pitch=.65;g.stage.cam.dist=76;g.refreshUI();
  });
  await page.locator('[data-action="build-button"][data-id="belt"]').tap();
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const cdp=await page.context().newCDPSession(page);
  const touch=async(type,xyz)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:xyz?[
    await page.evaluate(([x,y,h=0])=>{
      const p=window.__starloom.stage.projectDir(x,y,h);
      return {x:p.px,y:p.py};
    },xyz)]:[]});
  const down=p=>touch('touchStart',p),move=p=>touch('touchMove',p),up=()=>touch('touchEnd');
  const check=async(count,dir,target='')=>{
    await frame();
    const info=await page.evaluate(()=>{
      const {anchor,summary,pathCount,reason,beltDir}=window.__starloom.ui.info;
      return {anchor,summary,pathCount,reason,beltDir};
    });
    console.log(info);
    assert.deepEqual(info.anchor,{x:25,y:73});
    assert.equal(info.pathCount,count);
    assert.equal(info.beltDir,dir);
    assert.equal(info.reason,count<=7?'':'传送带 ×'+count+' · 还缺 '+(count-7)+' 件');
    assert.equal(info.summary,'南2口出料 · 传送带 ×'+count+(target?' · '+target+'进料':''));
    assert.equal(await page.locator('#plan > span').textContent(),info.reason||info.summary);
    assert.equal(await page.locator('[data-action="confirm-line"]').isDisabled(),count>7);
  };
  const source=[25,72.83,2.6],middle=[27,72.83,2.6],left=[26.5,72.83,2.6];
  // Two side-by-side boxes. The raised middle pad projects behind the grid.
  await frame();await down(source);await move(middle);await check(9,0,'南2口');
  await move([28,73]);await check(13,1);
  await move([26.5,73.21]);await check(7,1);
  await move(source);await check(1,2);
  await move([24.5,73]);await up();await check(3,3);
  await tap('clear-plan');await frame();
  // Passing over another outlet in automatic mode must not steal the source.
  await down(source);
  for(let i=1;i<=8;i++)await move([25+i*.25,72.83,2.6]);
  await up();await check(9,0,'南2口');
  await tap('clear-plan');await tap('fine-lanes');await frame();
  // A slower swipe can pass the next source pad and the side of both cases.
  await down(source);
  for(let i=1;i<=6;i++)await move([25+i*.25,72.83,2.6]);
  await check(7,0,'南1口');
  await move([25.75,73]);await check(4,1);
  await move(source);await up();await check(1,2);
  await tap('clear-plan');await frame();
  // Re-grab the visible belt itself after overshooting an open end. At this
  // angle its ground projection is inside the neighbouring building.
  await down(source);await move([28,73]);await up();await check(13,1);
  await down([28,73,1.13]);await check(13,1);
  await move([26.25,73,1.13]);await up();await check(6,1);
  await tap('clear-plan');await frame();
  // Re-grab the target after releasing an over-budget draft and switch doors.
  await down(source);await move([25.5,73]);await move([27.5,73]);
  await move(middle);await up();await check(9,0,'南2口');
  await down(middle);await move(left);await up();await check(7,0,'南1口');
  await page.screenshot({path:'dist/check-connected-docks.png'});
  await tap('confirm-line');
  await page.waitForFunction(()=>window.__starloom.state.tiles['27,72'].slots.magnet===5);
  assert.deepEqual(await page.evaluate(()=>{
    const s=window.__starloom.state;
    return [s.kits.belt,Object.values(s.tiles).filter(t=>t.type==='belt').length,
      s.tiles['25,73'].feed,s.tiles['25,73'].dir,s.tiles['26.5,73'].dir];
  }),[0,7,2,1,0]);
  assert.deepEqual(errors,[]);
  console.log('Connected turns, overshoot, re-grab, channel switch and delivery passed');
} finally {await browser.close();server.close();}
