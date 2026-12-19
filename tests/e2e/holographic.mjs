import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {startServer} from './serve.mjs';

const srv=await startServer(undefined,4195);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',
  executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
const errors=[];
p.setDefaultTimeout(20000);
p.on('pageerror',error=>errors.push(error.message));
const tap=action=>p.locator('[data-action="'+action+'"]').first().tap();
const shot=name=>p.screenshot({path:'dist/holo-'+name+'.png',animations:'disabled'});
try {
  await p.goto('http://127.0.0.1:4195/');
  await tap('start-new');
  await tap('start-new-confirm');
  await tap('close-panel');
  await p.evaluate(()=>{
    const {stage,state:s}=window.__starloom;
    stage.setQuality('low');
    s.tiles={'23,70':{x:23,y:70,type:'smelter',wide:true,size:2,recipe:'smelt_iron',progress:0,inbuf:{},outbuf:{}},
      '26,70':{x:26,y:70,type:'wind'}};
    s.stats.placed+=2;
    stage.setBot(24,72);stage.cam.pitch=1.1;stage.cam.dist=122;
  });
  for (const name of ['bag','fuel','menu','stats','save','industry','tech','help']) {
    await p.evaluate(name=>{const g=window.__starloom;g.ui.openPanel(name);g.refreshUI()},name);
    await p.locator('#modal .sheet').waitFor();
    await shot(name);
    const r=await p.evaluate(()=>{
      const modal=document.querySelector('#modal');
      const sheet=modal.querySelector('.sheet');
      const panes=[...sheet.querySelectorAll('.hud-pane')].map(el=>el.getBoundingClientRect());
      const close=sheet.querySelector('[data-action=close-panel]').getBoundingClientRect();
      return {blur:getComputedStyle(modal).backdropFilter,left:sheet.getBoundingClientRect().left,
        gap:panes.length?panes[1].left-panes[0].right:0,
        accessible:close.top>=0&&close.bottom<=innerHeight&&close.right<=innerWidth,
        overflow:[...sheet.querySelectorAll('.sheet-body,.bag-left,.bag-recipes,.mech-bays')].map(el=>el.scrollWidth-el.clientWidth)};
    });
    console.log(name,r);
    assert.equal(r.blur,'none');
    assert.ok(r.overflow.every(px=>px<=1));
    assert.ok(r.accessible);
    if(name==='bag'||name==='fuel')assert.ok(r.gap>140);
    else if(name!=='tech')assert.ok(r.left>400);
    if(name==='bag'){
      assert.equal(await p.locator('.bag-recipes button').first().isEnabled(),true);
      await p.locator('[data-action=handcraft][data-id=storage]').tap();
      await p.locator('[data-action=handcraft-cancel]').first().waitFor();
      await shot('queue');
    }
    await tap('close-panel');
  }
  await p.evaluate(()=>window.__starloom.select(23,70));
  await p.locator('.machine-hud .recipes').waitFor();
  await shot('machine');
  await tap('close-inspector');
  await p.evaluate(()=>window.__starloom.select(26,70));
  await p.locator('.power-hud').waitFor();
  const dock=await p.locator('.power-hud').boundingBox();
  const thumb=await p.locator('#joy-base').boundingBox();
  assert.ok(dock.x>thumb.x+thumb.width && dock.x+dock.width<440);
  await shot('power');
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  srv.close();
}
