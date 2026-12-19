import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {startServer} from './serve.mjs';

const server=await startServer(undefined,4197);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',
  executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const tap=action=>page.locator('[data-action="'+action+'"]').first().tap();
const stats=()=>page.evaluate(()=>{
  const {stage:v,state:s}=window.__starloom;
  return {triangles:v.renderer.info.render.triangles,wind:v.windBladeMesh.count,
    bodies:v.buildingMeshes.reduce((n,m)=>n+m.count,0),
    ore:v.oreGroups.reduce((n,g)=>n+g.hiBody.count+g.loBody.count,0),
    crates:v.cargo.packages.count,rocks:v.cargo.rocks.count,
    farProduction:s.tiles['216,70'].outbuf.iron_ingot??0,time:s.time};
});
try {
  await page.goto('http://127.0.0.1:4197/');
  await tap('start-new');await tap('start-new-confirm');await tap('close-panel');
  await page.evaluate(()=>{
    const {stage:v,state:s}=window.__starloom;
    v.setQuality('low');v.setBot(24,72);v.cam.pitch=1.2;v.cam.dist=135;
    s.tiles={};
    const put=t=>s.tiles[t.x+','+t.y]=t;
    for(const x of [216,24]){
      put({type:'wind',x:x-3,y:70});
      put({type:'smelter',x,y:70,recipe:'smelt_iron',progress:0,inbuf:{iron_ore:8},outbuf:{},size:2,wide:true});
      put({type:'belt',x,y:74,dir:1,items:[{id:x===24?'gear':'iron_ore',p:.1}]});
    }
    for(let i=0;i<72;i++) {
      const x=170+i%12*3,y=84+Math.floor(i/12)*4;
      put({type:'wind',x,y});
      put({type:'belt',x,y:y+2,dir:1,items:[{id:'iron_ore',p:.4}]});
    }
    s.stats.placed+=Object.keys(s.tiles).length;
  });
  await page.waitForFunction(()=>window.__starloom.stage.windBladeMesh?.count>0);
  await page.waitForTimeout(1100);
  const here=await stats();
  console.log('Home',here);
  assert.equal(here.wind,1);
  assert.equal(here.rocks,0);assert.equal(here.crates,1);
  await page.locator('[data-panel=atlas]').tap();
  await page.locator('.atlas').waitFor();
  const opened=await stats();
  await page.waitForFunction(t=>window.__starloom.state.time>t+2.1,opened.time);
  const running=await stats();
  console.log('On map',running.time,running.farProduction);
  assert.ok(running.farProduction>opened.farProduction);
  await tap('close-panel');
  await page.evaluate(()=>window.__starloom.stage.setBot(216,72));
  await page.waitForFunction(()=>window.__starloom.stage.cargo.rocks.count===1 && window.__starloom.stage.windBladeMesh.count===1);
  const there=await stats();
  console.log('Opposite longitude',there);
  assert.equal(there.wind,1);assert.equal(there.crates,0);
  await page.evaluate(()=>window.__starloom.stage.setBot(24,72));
  await page.waitForFunction(()=>window.__starloom.stage.cargo.packages.count===1);
  assert.equal((await stats()).rocks,0);
  const hit=await page.evaluate(()=>{
    const {stage:v,state:s}=window.__starloom;
    const pick=(x,y,h)=>{
      const p=v.projectDir(x,y,h);
      return v.pickObjectDetail(s,p.px,p.py)?.tile.x;
    };
    return [pick(24,70,5),pick(24,74,1)];
  });
  assert.deepEqual(hit,[24,24]);
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
  server.close();
}
