import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import assert from 'node:assert/strict';
const srv=await startServer(path.resolve(process.argv[2]),4189);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
try {
 for(const native of [true,false]){
  const p=await browser.newPage({viewport:native?{width:640,height:320}:{width:1280,height:720},hasTouch:true});
  p.setDefaultTimeout(15000);
  const errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
  await p.route('**/version.json*',r=>r.fulfill({headers:{'access-control-allow-origin':'*'},json:{version:'1.8',code:21,size:4800000,sha256:'b'.repeat(64),notes:'优化传送带转向和接口提示。\n改善小屏幕下的建造操作。'}}));
  if(native) await p.addInitScript(()=>{
    window.androidBridge={};
    window.Capacitor={
      PluginHeaders:Object.entries({App:['getInfo'],Preferences:['get','set'],StarloomUpdate:['download','cancel','install']}).map(([name,methods])=>({name,methods:[...methods.map(name=>({name,rtype:'promise'})),{name:'addListener',rtype:'callback'},{name:'removeListener',rtype:'promise'}]})),
      nativeCallback(name,method,data,callback){
        if(name==='StarloomUpdate') window.progress=callback;
        return '1';
      },
      async nativePromise(name,method){
        if(method==='getInfo') return {version:'1.7',build:'20'};
        if(method==='get') return {value:null};
        if(method==='download'){
          window.progress({bytes:2880000});
          await new Promise((resolve,reject)=>{window.finish=resolve;window.fail=reject;});
        }
        if(method==='cancel') window.fail(new Error('已取消下载'));
        if(method==='install') window.installed=true;
      }
    };
  });
  await p.goto('http://127.0.0.1:4189/');
  const shot=name=>p.screenshot({path:'dist/check-'+name+'.png'});
  const open=async()=>{
    await p.locator('[data-panel=menu]').last().click();
    await p.locator('[data-action=check-update]').click();
  };
  const primary=p.locator('#updater .primary');
  if(!native) {await p.locator('[data-action=close-panel]').first().click();await open();}
  await primary.waitFor();
  await shot(native?'new-version':'web-update');
  if(native){
    await primary.click();
    await p.getByText('60%',{exact:true}).waitFor();
    await shot('updating');
    await p.locator('#updater .later').click();
    await p.locator('[data-action=close-panel]').first().click();
    await open();
    await primary.click();
    await p.getByText('60%',{exact:true}).waitFor();
    await p.evaluate(()=>window.fail(new Error('下载失败')));
    await p.getByText('重新检查',{exact:true}).click();
    await p.getByText('下载并安装',{exact:true}).click();
    await p.getByText('60%',{exact:true}).waitFor();
    await p.evaluate(()=>window.finish());
    await p.waitForFunction(()=>window.installed);
  }
  await p.locator('#updater .later').click();
  const gl=p.locator('#gl');
  const frame=await gl.screenshot();
  assert.ok(frame.length>10000);
  await p.waitForTimeout(400);
  assert.notDeepEqual(frame,await gl.screenshot());
  assert.deepEqual(errors,[]);
  console.log(native?'Android bridge simulation passed':'Web download panel passed');
  await p.close();
 }
} finally {await browser.close();srv.close();}
