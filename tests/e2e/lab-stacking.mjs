import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';

const server=await startServer(path.resolve('dist/web'),0);
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'],
});
try {
  const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  const tap=action=>page.locator('[data-action="'+action+'"]:visible').first().tap();
  await page.goto('http://127.0.0.1:'+server.address().port);
  await tap('start-new');
  await page.locator('#start-seed').fill('20261221');
  await tap('start-new-confirm');
  await page.locator('[data-action="close-panel"]').first().tap();
  await page.evaluate(()=>{
    const g=window.__starloom,s=g.state;
    s.tiles={};s.sorters=[];s.done=['assembly','matrix_lab'];s.kits={...(s.kits??{}),lab:0};
    s.tiles['22,70']={type:'lab',x:22,y:70,wide:true,size:4,tier:1,recipe:null,inbuf:{},outbuf:{},progress:0,working:false};
    g.stage.setBot(25,70);g.stage.cam.pitch=1.12;g.stage.cam.dist=130;g.stage.signature='';g.refreshUI();
  });
  await page.waitForTimeout(250);
  const point=await page.evaluate(()=>{const p=window.__starloom.stage.projectDir(22,70);return [p.px,p.py];});
  await page.touchscreen.tap(point[0],point[1]);
  const locked=page.locator('[data-action="stack-storage"]:visible').first();
  await locked.waitFor();
  assert.equal(await locked.isDisabled(),true,'stacking is visibly locked before the vertical laboratory technology');
  assert.equal((await locked.textContent()).trim(),'需研究垂直实验室');

  await page.evaluate(()=>{const g=window.__starloom;g.state.done.push('lab_stack');g.refreshUI();});
  const missingKit=page.locator('[data-action="stack-storage"]:visible').first();
  assert.equal((await missingKit.textContent()).trim(),'需研究站 ×1');
  await tap('stack-storage');
  await page.locator('#modal').waitFor({state:'visible'});
  await page.evaluate(()=>window.__starloom.ui.closePanel());
  await page.evaluate(()=>{const g=window.__starloom;g.state.kits.lab=2;g.refreshUI();});
  const stack=page.locator('[data-action="stack-storage"]:visible').first();
  await page.waitForFunction(()=>{
    const button=document.querySelector('[data-action="stack-storage"]');
    return !!button&&!button.disabled;
  });
  assert.equal(await stack.isDisabled(),false);
  await tap('stack-storage');
  await page.locator('[data-action="confirm-line"]:visible').waitFor();
  assert.match(await page.locator('#guide').innerText(),/叠加研究站/);
  await tap('confirm-line');
  const result=await page.evaluate(()=>({floors:window.__starloom.state.tiles['22,70'].floors?.length??0,kits:window.__starloom.state.kits.lab}));
  assert.deepEqual(result,{floors:1,kits:1});
  assert.deepEqual(errors,[]);
  console.log('Research-station stacking lock, touch placement and confirmation passed.');
} finally {
  await browser.close();
  server.close();
}
