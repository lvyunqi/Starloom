import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';
const srv=await startServer(path.resolve(process.argv[2]),4195);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
p.setDefaultTimeout(15000);
const errors=[];
p.on('pageerror',err=>{errors.push(err.message);console.log(err.message)});
const tap=(a,id)=>p.locator('[data-action="'+a+'"]'+(id?'[data-id="'+id+'"]':'')).first().tap();
const shot=name=>p.screenshot({path:'dist/check-'+name+'.png'});
try {
  await p.goto('http://127.0.0.1:4195/');
  await tap('close-panel');
  await p.evaluate(()=>{
    const g=window.__starloom,s=g.state;
    const belt=(x,y,dir,items=[])=>s.tiles[x+','+y]={type:'belt',x,y,dir,items};
    s.tiles={};
    for(const [sign,id] of [[-1,'iron_ore'],[1,'iron_ingot']]) {
      for(let i=1;i<=4;i++)belt(21,69+sign*i,sign===1?0:2,[{id,p:.65},{id,p:.18}]);
    }
    for(const x of [21,22,23,27,28]) belt(x,69,1);
    s.tiles['25,69']={type:'storage',x:25,y:69,wide:true,size:2,slots:{iron_ore:8},capacity:24,stacked:0,pulse:0};
    s.tiles['30,69']={type:'smelter',x:30,y:69,recipe:'smelt_iron',wide:true,size:2,inbuf:{},outbuf:{},progress:0,working:false};
    s.sorters=[{from:'28,69',to:'30,69'}];
    s.stats.placed+=16;
    g.stage.setBot(25,70.5);
    g.stage.cam.pitch=1.22;
    g.stage.cam.dist=114;
    g.refreshUI();
  });
  await p.waitForFunction(()=>window.__starloom.state.sorters[0].cargo?.progress>.25);
  await shot('cargo');
  const gl=p.locator('#gl');
  const frame=await gl.screenshot();
  assert.ok(frame.length>10000);
  await p.waitForTimeout(400);
  assert.notDeepEqual(frame,await gl.screenshot());
  await p.setViewportSize({width:1280,height:720});
  await p.waitForFunction(()=>{
    const s=window.__starloom.state;
    return s.tiles['30,69'].inbuf.iron_ore>=1 && s.tiles['23,69'].items.some(i=>i.p>.65);
  },null,{timeout:60000});
  await shot('cargo-wide');
  const wide=await gl.screenshot();
  assert.ok(wide.length>10000);
  await p.waitForTimeout(500);
  assert.notDeepEqual(wide,await gl.screenshot());
  const count=await p.evaluate(()=>{
    const s=window.__starloom.state;
    return Object.values(s.tiles).reduce((n,t)=>n+(t.items?.length??0)+
      Object.values(t.slots??t.inbuf??{}).reduce((a,b)=>a+b,0),Number(!!s.sorters[0].cargo));
  });
  assert.equal(count,24);
  await p.evaluate(()=>{
    const {stage,state}=window.__starloom;
    for(const t of Object.values(state.tiles)){
      if(t.type==='belt') t.items=[];
      if(t.type==='storage') t.slots={};
    }
    stage.setBot(21,70.2);
    stage.cam.dist=60;
    stage.cam.pitch=1.46;
  });
  await p.waitForTimeout(900);
  await shot('hub');
  assert.deepEqual(errors,[]);
  console.log('Junction, storage, sorter and cargo count passed',count);
} catch(e){await shot('cargo-failure');throw e;} finally {await browser.close();srv.close();}
