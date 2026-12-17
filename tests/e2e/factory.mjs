import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

const server = await startServer(path.resolve(process.argv[2] || 'dist/web'), 4182);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']
});
try {
  const p = await browser.newPage({ viewport: { width:844, height:390 }, isMobile:true, hasTouch:true });
  p.setDefaultTimeout(12000);
  const errors = [];
  p.on('pageerror', e => { console.error(e); errors.push(e.message); });
  const shot = name => p.screenshot({path:'dist/check-' + name + '.png'});
  const tap = (a, id) => p.locator('[data-action="'+a+'"]'+(id ? '[data-id="'+id+'"]':'')).first().tap();
  await p.goto('http://127.0.0.1:4182/');
  await tap('close-panel');
  await tap('build-button','smelter');
  await tap('place-mode','batch');
  await p.touchscreen.tap(450,177);
  await shot('batch');
  assert.equal(await p.evaluate(()=>window.__starloom.state.stats.placed),0);
  await tap('nudge','1');
  const anchor = await p.evaluate(()=>window.__starloom.ui.info.anchor);
  await tap('confirm-line');
  assert.equal(await p.evaluate(()=>window.__starloom.state.stats.placed),3);
  await tap('place-mode','precise');
  await p.touchscreen.tap(420,201);
  await shot('precise');
  assert.equal(await p.locator('.chart-icon').isVisible(), true);
  await tap('clear-plan');
  assert.equal(await p.evaluate(()=>window.__starloom.state.stats.placed),3);
  await tap('cancel-build');
  const select = offset => p.evaluate(([a,i]) => window.__starloom.select((a.x+i)%128,a.y),[anchor,offset]);
  await select(0);
  await tap('recipe','smelt_copper');
  await tap('copy-recipe');
  await select(1);
  await shot('paste');
  await tap('paste-recipe');
  assert.equal(await p.evaluate(a=>window.__starloom.state.tiles[((a.x+1)%128)+','+a.y].recipe,anchor),'smelt_copper');
  await p.evaluate(a=>{
    const g = window.__starloom;
    const s = structuredClone(g.state);
    s.tiles['1,1'] = {type:'wind',x:1,y:1};
    s.tiles['1,2'] = {type:'wind',x:1,y:2};
    s.tiles[a.x+','+a.y].outbuf = {copper_ingot:16};
    s.tiles[((a.x+1)%128)+','+a.y].inbuf = {copper_ore:8};
    s.tiles[((a.x+1)%128)+','+a.y].progress = 0.99;
    for (const [x,y,dir] of [[22,20,2],[22,21,1],[23,21,1],[24,21,1],[25,21,2],[25,22,2]]) {
      s.tiles[x+','+y]={type:'belt',x,y,dir,items:x===22?[{id:'copper_ingot',p:0.2}]:[]};
    }
    g.applyLoaded(s);
  }, anchor);
  await p.waitForTimeout(900);
  await shot('mobile');
  const canvas = p.locator('#gl');
  const first = await canvas.screenshot();
  assert.ok(first.length > 8000);
  await p.waitForTimeout(400);
  assert.notDeepEqual(await canvas.screenshot(), first);
  await p.locator('[data-panel=stats]').tap();
  await p.waitForFunction(()=>document.querySelector('#rates .rate:not(.heading)'));
  await shot('stats');
  await p.locator('#issues button').filter({hasText:'出料仓已满'}).first().tap();
  assert.match(await p.locator('#inspector').innerText(),/出料仓已满/);
  await tap('close-inspector');
  await p.setViewportSize({width:1280,height:720});
  await p.waitForTimeout(600);
  await shot('desktop');
  assert.ok((await canvas.screenshot()).length > 20000);
  await p.evaluate(()=>{
    const g=window.__starloom, s=structuredClone(g.state);
    s.tiles['17,20']={type:'miner',x:17,y:20,recipe:null,inbuf:{},outbuf:{},progress:0,working:false};
    for(let x=18;x<=22;x++) s.tiles[x+',20']={type:'belt',x,y:20,dir:1,items:[]};
    for(const y of [18,19,21,22]) s.tiles['20,'+y]={type:'belt',x:20,y,dir:2,items:[]};
    s.tiles['23,20']={type:'smelter',x:23,y:20,recipe:'smelt_iron',inbuf:{},outbuf:{},progress:0,working:false};
    g.applyLoaded(s);
    g.stage.setBot(20.5,22);
    g.stage.cam.dist=110;
    g.stage.cam.pitch=1;
    g.select(20,20);
  });
  await tap('bridge','add');
  assert.equal(await p.evaluate(()=>!!window.__starloom.state.tiles['20,20'].bridge),false);
  await tap('confirm-line');
  await tap('sorter');
  const position = (x,y) => p.evaluate(([x,y])=>window.__starloom.stage.projectDir(x,y,0),[x,y]);
  const drag = async (x1,y1,x2,y2)=>{
    const a=await position(x1,y1), b=await position(x2,y2);
    await p.mouse.move(a.px,a.py); await p.mouse.down();
    await p.mouse.move(b.px,b.py,{steps:6}); await p.mouse.up();
  };
  await drag(22,20,23,20);
  console.log(await p.locator('#plan').innerText());
  await shot('sorter');
  assert.equal(await p.evaluate(()=>window.__starloom.state.sorters?.length??0),0);
  await tap('confirm-line');
  assert.equal(await p.evaluate(()=>window.__starloom.state.sorters[0].to),'23,20');
  await tap('cancel-build');
  await p.evaluate(()=>window.__starloom.state.tiles['20,18'].items.push({id:'copper_ore',p:0.5}));
  const inspect = () => p.evaluate(()=>{
    const s = window.__starloom.state;
    return [s.time, s.tiles['17,20'].working, ...[18,19,20,21,22].map(x=>s.tiles[x+',20'].items.length), s.tiles['23,20'].inbuf];
  });
  console.log('In transit',await inspect());
  await p.waitForFunction(()=>{
    const t=window.__starloom.state.tiles;
    return t['23,20'].inbuf.iron_ore>0 && t['20,22'].items[0]?.id==='copper_ore';
  },null,{timeout:60000});
  console.log('Delivery',await inspect());
  await shot('crossing');
  await p.setViewportSize({width:844,height:390});
  await p.waitForTimeout(600);
  await shot('crossing-phone');
  const markerState = ()=>p.evaluate(()=>{
    const m=window.__starloom.stage.markers;
    return [m.children[0].count,m.children[1].count,m.children[1].instanceMatrix.array[0]];
  });
  const frame=await markerState();
  assert.ok(frame[0]>0 && frame[1]>0);
  await p.waitForTimeout(400);
  assert.notEqual(frame[2],(await markerState())[2]);
  await tap('build-button','miner');
  await tap('dir-button','1');
  const aim=async (x,y)=>{
    const a=await position(x,y);
    await p.touchscreen.tap(a.px,a.py);
    await p.waitForTimeout(400);
  };
  await aim(20,20);
  assert.equal(await p.locator('[data-action=confirm-line]').isDisabled(),true);
  await shot('invalid');
  await aim(18,21);
  console.log(await p.locator('#plan').innerText());
  await shot('fan');
  await p.setViewportSize({width:640,height:320});
  await shot('compact');
  const confirmBox=await p.locator('[data-action=confirm-line]').boundingBox();
  assert.ok(confirmBox.x+confirmBox.width<=640 && confirmBox.height>=40);
  await p.setViewportSize({width:844,height:390});
  await tap('confirm-line');
  assert.equal(await p.evaluate(()=>window.__starloom.state.tiles['18,21'].type),'miner');
  await tap('cancel-build');
  await p.evaluate(()=>window.__starloom.select(18,21));
  await tap('turn');
  assert.equal(await p.evaluate(()=>window.__starloom.state.tiles['18,21'].facing),2);
  assert.deepEqual(errors,[]);
  console.log('Factory browser checks passed',anchor);
} finally { await browser.close(); server.close(); }
