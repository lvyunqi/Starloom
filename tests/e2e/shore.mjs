import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';

const server=await startServer(undefined,0);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',
  executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
const tap=action=>page.locator('[data-action="'+action+'"]').first().tap();
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.addInitScript(()=>{
    window.cues=[];
    const start=AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start=function(...args){
      if(this.buffer?.sampleRate===24000)window.cues.push([this.buffer.duration,this.loop]);
      return start.apply(this,args);
    };
  });
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await tap('start-new');await page.locator('#start-seed').fill('20261216');
  await tap('start-new-confirm');await tap('close-panel');
  const results=await page.evaluate(()=>{
    const {stage:v,state:s}=window.__starloom;
    v.setQuality('low');s.tiles={};s._map.res.fill(null);v.setGround(s);
    const reset=()=>{v.restoreFlight();v.setBot(17,77);v.updateCamera(.05);v.camera.updateMatrixWorld()};
    function run(n,dir=0,lift=0){
      let stops=0;
      for(let i=0;i<n;i++){
        const fr=v.frameAt(v.surfacePoint(v.botFx,v.botFy)),b=v.screenBasis();
        const x=v.botFx;
        v.updateBot(1/60,dir*fr.east.dot(b.right),dir*fr.east.dot(b.up),false,lift);
        if(dir && x===v.botFx)stops++;
      }
      return {x:v.botFx,alt:v.botAlt,stops,hover:v.skimming,thrust:v.thrust};
    }
    reset();s.charge=0;
    const empty=run(100,1);
    reset();s.charge=60;
    const launch=run(105,1),idle=run(160),returning=run(270,-1);
    reset();run(110,1);
    const climb=run(85,0,1);
    v.setFlying(false);
    const catchWater=run(210);
    return {empty,launch,idle,returning,climb,catchWater};
  });
  console.log(results);
  const {empty,launch,idle,returning,climb,catchWater}=results;
  assert.ok(!empty.alt && empty.x>16 && empty.stops>0);
  assert.ok(launch.x<16 && launch.alt>4 && launch.thrust>0);
  assert.ok(idle.hover && Math.abs(idle.alt-5)<.05);
  assert.ok(returning.x>17 && !returning.alt && returning.stops<3);
  assert.ok(!climb.hover && climb.alt>8);
  assert.ok(catchWater.hover && Math.abs(catchWater.alt-5)<.05);
  await page.waitForFunction(()=>window.cues.some(([d,loop])=>d===1.92&&loop));
  await page.evaluate(()=>{const v=window.__starloom.stage;v.setBot(24,67);v.setFlying(false)});
  await page.waitForFunction(()=>window.cues.some(([d])=>d===.28));
  assert.deepEqual(errors,[]);
  console.log('Shore crossing, hover, climb, return, thruster loop and landing cue passed.');
}finally{await browser.close();server.close();}
