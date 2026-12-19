import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { startServer } from './serve.mjs';

const root = path.resolve(process.env.STARLOOM_BUILD || 'dist/web');
const art = 'tests/e2e/artifacts';
fs.mkdirSync(art,{recursive:true});
const server = await startServer(root,0);
const browser = await chromium.launch({
  channel: process.env.CHROMIUM_PATH ? undefined : 'chrome', executablePath: process.env.CHROMIUM_PATH,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--autoplay-policy=user-gesture-required'],
});
try {
  const page = await browser.newPage({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
  const errors = [], downloads = [];
  page.on('pageerror', e => { console.error(e); errors.push(e.message); });
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()); });
  page.on('request', r => { if (r.url().endsWith('.ogg') && !r.url().includes('/patrol-')) downloads.push(r.url().split('/').pop()); });
  // Observe the browser's real decoder, transport and output, without replacing playback.
  await page.addInitScript(() => {
    window.media = [];
    const source = AudioContext.prototype.createMediaElementSource;
    AudioContext.prototype.createMediaElementSource = function (audio) {
      window.media.push(audio);
      window.ctx = this;
      return source.call(this,audio);
    };
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target,...args) {
      if (target === this.context.destination && this instanceof GainNode) {
        window.analyser = this.context.createAnalyser();
        connect.call(this,window.analyser);
        window.master = this;
      }
      return connect.call(this,target,...args);
    };
    window.live = () => window.media.filter(a => a.hasAttribute('src') && !a.paused);
    window.signal = () => {
      const buf = new Float32Array(window.analyser.fftSize);
      window.analyser.getFloatTimeDomainData(buf);
      return Math.max(...buf.map(Math.abs));
    };
  });
  const click = selector => page.locator(selector).tap({timeout:15000});
  const wait = (fn,arg) => page.waitForFunction(fn,arg,{timeout:23000,polling:150});
  const track = async seconds => {
    await wait(s=>live().length===1 && Math.round(live()[0].duration)===s && live()[0].loop && signal()>.002,seconds);
    console.log('playing', await page.evaluate(()=>[live()[0].duration,live()[0].currentTime,signal(),master.gain.value]));
  };
  const url = 'http://127.0.0.1:'+server.address().port+'/';
  await page.goto(url);
  await page.locator('[data-action=start-new]').waitFor();
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await page.screenshot({path:art+'/music-title.png'});
  assert.equal(downloads.length,0);
  await click('[data-action=start-new]');
  await track(192);
  await page.locator('#start-seed').fill('20261216');
  await click('[data-action=start-new-confirm]');
  await click('[data-action=close-panel]');
  await page.evaluate(()=>window.__starloom.stage.setQuality('low'));
  await click('button[data-panel=menu]');
  await page.screenshot({path:art+'/music-menu.png'});
  await page.locator('#music-volume').press('ArrowRight');
  await wait(()=>JSON.parse(localStorage['starloom.settings']).musicVolume===56);
  await click('[data-action=music-toggle]');
  await wait(()=>ctx.state==='suspended' && !live().length);
  await click('[data-action=music-toggle]');
  await track(192);
  await click('[data-action=close-panel]');
  await click('[data-panel=atlas]');
  await click('[data-action=close-panel]');
  assert.equal(await page.evaluate(()=>live().length),1);
  if(process.env.RECORD_MIX) await page.evaluate(()=>{
    const dest = ctx.createMediaStreamDestination();
    master.connect(dest);
    window.rec = new MediaRecorder(dest.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:192000});
    rec.start();
  });
  // No input here: the next track must be able to start after transient
  // activation has expired, without another tap.
  await page.evaluate(()=>window.__starloom.state.stats.delivered += 5);
  await wait(()=>live().length===2);
  await track(185);
  await click('[data-panel=atlas]');
  await track(240);
  await click('[data-action=close-panel]');
  await page.evaluate(()=>window.__starloom.state.events.push({kind:'launch', x:30,y:62}));
  await track(180);
  await page.evaluate(()=>window.__starloom.state.events.push({kind:'launch', x:30,y:62},{kind:'victory'}));
  await wait(()=>live().length===1 && live()[0].currentTime>117);
  await track(180);
  if(process.env.RECORD_MIX){
    await page.waitForTimeout(5500);
    const recording = await page.evaluate(()=>new Promise(resolve=>{
      rec.ondataavailable = e=>{
        const reader = new FileReader();
        reader.onload=()=>resolve(reader.result.split(',')[1]);
        reader.readAsDataURL(e.data);
      };
      rec.stop();
    }));
    fs.writeFileSync(art+'/music-in-game.webm',Buffer.from(recording,'base64'));
  }
  await click('[data-action=dismiss-victory]');
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await wait(()=>ctx.state==='suspended' && !live().length);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow')));
  await track(180);
  assert.equal(downloads.length,4);
  assert.equal(await page.evaluate(()=>media.length),2);
  assert.deepEqual(errors,[]);
  const cached = await page.evaluate(async()=> (await (await caches.open('starloom-music')).keys()).map(k=>k.url));
  console.log('cached',cached);
  assert.equal(cached.length,4);
  await click('button[data-panel=menu]');
  await click('[data-action=music-toggle]');
  await wait(()=>ctx.state==='suspended');
  await page.context().setOffline(true);
  await page.reload();
  await page.locator('[data-action=start-new]').waitFor();
  assert.equal(await page.locator('[data-action=music-toggle]').getAttribute('aria-pressed'),'false');
  await click('[data-action=start-continue]');
  assert.equal(await page.evaluate(()=>media.length),0);
  await click('button[data-panel=menu]');
  assert.equal(await page.locator('#music-volume').inputValue(),'56');
  await click('[data-action=music-toggle]');
  await track(192);
  await click('[data-action=close-panel]');
  await page.evaluate(()=>{live()[0].currentTime=191.5;});
  await wait(()=>live()[0].currentTime<4 && signal()>.002);
  await click('.pill.sail');
  await track(180);
  await click('#dyson-exit');
  await track(192);
  assert.deepEqual(errors,[]);
  console.log('music e2e passed');
} finally {
  await browser.close();
  server.close();
}
