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
    await click('[data-action=map-reset]');
    const preview=await page.locator('[data-seed-preview]').boundingBox();
    const pane=await page.locator('.survey-info').boundingBox();
    assert.ok(preview.x+preview.width<=pane.x);
    await page.mouse.move(preview.x+preview.width/2,y);
    for(let n=0;n<4;n++)await page.mouse.wheel(0,145);
    await page.locator('[data-seed-preview][data-scale="星系"]').waitFor();
    await shot('system');
    const discs=await page.locator('[data-seed-preview] .map-label:not([hidden])').evaluateAll(els=>
      els.map(el=>({name:el.textContent,r:Number(el.dataset.radius),x:Number(el.dataset.mx),y:Number(el.dataset.my)})));
    console.log(discs);
    assert.equal(discs.length,5);
    const [star,...planets]=discs;
    for(const p of planets){
      assert.ok(star.r>p.r*1.8);
      assert.ok(Math.hypot(star.x-p.x,star.y-p.y)>star.r+p.r);
    }
    await click('[data-action=start-new-confirm]');
    await click('[data-action=close-panel]');
    await click('[data-panel=atlas]');
    const atlas=page.locator('.atlas .seed-preview-stage');
    const region=await atlas.boundingBox();
    await page.mouse.move(region.x+region.width/2,region.y+region.height/2);
    for(let n=0;n<4;n++)await page.mouse.wheel(0,145);
    await page.locator('.atlas [data-scale="星系"]').waitFor();
    await shot('atlas');
    const sun=atlas.locator('.map-label[data-index="0"]:not([data-planet])');
    assert.equal(await sun.textContent(),'太阳');
    const disc=Number(await sun.getAttribute('data-radius'));
    const lava=atlas.locator('.map-label[data-planet="1"]');
    assert.ok(disc>3*Number(await lava.getAttribute('data-radius')));
    await click('.atlas [data-action=planet][data-id="0,-1"]');
    await page.locator('.atlas [data-scale="恒星"]').waitFor();
    await shot('sun');
    await click('.atlas [data-action=close-panel]');
    await click('[data-panel=tech]');
    await shot('research');
    assert.equal(await page.locator('.tech-node').count(),40);
    assert.equal(await page.locator('.lab-map').count(),1);
    assert.equal(await page.locator('path[data-from="fusion_propulsion"][data-to="launch_vehicle"]').count(),1);
    const rail=page.locator('.lab-scroll');
    const start=await page.locator('[data-tech=matrix_lab]').boundingBox();
    const px=start.x+25,py=start.y+20;
    await page.mouse.move(px,py);
    await page.mouse.down();
    const initialTop=await rail.evaluate(el=>el.scrollTop);
    await page.mouse.move(px-140,py-65,{steps:4});
    await page.mouse.up();
    assert.ok(await rail.evaluate(el=>el.scrollLeft>100));
    const limit=await rail.evaluate(el=>el.scrollHeight-el.clientHeight);
    assert.ok(await rail.evaluate(el=>el.scrollTop)>=Math.min(limit,initialTop+55)-1);
    await click('.lab-tools [aria-label="定位选中科技"]');
    assert.ok(await rail.evaluate(el=>Math.abs(el.scrollTop-el.scrollHeight/2+el.clientHeight/2)<3));
    assert.equal(await page.locator('[data-tech=assembly]').getAttribute('aria-pressed'),'true');
    if(width<900){
      const cdp=await page.context().newCDPSession(page);
      const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
      const fingers=d=>[{id:0,x:px-d,y:py},{id:1,x:px+d,y:py}];
      const initial=await rail.evaluate(el=>el.scrollWidth);
      await touch('touchStart',fingers(35));
      await touch('touchMove',fingers(55));
      await touch('touchEnd',[]);
      assert.ok(await rail.evaluate(el=>el.scrollWidth)>initial*1.3);
    }
    const mini=await page.locator('.lab-mini').boundingBox();
    await page.mouse.click(mini.x+mini.width-2,mini.y+mini.height/2);
    assert.ok(await rail.evaluate(el=>el.scrollLeft>el.scrollWidth/2));
    await click('[data-tech=launch_vehicle]');
    await shot('rocket');
    assert.match(await page.locator('.lab-details').innerText(),/整流罩/);
    await click('.lab-details [data-id=fusion_propulsion]');
    assert.equal(await page.locator('[data-tech=fusion_propulsion]').getAttribute('aria-pressed'),'true');
    await page.mouse.click(mini.x+2,mini.y+mini.height/2);
    await page.locator('[data-tech=assembly]').tap();
    await click('[data-action=research]');
    await page.locator('.tech-node[data-state=busy]').waitFor({timeout:7000});
    assert.deepEqual(errors,[]);
    await page.close();
  }
}finally{await browser.close();srv.close();}
