import {chromium} from 'playwright-core';
import assert from 'node:assert/strict';
import {startServer} from './serve.mjs';

const server=await startServer(undefined,4196);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',
  executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const tap=action=>page.locator('[data-action="'+action+'"]').first().tap();
try{
  await page.goto('http://127.0.0.1:4196/');
  await tap('start-new');await tap('start-new-confirm');await tap('close-panel');
  await page.evaluate(()=>{
    const {stage:v,state:s}=window.__starloom;
    v.setQuality('low');s.tiles={};s._map.res.fill(null);
    v.cam.dist=86;v.cam.pitch=.28;v.setBot(24,72);
  });
  await page.waitForFunction(()=>window.__starloom.stage.camDistSmooth<87);
  // Run the same frame functions on a fixed clock so low GPU speed does not
  // hide a brief turn or landing pose between browser screenshots.
  const result=await page.evaluate(()=>{
    const {stage:v}=window.__starloom;
    const m=v.botModel;
    const frame=(x=0,y=0,boost=false,up=0)=>{
      v.updateBot(1/60,x,y,boost,up);
      v.updateRobotVisual(1/60);v.updateCamera(1/60);
      return {hip:m.legL.rotation.x-m.legR.rotation.x,ankle:m.ankles[0].rotation.x,
        pitch:m.body.rotation.x,roll:m.body.rotation.z,wing:m.wings[0].rotation.z,
        jet:m.jet.visible,knee:m.knees[0].rotation.x,walking:v.gait.weight,alt:v.botAlt};
    };
    const run=(n,...args)=>Array.from({length:n},()=>frame(...args));
    const idle=frame(),walk=run(70,0,1),release=frame(),rest=run(40).at(-1);
    v.setFlying(true);
    const climb=run(75,0,0,true,1).at(-1);
    const boost=run(95,0,1,true).at(-1);
    const turn=run(70,1,0,true);
    v.setFlying(false);
    const descent=run(240);
    return {idle,walk,release,rest,climb,boost,turn,descent};
  });
  const {idle,walk,release,rest,climb,boost,turn,descent}=result;
  assert.ok(walk.some(p=>p.hip>.8)&&walk.some(p=>p.hip<-.8));
  assert.ok(walk.some(p=>Math.abs(p.ankle-idle.ankle)>.25));
  assert.ok(release.walking>.7&&rest.walking<.01);
  assert.ok(climb.alt>3&&climb.jet&&climb.wing>idle.wing+.3);
  assert.ok(boost.pitch>climb.pitch+.3);
  assert.ok(turn.some(p=>Math.abs(p.roll)>.05));
  assert.ok(descent.some(p=>p.alt===0&&p.knee>idle.knee+.35));
  assert.ok(descent.at(-1).alt===0&&!descent.at(-1).jet);
  assert.deepEqual(errors,[]);
  console.log('Alternating legs, ankle movement, stop, climb, acceleration, bank and landing passed.');
}finally{await browser.close();server.close();}
