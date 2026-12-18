import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';

const srv=await startServer(path.resolve('dist/web'),4187);
const art='tests/e2e/artifacts';
fs.mkdirSync(art,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH, args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{
  for(const [width,height] of [[844,390],[1280,720]]){
    const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:width<900});
    const errors=[];
    page.on('pageerror',err=>console.error(err) || errors.push(String(err)));
    page.on('console',msg=>{if(msg.type()==='error')errors.push(msg.text());});
    const shot=name=>page.screenshot({path:art+'/'+name+width+'.png'});
    await page.goto('http://127.0.0.1:4187/');
    const click=sel=>page.locator(sel).click({timeout:12000});
    await click('[data-action=start-new]');
    const box=await page.locator('[data-seed-preview]').boundingBox();
    const x=box.x+box.width/2,y=box.y+box.height/2;
    const pixels=()=>page.evaluate(async({x,y})=>{
      const gl=document.querySelector('#gl').getContext('webgl2');
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const px=new Uint8Array(80*80*4);
      gl.readPixels(Math.round(x*gl.drawingBufferWidth/innerWidth)-40,Math.round((1-y/innerHeight)*gl.drawingBufferHeight)-40,80,80,gl.RGBA,gl.UNSIGNED_BYTE,px);
      return new Set(new Uint32Array(px.buffer)).size;
    },{x,y});
    await shot('globe');
    const before=await pixels();
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+90,y+15,{steps:4});
    await page.mouse.up();
    await shot('turned');
    const after=await pixels();
    console.log(width,before,after,errors);
    assert.ok(before>30&&after>30&&before!==after);
    await click('[data-action=start-new-confirm]');
    await click('[data-action=close-panel]');
    await click('[data-panel=tech]');
    await shot('research');
    assert.equal(await page.locator('.tech-node').count(),40);
    for(const tab of await page.locator('.lab-tabs button').all()){
      await tab.click();
      assert.equal(await tab.getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.tech-node[aria-pressed=true]:visible').count(),1);
    }
    await click('[data-tech=launch_vehicle]');
    await shot('rocket');
    assert.match(await page.locator('.lab-details').innerText(),/整流罩/);
    await click('.lab-details [data-id=fusion_propulsion]');
    assert.equal(await page.locator('[data-tech=fusion_propulsion]').getAttribute('aria-pressed'),'true');
    await click('.lab-tabs [data-group="0"]');
    await click('[data-action=research]');
    await page.locator('.tech-node[data-state=busy]').waitFor({timeout:7000});
    assert.deepEqual(errors,[]);
    await page.close();
  }
}finally{await browser.close();srv.close();}
