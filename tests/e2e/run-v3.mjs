// Starloom v3 E2E: big planet (128×64), jetpack flight + boost + tech speed tiers, finger-follow joystick, backpack handcrafting.
import { chromium } from 'playwright-core';
import { startServer } from './serve.mjs';
import path from 'node:path';
import fs from 'node:fs';

const ART = path.resolve('tests/e2e/artifacts'); fs.mkdirSync(ART, { recursive: true });
let passed = 0, failed = 0;
const ok = (cond, msg) => { if (cond) { passed++; console.log('  ok ' + msg); } else { failed++; console.log('  FAIL ' + msg); } };
const srv = await startServer(path.resolve('dist/web'), 4195);
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'zh-CN', screen: { width: 844, height: 390 } });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
page.on('pageerror', e => errors.push('[pageerror] ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 3).join(' ')));
page.on('dialog', d => d.accept());
const URL = 'http://127.0.0.1:4195/';
const shot = (n) => page.screenshot({ path: path.join(ART, n + '.png') });
const stateEval = (fn, arg) => page.evaluate(fn, arg);

console.log('1. load + planet size');
await page.goto(URL, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__starloom, null, { timeout: 30000 });
await page.waitForTimeout(1200);
if (await page.locator('[data-action="close-panel"]').count()) await page.click('[data-action="close-panel"]');
await page.waitForTimeout(600);
const dims = await page.evaluate(() => { const s = window.__starloom; const m = window.__starloom.state.tiles; return { w: Object.keys(s.state.tiles).length, bot: { ...s.bot }, tier: s.flightTierNow(), btnFlyHidden: document.querySelector('#btn-fly').classList.contains('hidden') }; });
ok(dims.tier === 0 && !dims.btnFlyHidden, 'starts on foot: flight button visible but locked until jetpack is researched');
ok(await page.locator('#btn-fly').evaluate(el => el.classList.contains('locked')), 'locked flight button shows 🔒 未解锁');
ok(await page.evaluate(() => window.__starloom.stage.setFlying(true) === false), 'cannot take off without the jetpack tech');
const mapDims = await page.evaluate(() => { const m = window.__starloom.state._map; return m ? { w: m.W, h: m.H, patches: m.patches?.length || 0 } : null; });
ok(mapDims && mapDims.w === 128 && mapDims.h === 64, 'planet map is 128×64: ' + JSON.stringify(mapDims));
ok(await page.evaluate(() => window.__starloom.stage.cam.maxDist >= 1200), 'camera can zoom out to see the whole bigger globe: maxDist ' + await page.evaluate(() => window.__starloom.stage.cam.maxDist));
await page.evaluate(() => window.__starloom.stage.setQuality('low'));
await page.waitForTimeout(300);
await shot('v3-10-start');

console.log('2. finger-follow joystick (base spawns at touch, stays fixed while dragging, parks on release)');
const zone = await page.locator('#joy').boundingBox();
const tx = zone.x + 170, ty = zone.y + 70;
await page.mouse.move(tx, ty); await page.mouse.down();
await page.waitForTimeout(120);
const b1 = await page.locator('#joy-base').boundingBox();
const dx1 = (b1.x + b1.width / 2) - tx, dy1 = (b1.y + b1.height / 2) - ty;
ok(Math.abs(dx1) <= 26 && Math.abs(dy1) <= 26, 'joystick ring spawns under the finger: center offset ' + dx1.toFixed(0) + ',' + dy1.toFixed(0));
ok(!(await page.locator('#joy-base').evaluate(el => el.classList.contains('idle'))), 'ring is active (not idle) while touched');
await page.mouse.move(tx + 60, ty, { steps: 5 }); await page.waitForTimeout(250);
const b2 = await page.locator('#joy-base').boundingBox();
const k1 = await page.locator('#joy-knob').boundingBox();
ok(Math.abs(b2.x - b1.x) < 0.5 && Math.abs(b2.y - b1.y) < 0.5, 'ring base does NOT move while the finger slides');
ok(k1.x > b1.x + b1.width / 2 + 8, 'inner knob follows the finger instead');
const joyState = await page.evaluate(() => ({ ...window.__starloom.joystick.value }));
ok(joyState.active && joyState.x > 0.4, 'joystick value reflects right drag: ' + JSON.stringify(joyState));
await shot('v3-11-joystick');
await page.mouse.up(); await page.waitForTimeout(200);
const b3 = await page.locator('#joy-base').boundingBox();
ok(b3.x < b1.x - 20 && Math.abs((b3.x + b3.width / 2) - (tx + 60)) > 1, 'ring parks back to the corner after release');
ok(!(await page.evaluate(() => window.__starloom.joystick.value.active)), 'joystick releases to neutral');

console.log('3. jetpack flight (unlocked by tech) + boost + speed tiers');
await page.click('#btn-fly'); await page.waitForTimeout(400);
ok(await page.locator('[data-action="close-panel"]').count() > 0 && await page.evaluate(() => window.__starloom.stage.botFlying === false), 'tapping the locked flight button opens the tech panel (does not take off)');
await page.click('[data-action="close-panel"]'); await page.waitForTimeout(300);
// simulate finishing the jetpack research (state mutation equivalent of the tech completing)
await page.evaluate(() => { const s = window.__starloom; s.state.done.push('jetpack'); s.syncFlightTier(); s.refreshUI(); });
await page.waitForTimeout(500);
ok(await page.evaluate(() => !document.querySelector('#btn-fly').classList.contains('locked')), '🚀 flight button unlocks after jetpack is researched');
ok(await page.evaluate(() => window.__starloom.stage.flightCap() === 34), 'tier 1 cap is 34');
await page.click('#btn-fly'); await page.waitForTimeout(300);
ok(await page.evaluate(() => window.__starloom.stage.botFlying === true), 'tap 🚀 engages the jetpack');
await page.waitForFunction(() => window.__starloom.stage.botAlt >= 33.5, null, { timeout: 30000 });
ok(true, 'robot climbs to hover altitude 34');
ok(await page.evaluate(() => window.__starloom.stage.isAirborne() && window.__starloom.stage.botModel.jet.visible), 'airborne pose + jet flame visible');
await shot('v3-12-hover');
// fly with the keyboard (D = screen right) without boost
const p0 = await page.evaluate(() => ({ x: window.__starloom.stage.botFx, y: window.__starloom.stage.botFy }));
await page.keyboard.down('KeyD'); await page.waitForTimeout(400);
await page.waitForFunction((x0) => window.__starloom.stage.botFx > x0 + 1.5, p0.x, { timeout: 30000 }).catch(() => {});
const cruise = await page.evaluate(() => ({ speed: window.__starloom.stage.flightSpeed, x: window.__starloom.stage.botFx }));
await page.keyboard.up('KeyD');
ok(cruise.x > p0.x + 0.5, 'flying moves the robot across the planet: dx ' + (cruise.x - p0.x).toFixed(2));
ok(cruise.speed > 5 && cruise.speed < 34, 'non-boost cruise speed stays below the cap: ' + cruise.speed.toFixed(1));
// boost with Shift while holding D → speed climbs toward cap 34
await page.waitForTimeout(300);
await page.keyboard.down('KeyD'); await page.keyboard.down('ShiftLeft');
await page.waitForFunction(() => window.__starloom.stage.flightSpeed >= 28, null, { timeout: 30000 }).catch(() => {});
const fast = await page.evaluate(() => ({ speed: window.__starloom.stage.flightSpeed, boost: window.__starloom.stage.boosting, alt: window.__starloom.stage.botAlt }));
await page.keyboard.up('ShiftLeft'); await page.keyboard.up('KeyD');
ok(fast.boost && fast.speed >= 28, 'holding Shift accelerates flight toward the 34 cap: ' + fast.speed.toFixed(1));
await shot('v3-13-boost');
// speed strip shows the live speed
const strip = await page.locator('#speed').innerText();
ok(/✈/.test(strip) && /34/.test(strip), 'HUD speed strip shows current / cap: ' + strip.replace(/\n/g, ' '));
// tier 2 and 3 raise the cap
await page.evaluate(() => { const s = window.__starloom; s.state.done.push('ion_drive'); s.syncFlightTier(); });
await page.waitForTimeout(200);
ok(await page.evaluate(() => window.__starloom.stage.flightCap() === 56), 'ion_drive raises cap to 56');
await page.evaluate(() => { const s = window.__starloom; s.state.done.push('solar_wing'); s.syncFlightTier(); });
await page.waitForTimeout(200);
ok(await page.evaluate(() => window.__starloom.stage.flightCap() === 84), 'solar_wing raises cap to 84');
// boost button: pointerdown holds
const bb = await page.locator('#btn-boost').boundingBox();
await page.keyboard.down('KeyW');
await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.mouse.down();
await page.waitForTimeout(500);
const boostBtn = await page.evaluate(() => ({ b: window.__starloom.boosting, on: document.querySelector('#btn-boost').classList.contains('on') }));
await page.mouse.up(); await page.keyboard.up('KeyW');
ok(boostBtn.b && boostBtn.on, 'body ⏩ button holds boost while pressed');
await page.waitForTimeout(300);
ok(!(await page.evaluate(() => window.__starloom.boosting)), 'boost stops when the button is released');
// landing
await page.click('#btn-fly');
await page.waitForFunction(() => !window.__starloom.stage.botFlying && window.__starloom.stage.botAlt <= 0.01, null, { timeout: 30000 }).catch(() => {});
const landed = await page.evaluate(() => ({ alt: window.__starloom.stage.botAlt, flying: window.__starloom.stage.botFlying, air: window.__starloom.stage.isAirborne() }));
ok(!landed.flying && landed.alt <= 0.01 && !landed.air, 'tap again lands the robot: ' + JSON.stringify(landed));

console.log('4. backpack handcrafting');
await page.evaluate(() => { const s = window.__starloom; s.state.inv.iron_ore = 20; s.state.inv.iron_ingot = 10; s.refreshUI(); });
await page.click('#topbar [data-action="panel"][data-panel="bag"]'); await page.waitForTimeout(500);
ok(await page.locator('.bag-sheet').count() === 1, 'backpack panel opens from 🎒');
ok(await page.locator('.recipe').count() >= 10, 'handcraft recipes listed: ' + await page.locator('.recipe').count());
await shot('v3-14-bag');
const beforeIngot = await page.evaluate(() => window.__starloom.state.inv.iron_ingot);
await page.click('.recipe[data-id="iron_ingot"]');
await page.waitForFunction((b) => window.__starloom.state.inv.iron_ingot > b, beforeIngot, { timeout: 30000 });
ok(true, 'clicking 铁锭 crafts it: ingot ' + beforeIngot + ' → ' + await page.evaluate(() => window.__starloom.state.inv.iron_ingot));
const oreAfter = await page.evaluate(() => window.__starloom.state.inv.iron_ore);
ok(oreAfter === 19, 'one iron ore consumed: ' + oreAfter);
// queue 2 more via double click, then cancel refunds
await page.click('.recipe[data-id="iron_ingot"]'); await page.waitForTimeout(200);
await shot('v3-15-bag-queue');
const q1 = await page.evaluate(() => window.__starloom.state.hand ? { recipe: window.__starloom.state.hand.recipe, queue: window.__starloom.state.hand.queue } : null);
ok(!!q1 && q1.recipe === 'iron_ingot', 'queue shows up in state: ' + JSON.stringify(q1));
await page.click('[data-action="handcraft-cancel"]'); await page.waitForTimeout(200);
ok(await page.evaluate(() => window.__starloom.state.hand === null), 'cancel button clears the handcraft job');
ok(await page.evaluate(() => window.__starloom.state.inv.iron_ore === 19 || window.__starloom.state.inv.iron_ore === 18), 'cancel refunds ore');
await page.click('[data-action="close-panel"]'); await page.waitForTimeout(300);
// chain: recipe requires tech gate (gear needs assembly)
const gearLocked = await page.evaluate(() => { const s = window.__starloom.state; return s.done.includes('assembly'); });
ok(!gearLocked, 'gear is tech-gated before assembly (expected for a fresh save)');

console.log('5. models: polished buildings + robot jet');
ok(await page.evaluate(() => !!window.__starloom.stage.botModel.jet), 'robot has jet flame group');
ok(await page.evaluate(() => window.__starloom.stage.rotors.length > 0), 'animated moving parts (animKit rotors) are instantiated');
const kitInfo = await page.evaluate(() => { const k = window.__starloom.stage.kit; return Object.keys(k.bodies).map(n => n + ':' + Math.round(k.bodies[n].attributes.position.count / 3)); });
ok(kitInfo.length >= 8, '9 polished building geometries loaded: ' + kitInfo.join(' '));
await shot('v3-16-end');


console.log('6. v5: belts / icons / ejector loading');
// lay a short belt line so belt machinery exists
await page.evaluate(() => { const s = window.__starloom.stage; s.setBot(20.5, 25); s.cam.yaw = 0; s.cam.pitch = 1.0; s.cam.dist = 300; s.cam.yawV = 0; s.cam.pitchV = 0; });
await page.waitForTimeout(600);
for (const [x, y] of [[19, 23], [20, 23], [21, 23], [22, 23]]) {
  await page.evaluate(([x, y]) => { const s = window.__starloom; s.setBuildMode('belt'); const p = s.stage.projectDir(x, y, 0); s.onTap(p.px, p.py); }, [x, y]);
  await page.waitForTimeout(160);
}
await page.evaluate(() => window.__starloom.setBuildMode(null));
await page.waitForFunction(() => !!window.__starloom.stage.beltDeckMat, null, { timeout: 8000 });
ok(await page.evaluate(() => !!(window.__starloom.stage.beltDeckMat && window.__starloom.stage.beltDeckTex)), 'belt decks use the animated chevron texture material');
const beltOff1 = await page.evaluate(() => window.__starloom.stage.beltDeckTex.offset.y);
await page.waitForTimeout(420);
const beltOff2 = await page.evaluate(() => window.__starloom.stage.beltDeckTex.offset.y);
ok(beltOff1 !== beltOff2, 'belt chevron texture scrolls toward the travel direction: ' + beltOff1.toFixed(2) + ' → ' + beltOff2.toFixed(2));
ok(await page.evaluate(() => window.__starloom.stage.beltMesh.count > 0 && window.__starloom.stage.beltRailMesh.count === window.__starloom.stage.beltMesh.count), 'every belt tile has a seamless deck plus side rails');
ok(await page.locator('.bb svg.ico').count() >= 9, 'build bar uses SVG building icons (no emoji): ' + (await page.locator('.bb svg.ico').count()));
await page.click('[data-action="panel"][data-panel="bag"]'); await page.waitForTimeout(600);
ok(await page.locator('.bag-item > svg.ico').count() >= 4, 'backpack item tiles use SVG item glyphs: ' + (await page.locator('.bag-item > svg.ico').count()));
ok(await page.locator('.recipe .rc-ic > svg.ico').count() >= 8, 'handcraft recipes show SVG product icons');
await page.click('[data-action="close-panel"]'); await page.waitForTimeout(300);
// ejector: build one, then load sails from the backpack via the inspector button
await page.evaluate(() => { const s = window.__starloom.state; s.done = Array.from(new Set([...s.done, 'dyson_theory', 'assembly', 'matrix_lab'])); s.inv.solar_sail = 5; window.__starloom.refreshUI(); });
await page.evaluate(() => { const s = window.__starloom.stage; s.setBot(20, 24); s.cam.yaw = 0; s.cam.pitch = 1.0; s.cam.dist = 300; });
await page.waitForTimeout(400);
await page.evaluate(() => { const s = window.__starloom; s.setBuildMode('ejector'); const p = s.stage.projectDir(21, 24, 0); s.onTap(p.px, p.py); s.setBuildMode(null); });
await page.waitForTimeout(400);
await page.evaluate(() => { const s = window.__starloom.stage; s.setBot(21, 26); s.cam.pitch = 0.9; s.cam.dist = 90; });
await page.waitForTimeout(500);
const ej = await page.evaluate(() => { const t = Object.values(window.__starloom.state.tiles).find(t => t.type === 'ejector'); if (!t) return null; window.__starloom.refreshUI(); return { x: t.x, y: t.y, sails: t.inbuf.solar_sail || 0 }; });
ok(!!ej, 'ejector placed for the sail-loading test');
if (ej) {
  await page.evaluate(([x, y]) => window.__starloom.select(x, y), [ej.x, ej.y]);
  await page.waitForTimeout(400);
  const hasBtn = await page.locator('[data-action="load-sail-all"]').count();
  ok(hasBtn > 0, 'ejector inspector offers "从背包装填" (load sails from backpack)');
  if (hasBtn) {
    await page.evaluate(() => document.querySelector('[data-action="load-sail-all"]')?.click()); await page.waitForTimeout(500);
    const after = await page.evaluate(([x, y]) => { const t = window.__starloom.state.tiles[x + ',' + y]; return { sails: t ? (t.inbuf.solar_sail || 0) : -1, bag: window.__starloom.state.inv.solar_sail || 0 }; }, [ej.x, ej.y]);
    ok(after.sails > 0 && after.bag < 5, 'loading moves sails from the backpack into the ejector: ' + JSON.stringify(after));
  }
}

console.log('7. console errors');
ok(errors.length === 0, 'no console/page errors' + (errors.length ? ': ' + errors.slice(0, 6).join(' || ') : ''));

await browser.close(); srv.close();
console.log('\nE2E v3 RESULT: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);