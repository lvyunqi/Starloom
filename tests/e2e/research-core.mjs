import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';
const server=await startServer(path.resolve('dist/web'),4196);
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'],
});
try {
  const page=await browser.newPage({viewport:{width:1280,height:720},isMobile:true,hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  page.on('console',m=>{if(m.type()==='error'){console.log(m.text()); errors.push(m.text());}});
  await page.goto('http://127.0.0.1:4196/');
  await page.waitForFunction(()=>!!window.__starloom);
  await page.locator('[data-action="start-new"]').tap();
  await page.locator('[data-action="start-new-confirm"]').tap();
  await page.locator('[data-action="close-panel"]').first().tap();
  await page.evaluate(()=>{
    const g=window.__starloom,s=structuredClone(g.state);
    s.time=192;s.tiles={};s.sorters=[];s.kits={...s.kits,belt:30,sorter:4,storage:4,lab:3};
    s._map.res.fill(null);
    s.done=['assembly','matrix_lab','lab_stack','energy_matrix','structure_matrix','info_matrix'];
    const add=t=>s.tiles[t.x+','+t.y]=t;
    const lab=(recipe,inbuf)=>({type:'lab',x:24,y:67,wide:true,size:4,tier:1,recipe,inbuf,outbuf:{},progress:0,working:false});
    add({...lab('blue_matrix',{coil:24,circuit:24}),floors:[lab('purple_matrix',{chip:24,silicon:24})]});
    for(const x of [21,23,25,27]) add({type:'wind',x,y:63});
    g.applyLoaded(s);g.stage.setQuality('low');g.stage.setBot(22.21,69.52);
    Object.assign(g.stage.cam,{yaw:.37,pitch:.42,dist:165});
  });
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const shot=name=>page.screenshot({path:'dist/research-'+name+'.png'});
  await frame();await frame();
  const status=()=>page.evaluate(()=>{
    const g=window.__starloom,v=g.stage,t=g.state.tiles['24,67'];
    const colors=v.powerLights.groups.filter(a=>a.tiles[0].type==='lab').map(a=>Array.from(a.mesh.instanceColor.array));
    return {running:[t.working,t.floors[0].working],colors};
  });
  const active=await status();
  assert.deepEqual(active.running,[true,true]);
  assert.equal(active.colors.length,4);
  for(const c of active.colors){
    assert.equal(c[2],1);
    assert.equal(c[5],1);
    assert.ok(c[3]>c[0]);
  }
  const picked=await page.evaluate(()=>{
    const g=window.__starloom,v=g.stage;
    return [0,1].map(i=>{
      const p=v.projectDir(24,68.62,6+31*i);
      const hit=v.pickSelection(g.state,p.px,p.py);
      return [hit?.tile?.type,hit?.storey];
    });
  });
  assert.deepEqual(picked,[['lab',0],['lab',1]]);
  await shot('low');
  await page.evaluate(()=>window.__starloom.stage.setQuality('high'));
  await frame();
  await shot('high');
  await page.evaluate(()=>{const g=window.__starloom;g.state.time=5;g.stage.setQuality('low');g.stage.setBot(25.18,69.44);Object.assign(g.stage.cam,{yaw:-.47,pitch:.43,dist:165});});
  await frame();await frame();
  await shot('night');
  await page.evaluate(()=>{
    const g=window.__starloom,s=g.state,t=s.tiles['24,67'];
    t.floors[0].inbuf={};t.floors[0].progress=0;
    g.stage.setBot(24.4,69.8);
    Object.assign(g.stage.cam,{yaw:-.44,pitch:.41,dist:165});
  });
  await frame();await frame();
  await shot('idle');
  const idle=await status();
  assert.deepEqual(idle.running,[true,false]);
  for(const c of idle.colors)assert.deepEqual(c,[...active.colors[0].slice(0,3),0,0,0]);
  await page.evaluate(()=>{
    const g=window.__starloom,s=g.state;
    s.tiles['24,71']={type:'belt',x:24,y:71,dir:1,items:[]};
    s.sorters=[{from:'24,71',to:'24,67',toStorey:1,toPort:{side:2,slot:0}}];
    s.stats.placed++;
    g.stage.setBot(27,69);
    Object.assign(g.stage.cam,{yaw:.7,pitch:.42,dist:125});
    g.stage.signature='';
    g.refreshUI();
  });
  await page.locator('[data-action=sorter]').first().tap();
  await frame();await frame();
  await shot('ports');
  const ports=await page.evaluate(()=>{
    const g=window.__starloom,v=g.stage;
    const arm=v.carriers.get(g.state.sorters[0]);
    return [arm?.endHeight,v.portHints.entries.filter(p=>p.t.type==='lab').length];
  });
  assert.deepEqual(ports,[31,24]);
  assert.deepEqual(errors,[]);
} finally {await browser.close();server.close();}
