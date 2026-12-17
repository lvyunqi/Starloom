import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';
const srv=await startServer(path.resolve(process.argv[2]),4187);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
p.setDefaultTimeout(15000);
const errors=[];
p.on('pageerror',err=>{errors.push(err.message);console.log(err.message)});
const tap=(a,id)=>p.locator('[data-action="'+a+'"]'+(id?'[data-id="'+id+'"]':'')).first().tap();
const shot=name=>p.screenshot({path:'dist/check-'+name+'.png'});
const aim=async(x,y)=>{
  const v=await p.evaluate(([x,y])=>window.__starloom.stage.projectDir(x,y),[x,y]);
  await p.touchscreen.tap(v.px,v.py);
};
try {
  await p.goto('http://127.0.0.1:4187/');
  await tap('close-panel');
  await p.evaluate(()=>{
    const g=window.__starloom,s=g.state;
    const machine={wide:false,recipe:null,inbuf:{},outbuf:{},working:false,progress:0};
    s.tiles={
      '22,69':{...machine,type:'miner',x:22,y:69,facing:2},
      '22,70':{type:'belt',x:22,y:70,dir:2,items:[]},
      '28,70':{...machine,type:'smelter',x:28,y:70,facing:3,recipe:'smelt_iron',wide:true,size:2}
    };
    s.stats.placed+=3;
    s.kits={belt:8,sorter:2};
    g.stage.setBot(25,72);
    g.stage.cam.pitch=1.25;g.stage.cam.dist=120;
    g.refreshUI();
  });
  await p.waitForTimeout(600);
  await tap('build-button','belt');
  const drag=async(a,b)=>{
    const pts=await p.evaluate(c=>c.map(([x,y])=>window.__starloom.stage.projectDir(x,y)),[a,b]);
    await p.mouse.move(pts[0].px,pts[0].py);
    await p.mouse.down();
    await p.mouse.move(pts[1].px,pts[1].py,{steps:12});
    await p.mouse.up();
    await p.waitForTimeout(250);
  };
  await drag([22,69],[24,70]);
  assert.equal(await p.locator('[data-action=confirm-line]').isDisabled(),false);
  await tap('clear-plan');
  await drag([22,70],[28,70]);
  await shot('outlet');
  await tap('confirm-line');
  const result=await p.evaluate(()=>{
    const {tiles,kits}=window.__starloom.state;
    return [tiles['22,70'].feed,tiles['22,70'].dir,tiles['26,70']?.dir,!!tiles['27,70'],kits.belt];
  });
  assert.deepEqual(result,[2,1,1,false,4]);
  await tap('cancel-build');
  await shot('stop');
  await tap('sorter');
  await drag([26,70],[28,70]);
  await shot('projector');
  await tap('confirm-line');
  await tap('cancel-build');
  await p.waitForTimeout(300);
  await shot('film');
  const pos=await p.evaluate(()=>window.__starloom.stage.projectDir(26.6,70));
  const clip={x:Math.round(pos.px)-9,y:Math.round(pos.py)-11,width:18,height:12};
  const beam=await p.screenshot({clip});
  await p.waitForTimeout(200);
  assert.notDeepEqual(beam,await p.screenshot({clip}));
  assert.deepEqual(await p.evaluate(()=>window.__starloom.state.sorters),[{from:'26,70',to:'28,70'}]);
  await p.setViewportSize({width:1280,height:720});
  await p.waitForTimeout(500);
  await shot('film-wide');
  const gl=p.locator('#gl');
  const frame=await gl.screenshot();
  assert.ok(frame.length>10000);
  await p.waitForTimeout(500);
  assert.notDeepEqual(frame,await gl.screenshot());
  assert.deepEqual(errors,[]);
  console.log('Elbow, stopping point, sorter and animated canvas passed');
} catch(e){await shot('outlet-failure');throw e;} finally {await browser.close();srv.close();}
