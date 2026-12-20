import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {startServer} from './serve.mjs';

const server=await startServer(undefined,0);
const browser=await chromium.launch({channel:process.env.CHROMIUM_PATH?undefined:'chrome',
  executablePath:process.env.CHROMIUM_PATH,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
page.setDefaultTimeout(15000);
const tap=action=>page.locator('[data-action="'+action+'"]').first().tap();
const shot=name=>page.screenshot({path:'dist/check-'+name+'.png',animations:'disabled'});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
try{
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await tap('start-new');await page.locator('#start-seed').fill('20261216');
  await tap('start-new-confirm');await tap('close-panel');
  page.on('pageerror',e=>console.error(e.message));
  await page.evaluate(()=>{
    const {stage:v,state:s}=window.__starloom;
    v.setQuality('low');v.setBot(24,70);v.cam.pitch=.86;v.cam.dist=112;
    s.inv={};s.kits={sorter:7};s.charge=45;
  });
  await page.waitForTimeout(1150);
  const ore=await page.evaluate(()=>{
    const {stage:v,state:s}=window.__starloom,m=s._map;
    for(let y=66;y<=74;y++)for(let x=20;x<=28;x++){
      const pt=v.projectDir(x,y,1.4),i=y*m.W+x;
      if(!m.res[i]||m.res[i]==='oil'||pt.py<90||pt.py>267||!pt.visible||v.pickTree(pt.px,pt.py)||v.pickObject(s,pt.px,pt.py))continue;
      const t=v.pickTile(pt.px,pt.py);
      if(t?.x===x&&t.y===y)return {...pt,i,id:m.res[i],before:m.amounts[i]};
    }
  });
  assert.ok(ore,'visible ore');
  await page.touchscreen.tap(ore.px,ore.py);
  await page.waitForFunction(()=>window.__starloom.stage.beam.group.visible);
  await shot('mining');
  await page.waitForFunction(id=>window.__starloom.state.inv[id]>0,ore.id);
  await page.locator('.harvest-status').tap();
  assert.equal(await page.evaluate(({id,i,before})=>{
    const {state:s}=window.__starloom;
    return before-s._map.amounts[i]===s.inv[id];
  },ore),true);
  const tree=await page.evaluate(()=>{
    const {stage:v,state:s}=window.__starloom;
    for(let y=91;y<=260;y+=5)for(let x=260;x<585;x+=6){
      const p=v.pickTree(x,y);
      if(p&&Math.hypot(p.x-v.botFx,p.y-v.botFy)<5.9&&!v.pickObject(s,x,y))return {x,y,k:p.k};
    }
  });
  assert.ok(tree,'visible canopy');
  await page.touchscreen.tap(tree.x,tree.y);
  await page.waitForFunction(k=>window.__starloom.state.felled?.[k],tree.k);
  const wood=await page.evaluate(()=>window.__starloom.state.inv.wood);
  assert.ok(wood>=2);
  await page.locator('[data-panel=bag]').tap();
  await page.locator('[data-action=pick-stack][data-id="sorter:0"]').tap();
  await shot('drop-bag');
  await page.locator('[data-action=discard][data-value="7"]').tap();
  await tap('close-panel');
  await page.waitForFunction(()=>window.__starloom.state.drops?.[0]?.alt===0);
  await page.locator('.drop-tag').first().waitFor();
  // Split the thrown stack over two nearby positions, clear of the pilot.
  await page.evaluate(()=>{
    const {state:s}=window.__starloom,d=s.drops[0];
    d.count-=3;
    s.drops.push({...d,count:3,x:d.x+.65});
  });
  await page.waitForFunction(()=>window.__starloom.state.drops.length===1);
  await page.locator('.drop-tag[data-stack-id="sorter:7"]').waitFor();
  const pose=()=>page.evaluate(()=>{
    const {stage:v,state:s}=window.__starloom,mesh=v.cargo.packages;
    const m=mesh.instanceMatrix.array;
    return {radius:Math.hypot(m[12],m[13],m[14]),axis:[m[0],m[1],m[2]],drop:{...s.drops[0]}};
  });
  const initial=await pose();
  await page.waitForFunction(({axis,radius})=>{
    const m=window.__starloom.stage.cargo.packages.instanceMatrix.array;
    return Math.abs(Math.hypot(m[12],m[13],m[14])-radius)>.12 &&
      Math.hypot(m[0]-axis[0],m[1]-axis[1],m[2]-axis[2])>.18;
  },initial);
  assert.deepEqual((await pose()).drop,initial.drop);
  await shot('dropped');
  await page.evaluate(()=>{
    const {stage:v,state:s}=window.__starloom,d=s.drops[0];
    if(d.count!==7||d.id!=='sorter'||s.kits.sorter)throw Error('discard failed');
    v.setBot(d.x,d.y);
  });
  await page.waitForFunction(()=>window.__starloom.state.kits.sorter===7);
  await page.evaluate(()=>{
    const {stage:v,state:s,refreshUI}=window.__starloom;
    v.restoreFlight(400,true,{epoch:s.time,lon:1,lat:.3,offset:0});
    refreshUI();
  });
  await page.locator('[data-panel=bag]').tap();
  await page.locator('[data-action=pick-stack][data-id="sorter:0"]').tap();
  await page.locator('[data-action=discard][data-value="7"]').tap();
  await page.waitForFunction(()=>window.__starloom.state.parcels?.[0]?.count===7);
  await shot('orbit-bag');
  await tap('orbit-pick');
  await page.waitForFunction(()=>window.__starloom.state.kits.sorter===7);
  assert.deepEqual(errors,[]);
  console.log('Mobile tap on ore, hand beam, depletion, canopy, bag discard and pickup passed.');
}finally{await browser.close();server.close();}
