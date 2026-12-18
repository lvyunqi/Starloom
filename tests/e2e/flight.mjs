import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';

const server=await startServer(path.resolve('dist/web'),4193);
const browser=await chromium.launch({
  channel:process.env.CHROMIUM_PATH?undefined:'chrome', executablePath:process.env.CHROMIUM_PATH,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader'],
});
const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
const errors=[];
p.on('pageerror',e=>{console.error(e);errors.push(e.message)});
p.setDefaultTimeout(20000);
const tap=sel=>p.locator(sel).first().tap();
const shot=name=>p.screenshot({path:'dist/flight-'+name+'.png'});
const cdp=await p.context().newCDPSession(p);
const touch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
async function point(sel,id) {
  const {x,y,width,height}=await p.locator(sel).boundingBox();
  return {x:x+width/2,y:y+height/2,id};
}
try {
  await p.goto('http://127.0.0.1:4193/');
  await tap('[data-action=start-new]');
  await tap('[data-action=start-new-confirm]');
  await tap('[data-action=close-panel]');
  await shot('ground');
  assert.equal(await p.locator('.bb-cat').last().innerText(),'全部');
  await tap('#btn-fly');
  await p.waitForFunction(()=>window.__starloom.stage.botAlt>10);
  assert.ok(await p.locator('#btn-burst').isDisabled());
  const charge=await p.evaluate(()=>window.__starloom.state.charge);
  const stick=await point('#joy-base',1),rise=await point('#btn-rise',2),boost=await point('#btn-boost',3);
  await touch('touchStart',stick);
  await touch('touchMove',{...stick,x:stick.x+45});
  await touch('touchStart',rise,boost);
  await p.waitForFunction(()=>{
    const g=window.__starloom;
    return g.joystick.value.x>.5 && g.boosting && g.stage.botAlt>20 && g.stage.verticalSpeed>5;
  });
  await shot('touch');
  await touch('touchEnd');
  await p.waitForFunction(()=>!window.__starloom.boosting && window.__starloom.stage.flightSpeed<.1);
  assert.ok(await p.evaluate(()=>window.__starloom.state.charge)<charge);
  for(const [width,height] of [[568,320],[1280,588],[844,390]]) {
    await p.setViewportSize({width,height});
    await shot('hud'+width);
    const rects=await p.locator('#actions button').evaluateAll(bs=>bs.map(b=>b.getBoundingClientRect().toJSON()));
    assert.equal(rects.length,6);
    assert.ok(rects.every(b=>b.width>=44 && b.height>=44 && b.right<=width && b.bottom<=height));
  }
  await tap('#btn-orbit');
  await p.evaluate(()=>{
    const g=window.__starloom;
    for(let i=0;i<650&&!g.stage.orbit;i++) {g.state.time+=.05;g.stage.updateBot(.05,0,0)}
    g.state.inv.coal=3;
    g.refreshUI();
  });
  assert.ok(await p.evaluate(()=>!!window.__starloom.stage.orbit));
  await p.waitForFunction(()=>{const s=window.__starloom.stage;return Math.abs(s.botGroup.position.length()-640.32-s.botAlt)<1});
  assert.ok(await p.locator('#btn-burst').isDisabled());
  assert.ok(!(await p.locator('#actions').innerText()).includes('离轨'));
  await shot('orbit');
  assert.equal(await p.locator('#btn-orbit').innerText(),'货物');
  await tap('#btn-orbit');
  await tap('[data-action=orbit-drop][data-id=coal]');
  await shot('cargo');
  await tap('[data-action=close-panel]');
  await p.evaluate(()=>{
    const g=window.__starloom;
    g.applyLoaded(structuredClone(g.state),structuredClone(g.getView()));
    g.state.time+=240;
    g.refreshUI();
  });
  await p.waitForFunction(()=>!!window.__starloom.stage.orbit);
  await shot('rendezvous');
  await tap('[data-panel=bag]');
  assert.equal(await p.locator('[data-action=orbit-pick] b').innerText(),'18m');
  await tap('[data-action=orbit-pick]');
  assert.equal(await p.evaluate(()=>window.__starloom.state.inv.coal),3);
  await tap('[data-action=close-panel]');
  assert.ok(await p.evaluate(()=>{
    const g=window.__starloom;
    g.stage.updateBot(.1,0,0,true);
    g.stage.updateBot(.1,0,0,false);
    g.state.burstCell='boost_cell';g.state.burstCount=2;
    g.refreshUI();
    return !!g.stage.orbit && !g.stage.escaped;
  }));
  await touch('touchStart',await point('#btn-boost',1));
  await p.waitForFunction(()=>window.__starloom.stage.escaped && !window.__starloom.stage.orbit);
  await touch('touchEnd');
  await p.waitForFunction(()=>!window.__starloom.stage.boosting);
  const cruise=await p.evaluate(()=>window.__starloom.stage.flightSpeed);
  assert.ok(cruise>10);
  await p.evaluate(()=>{
    const g=window.__starloom;
    g.applyLoaded(structuredClone(g.state),structuredClone(g.getView()));
    for(let i=0;i<100;i++)g.stage.updateBot(.05,0,0);
  });
  assert.ok(Math.abs(await p.evaluate(()=>window.__starloom.stage.flightSpeed)-cruise)<.01);
  await p.waitForFunction(()=>!document.querySelector('#btn-burst').disabled);
  await shot('escape');
  await tap('#btn-burst');
  await p.waitForFunction(()=>window.__starloom.stage.bursting && window.__starloom.stage.flightSpeed>55);
  await shot('burst');
  await tap('#btn-burst');
  assert.deepEqual(await p.evaluate(()=>[window.__starloom.stage.bursting,window.__starloom.state.burstCount]),[false,1]);
  await p.keyboard.down('c');
  await p.waitForFunction(()=>!window.__starloom.stage.escaped && window.__starloom.stage.verticalSpeed<0);
  await p.keyboard.up('c');
  await tap('#btn-fly');
  await p.evaluate(()=>{
    const g=window.__starloom;
    for(let i=0;i<1200&&g.stage.botAlt;i++)g.stage.updateBot(.05,0,0);
  });
  assert.equal(await p.evaluate(()=>window.__starloom.stage.botAlt),0);
  assert.deepEqual(errors,[]);
  console.log('Flight, touch controls, orbit, cargo, restore, drive and landing OK');
} catch(error) {
  await shot('error');
  console.log(await p.locator('#speed').innerText());
  throw error;
} finally {
  await browser.close();
  server.close();
}
