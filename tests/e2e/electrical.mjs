import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';
const srv=await startServer(path.resolve(process.argv[2]),4198);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
p.setDefaultTimeout(15000);
const errors=[];
p.on('console',m=>{if(m.type()==='error'&&/Shader Error|VALIDATE_STATUS|GL_INVALID/.test(m.text()))errors.push(m.text())});
p.on('pageerror',err=>{errors.push(err.message);console.log(err.message)});
const tap=(a,id)=>p.locator('[data-action="'+a+'"]'+(id?'[data-id="'+id+'"]':'')).first().tap();
const shot=name=>p.screenshot({path:'dist/check-'+name+'.png'});
const aim=async(x,y,h=6)=>{
  const v=await p.evaluate(([x,y,h])=>window.__starloom.stage.projectDir(x,y,h),[x,y,h]);
  await p.touchscreen.tap(v.px,v.py);
};
try {
  await p.goto('http://127.0.0.1:4198/');
  await tap('start-new');
  await tap('start-new-confirm');
  await tap('close-panel');
  await p.evaluate(()=>{
    const g=window.__starloom,s=g.state;
    g.stage.setQuality('low');s.tiles={};s._map.res.fill(null);

    s.tiles['24,70']={type:'wind',x:24,y:70};
    s.tiles['20,70']={type:'pole',x:20,y:70};
    s.tiles['27,70']={type:'smelter',x:27,y:70,recipe:'smelt_iron',progress:0,inbuf:{},outbuf:{},size:2,wide:true};
    s.tiles['20,73']={type:'storage',x:20,y:73,size:2,wide:true,slots:{},capacity:24,stacked:0,pulse:0};
    s.kits={pole:3};
    s.stats.placed+=4;
    g.stage.setBot(24,72);
    g.stage.cam.pitch=1.2;
    g.stage.cam.dist=135;
    g.refreshUI();
  });
  await p.waitForTimeout(650);
  await shot('network');
  await aim(24,70);
  await p.waitForTimeout(350);
  await shot('inspector');
  assert.match(await p.locator('.circuit').innerText(),/2 节点/);
  await tap('close-inspector');
  await aim(27,70);
  await p.locator('.recipes').waitFor();
  await tap('close-inspector');
  await aim(20,73);
  await p.locator('[data-dyn=bins]').waitFor();await shot('storage');
  await tap('close-inspector');
  const cdp=await p.context().newCDPSession(p);
  const press=async(type,x,y)=>{
    const pt=await p.evaluate(([x,y])=>window.__starloom.stage.projectDir(x,y),[x,y]);
    await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x:pt.px,y:pt.py}]});
  };
  await press('touchStart',20,70);
  await p.locator('.selection-strip').waitFor();
  const wired=()=>window.__starloom.stage.fields.wires.mesh.geometry.getAttribute('position')?.count>0;
  const previewWired=()=>window.__starloom.stage.fields.previewWires.mesh.geometry.getAttribute('position')?.count>0;
  await press('touchMove',18,70);
  await p.waitForFunction(()=>window.__starloom.buildMode==='pole');
  // Installed circuit links remain visible in the new HUD. The drag preview
  // has its own batch and is the signal that the placement is following the
  // finger.
  await p.waitForFunction(previewWired);
  await press('touchMove',19,70);
  await p.waitForFunction(previewWired);
  await press('touchEnd',19,70);
  await p.waitForTimeout(500);
  await shot('link');
  await tap('confirm-line');
  await p.waitForFunction(()=>window.__starloom.state.tiles['19,70']?.type==='pole');
  await p.waitForFunction(wired);
  const pulse=await p.evaluate(()=>{
    const m=window.__starloom.stage.fields.wires.mesh;
    return {type:m.material.type,positions:m.geometry.getAttribute('position')?.count,uvs:m.geometry.getAttribute('uv')?.count,time:m.material.uniforms?.uTime?.value};
  });
  assert.equal(pulse.type,'ShaderMaterial','installed circuit uses the shared flowing-pulse shader');
  assert.equal(pulse.uvs,pulse.positions,'continuous line geometry has matching flow coordinates');
  await p.waitForFunction(time=>window.__starloom.stage.fields.wires.mesh.material.uniforms.uTime.value>time,pulse.time);
  await shot('link-installed');
  await p.evaluate(()=>{
    const g=window.__starloom,s=g.state;
    for(const [x,y] of [[24,71],[23,70],[25,70]])s.tiles[x+','+y]={...s.tiles['27,70'],x,y,type:'refinery',recipe:null};
    s.stats.placed+=3;
    g.refreshUI();
  });
  await p.waitForFunction(()=>window.__starloom.stage.fields.alerts.mesh.visible);
  await shot('overload');
  await p.evaluate(()=>{window.__starloom.select(24,70);});
  await p.locator('.circuit.overload').waitFor();
  assert.match(await p.locator('.circuit').innerText(),/缺口/);
  await shot('shortage');
  assert.deepEqual(errors,[]);
  console.log('Touch, storage, long-press drag, connection range, overload and circuit inspection passed.');
} catch(e){await shot('electrical-failure');throw e;}
finally {await browser.close();srv.close();}
