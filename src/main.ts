// Starloom entry: wires Stage (three.js), UI, gestures, save service and the game loop.
import './styles.css';
import { factoryGuide } from './game/guide';
import { buildLine, preview, type BuildMode, type Plan } from './game/construction';
import { neighbor, changeBridge, type Direction } from './game/index';
import {
  newGame, getMap, tick, place, canPlace, remove, setRecipe, collectOutputs, setBeltDir, rotateBelt, loadEjector,
  unlocked, powerStats, canResearch, startResearch, drainEvents, techById,
  RECIPES, RECIPE_BY_BUILDING, BUILDINGS, ITEMS, TECHS, DIR_NAMES, SAIL_GOAL, MAP_W, MAP_H, START_X, START_Y,
} from './game/index';
import type { GameState, BuildingId, RecipeId, ItemId, Tile } from './game/index';
import { Stage } from './render3d/stage';
import { handcraft, cancelHandcraft } from './game/index';
import { Gestures } from './input/gestures';
import { Joystick } from './input/joystick';
import { UI, type UIInfo } from './ui';
import { getAdapter, isNative } from './platform/native';
import { SaveService } from './save/service';
import { parseEnvelope, summarize, type SaveEnvelope } from './save/envelope';

async function boot() {
  const canvas = document.getElementById('gl') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  const stage = new Stage(canvas);
  const adapter = await getAdapter();
  const save = new SaveService(adapter);
  const outcome = await save.load();
  if (outcome.suspended) save.suspended = true;
  let state: GameState = outcome.state ?? newGame();
  let victoryShown = state.flags.victory;
  let firstRun = state.flags.tutorial;

  // ---------- runtime state ----------
  let buildMode: BuildingId | null = null;
  let mode: BuildMode = 'direct';
  let anchor: { x: number; y: number } | null = null;
  let count = 3;
  let copied: RecipeId | null = null;
  let beltDir = 1;                       // 0=north(up) 1=east(right) 2=south 3=west, same order as DIRS
  let selected: { x: number; y: number } | null = null;
  let hoverTile: { x: number; y: number } | null = null;
  let ghostOk = true;
  let selectedInvalid = false;
  const lastRecipe: Partial<Record<BuildingId, RecipeId>> = {};
  let lastPowerToast = -99;
  let lastBotTile: { x: number; y: number } | null = null;
  let lastLaunchSfx = -99;

  const resize = () => {
    const w = uiRoot.clientWidth || window.innerWidth, h = uiRoot.clientHeight || window.innerHeight;
    stage.resize(w, h);
  };
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 150));
  resize();

  const getView = () => ({ yaw: stage.cam.yaw, pitch: stage.cam.pitch, dist: stage.cam.dist, bx: stage.botFx, by: stage.botFy });
  const applyView = (v: { yaw: number; pitch: number; dist: number }) => {
    stage.cam.yaw = v.yaw; stage.cam.pitch = Math.min(stage.cam.maxPitch, Math.max(stage.cam.minPitch, v.pitch));
    stage.cam.dist = Math.min(stage.cam.maxDist, Math.max(stage.cam.minDist, v.dist));
  };
  const rebuildTerrain = () => { stage.buildTerrain(getMap(state).res, state.seed); stage.signature = ''; };

  rebuildTerrain();
  syncFlightTier();
  if (outcome.view) { applyView(outcome.view); if (typeof (outcome.view as any).bx === 'number') { stage.setBot((outcome.view as any).bx, (outcome.view as any).by); } else { stage.cam.yaw = 0; } }
  stage.blocked = (x, y) => { const t = state.tiles[x + ',' + y]; return !!t && t.type !== 'belt'; };

  // ---------- helpers ----------
  function tileAt(px: number, py: number): { x: number; y: number } | null {
    if (stage.mode !== 'planet') return null;
    return stage.pickTile(px, py);
  }
  function tileAtPoint(x: number, y: number): Tile | undefined { return state.tiles[x + ',' + y]; }

  function defaultRecipeFor(type: BuildingId): RecipeId | undefined {
    const list = RECIPE_BY_BUILDING[type as 'smelter' | 'assembler' | 'lab'] || [];
    const u = unlocked(state).recipes;
    const pref = lastRecipe[type];
    if (pref && u.has(pref)) return pref;
    return list.find(r => u.has(r));
  }

  function guideText(): string {
    const tiles = Object.values(state.tiles);
    if (state.flags.victory) return '🎉 星茧完成！继续经营，或者点右上角 ☀ 看看你的戴森球';
    const task = factoryGuide(state);
    if (task) return task;
    const u = unlocked(state);
    if (u.buildings.has('assembler') && !tiles.some(t => t.type === 'assembler')) return '⑥ 建装配机做齿轮和电路板，再用传送带送进货栈';
    if (u.buildings.has('lab') && !tiles.some(t => t.type === 'lab')) return '⑦ 建「矩阵研究站」，造蓝色电磁矩阵来研究下一步';
    if (!u.buildings.has('ejector')) return '🌱 继续研究科技，最终解锁戴森球理论';
    const ejectors = tiles.filter(t => t.type === 'ejector');
    if (!ejectors.length) return '🚀 建一台电磁弹射器，再装配「太阳帆」送进去';
    return '☀ 已发射 ' + (state.dyson.sails || 0) + ' / ' + SAIL_GOAL + ' 枚太阳帆 —— 继续生产太阳帆！';
  }

  // ---------- UI ----------
  const ui = new UI(uiRoot, (action, id, value) => { void onAction(action, id, value); }, (file) => { void onFile(file); });
  const joystick = new Joystick(uiRoot.querySelector('#joy') as HTMLElement, uiRoot.querySelector('#joy-base') as HTMLElement, uiRoot.querySelector('#joy-knob') as HTMLElement);
  let boosting = false;  // pressed state of the ⏩ button
  const btnBoost = uiRoot.querySelector('#btn-boost') as HTMLElement;
  let autoPlace = false;
  let botFx = START_X, botFy = START_Y;
  let cameraMode: 'third' | 'overview' = 'third';
  let botHeading = 0;

  function plan(): Plan | null {
    return anchor && buildMode && mode !== 'direct' ? {
      type: buildMode, dir: beltDir as Direction, origin: anchor, count: mode === 'batch' ? count : 1,
      recipe: defaultRecipeFor(buildMode)
    } : null;
  }
  let planned: ReturnType<typeof preview> | null = null;
  function currentInfo(): UIInfo {
    const p = plan();
    planned = p && preview(state, p);
    return {
      mode, anchor, count, copied, reason: planned?.reason || '',
      buildMode, beltDir, selected, hoverTile, ghostOk, guide: guideText(), dysonMode: stage.mode === 'dyson',
      lastSavedISO: save.lastSavedISO, storageKind: adapter.kind, showVictory: state.flags.victory, autoPlace,
      flightUnlocked: flightTierNow() >= 1,
      flight: { tier: flightTierNow(), flying: stage.botFlying, airborne: stage.isAirborne(), speed: stage.flightSpeed, cap: stage.flightCap(), boost: boosting || joystick.boostHeld },
      hand: state.hand ? { id: state.hand.recipe, remaining: state.hand.remaining, total: state.hand.total, queue: state.hand.queue } : null,
    };
  }
  function refreshUI() { ui.updateState(state, currentInfo()); }
  /** 0..3 from completed mobility techs (jetpack → ion_drive → solar_wing). */
  function flightTierNow(): number {
    if (state.done.includes('solar_wing')) return 3;
    if (state.done.includes('ion_drive')) return 2;
    if (state.done.includes('jetpack')) return 1;
    return 0;
  }
  function syncFlightTier() { stage.setFlightTier(flightTierNow()); }

  function clampSelection() {
    if (selected && !state.tiles[selected.x + ',' + selected.y]) selected = null;
  }

  // ---------- actions ----------
  function toggleBuild(id: BuildingId | undefined) {
    if (!id || !BUILDINGS[id]) return;
    if (stage.mode === 'dyson') setDyson(false);
    anchor = null;
    if (buildMode === id) { buildMode = null; autoPlace = false; holdInvalid(null); }
    else {
      if (!unlocked(state).buildings.has(id)) { ui.toast('尚未解锁：' + BUILDINGS[id].name, 'warn'); return; }
      buildMode = id; selected = null; holdInvalid(null);
      if (id === 'assembler' || id === 'lab' || id === 'smelter') {
        const rec = defaultRecipeFor(id);
        if (rec) ui.toast('已选择 ' + BUILDINGS[id].short + '（' + RECIPES[rec].name + '），点地图放置');
      }
    }
    refreshUI();
  }
  const setBoost = (v: boolean) => { boosting = v; btnBoost.classList.toggle('on', v); };
  btnBoost.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); setBoost(true); try { btnBoost.setPointerCapture(e.pointerId); } catch { /* */ } });
  const endBoost = (e: Event) => { void e; setBoost(false); };
  btnBoost.addEventListener('pointerup', endBoost); btnBoost.addEventListener('pointercancel', endBoost); btnBoost.addEventListener('lostpointercapture', endBoost);
  btnBoost.addEventListener('contextmenu', (e) => e.preventDefault());

  let _invalid: { x: number; y: number; reason: string } | null = null;
  function holdInvalid(v: { x: number; y: number; reason: string } | null) { _invalid = v; }

  function tryBuild(tx: number, ty: number): boolean {
    if (!buildMode) return false;
    let opts: any = {};
    if (buildMode === 'belt') opts = { dir: beltDir };
    else if (['smelter', 'assembler', 'lab'].includes(buildMode)) { opts = { recipe: defaultRecipeFor(buildMode) ?? null }; }
    const r = place(state, buildMode, tx, ty, opts);
    if (!r.ok) {
      if (r.reason && (!_invalid || _invalid.x !== tx || _invalid.y !== ty || _invalid.reason !== r.reason)) ui.toast(r.reason, 'warn');
      holdInvalid({ x: tx, y: ty, reason: r.reason || '' });
      refreshUI();
      return false;
    }
    holdInvalid(null);
    stage.placePulse(tx, ty, buildMode === 'belt' ? 0x6ff2ff : 0xffd27a);
    if (buildMode !== 'belt') save.markDirty();
    else save.markDirty();
    refreshUI();
    return true;
  }

  function paintTo(px: number, py: number, prev: { x: number; y: number } | null): { x: number; y: number } | null {
    if (buildMode !== 'belt') return prev;
    const t = tileAt(px, py);
    if (!t) return prev;
    if (!prev) { tryBuild(t.x, t.y); return t; }
    if (prev.x === t.x && prev.y === t.y) return prev;
    // walk from prev toward t one cardinal step at a time (handles fast diagonal / skipped samples)
    let cur = prev;
    let steps = 0;
    while ((cur.x !== t.x || cur.y !== t.y) && steps < 48) {
      let dx = t.x - cur.x; if (dx > MAP_W / 2) dx -= MAP_W; if (dx < -MAP_W / 2) dx += MAP_W;
      const dy = t.y - cur.y;
      const stepX = Math.abs(dx) >= Math.abs(dy) && dx !== 0 ? Math.sign(dx) : 0;
      const stepY = stepX === 0 && dy !== 0 ? Math.sign(dy) : 0;
      if (stepX === 0 && stepY === 0) break;
      const dir = stepX !== 0 ? (stepX > 0 ? 1 : 3) : (stepY > 0 ? 2 : 0);
      const nextX = (cur.x + stepX + MAP_W) % MAP_W, nextY = cur.y + stepY;
      if (nextY < 0 || nextY >= MAP_H) break;
      beltDir = dir;
      // previous belt turns toward the new tile (only if the new tile gets placed)
      const pb = state.tiles[cur.x + ',' + cur.y];
      const existing = state.tiles[nextX + ',' + nextY];
      if (existing) {
        if (existing.type === 'belt') {
          if (existing.dir !== dir) { const rr = setBeltDir(state, nextX, nextY, dir); if (rr.ok) stage.signature = ''; }
          if (pb && pb.type === 'belt' && pb.dir !== dir) { const rr = setBeltDir(state, cur.x, cur.y, dir); if (rr.ok) stage.signature = ''; }
          cur = { x: nextX, y: nextY }; steps++; continue;
        }
        return cur; // blocked by a building → stop the stroke here
      }
      const r = place(state, 'belt', nextX, nextY, { dir });
      if (!r.ok) return cur;
      stage.placePulse(nextX, nextY, 0x6ff2ff);
      if (pb && pb.type === 'belt' && pb.dir !== dir) { const rr = setBeltDir(state, cur.x, cur.y, dir); if (rr.ok) stage.signature = ''; }
      stage.signature = '';
      refreshUI();
      cur = { x: nextX, y: nextY }; steps++;
    }
    return cur;
  }

  let paintLast: { x: number; y: number } | null = null;
  let painting = false;

  function onTap(px: number, py: number) {
    if (stage.mode === 'dyson') return;
    const t = tileAt(px, py);
    if (buildMode) {
      if (!t) { if (buildMode === 'miner') ui.toast('要点在矿脉上', 'warn'); return; }
      if (mode !== 'direct') { anchor = t; refreshUI(); return; }
      if (buildMode === 'belt') { tryBuild(t.x, t.y); }
      else tryBuild(t.x, t.y);
      return;
    }
    if (!t) { selected = null; refreshUI(); return; }
    if (state.tiles[t.x + ',' + t.y]) { selected = t; refreshUI(); }
    else { selected = null; refreshUI(); }
  }

  // ---------- gestures ----------
  const gestures = new Gestures(canvas, {
    onTap,
    onOrbit: (dx, dy) => { if (stage.mode === 'planet') stage.cam.rotate(dx, dy); },
    onPinch: (factor) => { if (stage.mode === 'planet') stage.cam.zoomBy(1 / factor); },
    onWheel: (deltaY) => { if (stage.mode === 'planet') stage.cam.zoomBy(1 + deltaY * 0.0012); },
    onPaintStart: (px, py) => { if (buildMode === 'belt' && mode === 'direct' && stage.mode === 'planet') { painting = true; paintLast = null; paintLast = paintTo(px, py, null); } },
    onPaintMove: (px, py) => { if (painting) paintLast = paintTo(px, py, paintLast); },
    onPaintEnd: () => { painting = false; paintLast = null; save.markDirty(); refreshUI(); },
    onHover: (px, py) => { if (window.matchMedia('(pointer: fine)').matches) { hoverTile = tileAt(px, py); } },
    onHoverEnd: () => { hoverTile = null; },
    isPaintMode: () => buildMode === 'belt' && mode === 'direct' && stage.mode === 'planet',
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const tg = (e.target as HTMLElement | null)?.tagName; if (tg === 'INPUT' || tg === 'TEXTAREA') return;
    if (e.code === 'Space') { e.preventDefault(); void onAction('fly'); }
  });
  function setDyson(on: boolean) {
    stage.mode = on ? 'dyson' : 'planet';
    if (on) { anchor = null; autoPlace = false; buildMode = null; selected = null; ui.closePanel(); }
    refreshUI();
  }

  function applyLoaded(newState: GameState, view?: { yaw: number; pitch: number; dist: number; bx?: number; by?: number }) {
    state = newState;
    anchor = null; autoPlace = false; copied = null; mode = 'direct';
    for (const k of Object.keys(lastRecipe)) delete lastRecipe[k as BuildingId];
    state.events = [];
    if (state.hand === undefined) state.hand = null;
    syncFlightTier();
    if (!state.dyson) state.dyson = { sails: 0 };
    if (!state.stats) state.stats = { placed: 0, removed: 0, delivered: 0, launched: 0 };
    if (!state.active) state.active = null;
    if (!state.flags) state.flags = { victory: false, victoryAt: null, tutorial: false };
    victoryShown = !!state.flags.victory;
    buildMode = null; selected = null; hoverTile = null; holdInvalid(null); painting = false;
    rebuildTerrain();
    if (view) { applyView(view); if (typeof view.bx === 'number' && typeof view.by === 'number') stage.setBot(view.bx, view.by); }
    stage.cam.yawV = 0; stage.cam.pitchV = 0;
    refreshUI();
  }

  async function doResearch(id: string) {
    const r = startResearch(state, id);
    if (!r.ok) { ui.toast(r.reason || '无法研究', 'warn'); return; }
    save.markDirty(); refreshUI();
    ui.toast('开始研究：' + (techById(id)?.name || id));
  }

  let lastImportSummary = '';
  async function importText(text: string) {
    const r = parseEnvelope(text);
    if (!r.ok || !r.env) { ui.toast('导入失败：' + (r.reason || '存档无效'), 'warn'); return; }
    const env = r.env;
    const s = summarize(env);
    const msg = '导入这份存档？\n\n保存时间：' + new Date(s.savedAt).toLocaleString() + '\n游玩时长：' + s.minutes + ' 分钟\n建筑：' + s.buildings + ' 座\n戴森球：' + s.sails + ' / ' + SAIL_GOAL + '\n已完成科技：' + s.techs + ' 项\n\n当前进度会先写入备份。';
    if (!window.confirm(msg)) return;
    const ok = await save.installEnvelope(env, state, getView());
    if (!ok) { ui.toast('写入存档失败：' + (save.lastError || ''), 'warn'); return; }
    applyLoaded(JSON.parse(JSON.stringify(env.game)), env.view);
    ui.closePanel();
    ui.toast('已导入存档（种子 ' + env.game.seed + '）', 'good');
  }
  async function onFile(file: File) {
    try { const text = await file.text(); await importText(text); }
    catch (e) { ui.toast('读取文件失败：' + String((e as Error)?.message || e), 'warn'); }
  }

  function downloadFile(name: string, text: string) {
    const blob = new Blob([text], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async function onAction(action: string, id?: string, _value?: string) {
    if (action !== 'close-panel' && action !== 'panel') (ui as any).lastState = state;
    switch (action) {
      case 'build-button': toggleBuild(id as BuildingId); break;
      case 'inspect-issue': {
        const t = id && state.tiles[id];
        if (!t) break;
        ui.closePanel(); anchor = null; autoPlace = false; buildMode = null;
        selected = { x: t.x, y: t.y };
        refreshUI(); break;
      }
      case 'place-mode':
        mode = id as BuildMode; anchor = null; autoPlace = false; holdInvalid(null); refreshUI(); break;
      case 'nudge':
        if (anchor) anchor = neighbor(anchor.x, anchor.y, Number(id)) ?? anchor;
        refreshUI(); break;
      case 'quantity':
        count = Math.max(2, Math.min(12, count + Number(id))); refreshUI(); break;
      case 'confirm-line': {
        const p = plan(); if (!p) break;
        const result = buildLine(state, p);
        if (result.reason) ui.toast(result.reason, 'warn');
        else {
          for (const t of result.cells) stage.placePulse(t.x, t.y, 0x6ff2ff);
          save.markDirty(); anchor = null; ui.haptic();
        }
        refreshUI(); break;
      }
      case 'clear-plan': anchor = null; refreshUI(); break;
      case 'copy-recipe': {
        const t = selected && tileAtPoint(selected.x, selected.y);
        if (t && 'recipe' in t && t.recipe) {
          copied = t.recipe; lastRecipe[t.type] = copied;
          ui.toast('已复制' + RECIPES[copied].name + '，新建同类机器也会沿用'); refreshUI();
        }
        break;
      }
      case 'cancel-build': anchor = null; autoPlace = false; buildMode = null; holdInvalid(null); refreshUI(); break;
      case 'dir-button': beltDir = Number(id); refreshUI(); break;
      case 'research': await doResearch(id!); break;
      case 'paste-recipe':
      case 'recipe': {
        if (action === 'paste-recipe') id = copied ?? undefined;
        if (!id) break;
        if (!selected) break;
        const t = state.tiles[selected.x + ',' + selected.y]; if (!t) break;
        if ('recipe' in t && t.recipe === id) break;
        const r = setRecipe(state, selected.x, selected.y, id as RecipeId);
        if (!r.ok) { ui.toast(r.reason || '不能生产该配方', 'warn'); break; }
        stage.signature = '';
        if (['smelter', 'assembler', 'lab'].includes(t.type)) lastRecipe[t.type as BuildingId] = id as RecipeId;
        save.markDirty(); refreshUI();
        break;
      }
      case 'collect': if (selected) { const r = collectOutputs(state, selected.x, selected.y); if (r.ok) { ui.toast(r.collected ? '收取了 ' + r.collected + ' 件物品' : '没有可收取的物品'); save.markDirty(); refreshUI(); } } break;
      case 'load-sail': if (selected) { const r = loadEjector(state, selected.x, selected.y, 1); if (r.ok) { ui.toast('装填 1 枚太阳帆 → ' + ((state.tiles[selected.x + ',' + selected.y] as any)?.inbuf?.solar_sail ?? 0) + ' / 40', 'good'); save.markDirty(); refreshUI(); } else ui.toast(r.reason || '无法装填', 'warn'); } break;
      case 'load-sail-all': if (selected) { const r = loadEjector(state, selected.x, selected.y, 40); if (r.ok) { ui.toast('装填 ' + r.loaded + ' 枚太阳帆', 'good'); save.markDirty(); refreshUI(); } else ui.toast(r.reason || '无法装填', 'warn'); } break;
      case 'remove-building': if (selected) { const r = remove(state, selected.x, selected.y); if (r.ok) { ui.toast('已拆除，材料已退回库存'); selected = null; save.markDirty(); refreshUI(); } } break;
      case 'rotate-belt': if (selected) { rotateBelt(state, selected.x, selected.y); stage.signature = ''; save.markDirty(); refreshUI(); } break;
      case 'bridge': {
        const t = selected && tileAtPoint(selected.x, selected.y);
        if (!t || t.type !== 'belt') break;
        const r = changeBridge(state, t, id as 'add'|'remove'|'reverse');
        if (!r.ok) ui.toast(r.reason || '无法修改跨线桥', 'warn');
        else { stage.signature = ''; save.markDirty(); refreshUI(); }
        break;
      }
      case 'close-inspector': selected = null; refreshUI(); break;
      case 'close-panel': ui.closePanel(); if (state.flags.tutorial) { state.flags.tutorial = false; firstRun = false; save.markDirty(); } refreshUI(); break;
      case 'save-now': save.suspended = false; await save.saveNow(state, getView()); ui.toast(save.lastError ? '保存失败：' + save.lastError : '已保存', save.lastError ? 'warn' : 'good'); refreshUI(); break;
      case 'export-file': {
        const text = await save.exportText(state, getView());
        const d = new Date(); const pad = (n: number) => String(n).padStart(2, '0');
        const name = 'starloom-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + '.starloom.json';
        if (isNative()) {
          try { const { Share } = await import('@capacitor/share'); await Share.share({ title: '星茧存档', text, dialogTitle: '分享存档' }); ui.toast('已打开分享面板', 'good'); }
          catch (e) { await navigator.clipboard?.writeText(text).catch(() => {}); ui.toast('已复制存档到剪贴板', 'good'); }
        } else { downloadFile(name, text); ui.toast('已导出：' + name, 'good'); }
        break;
      }
      case 'export-copy': {
        const text = await save.exportText(state, getView());
        try { await navigator.clipboard.writeText(text); ui.toast('存档文本已复制到剪贴板', 'good'); }
        catch { ui.toast('复制失败，请使用导出文件', 'warn'); }
        break;
      }
      case 'import-text': {
        const ta = document.getElementById('import-text') as HTMLTextAreaElement | null;
        await importText(ta?.value || '');
        break;
      }
      case 'reset-game': {
        if (!window.confirm('重置进度？当前工厂与科技会被清空，且不能撤销。')) break;
        await save.resetAll();
        applyLoaded(newGame());
        ui.closePanel(); ui.toast('已重置，新的星球在等你'); break;
      }
      case 'toggle-dyson': setDyson(stage.mode !== 'dyson'); break;
      case 'fly': {
        const wasFlying = stage.botFlying;
        if (!stage.setFlying(!wasFlying)) { ui.toast('还没有喷气背包 —— 先点 ⚛ 研究「喷气背包」', 'warn'); ui.openPanel('tech'); break; }
        if (wasFlying) { ui.toast('降落中…'); }
        else ui.toast('喷气背包启动 · 按住 ⏩ 或 Shift 加速');
        stage.landDenied = false;
        refreshUI();
        break;
      }
      case 'handcraft': {
        const r = handcraft(state, id as ItemId);
        if (!r.ok) ui.toast(r.reason || '无法合成', 'warn'); else { save.markDirty(); ui.haptic(); }
        refreshUI();
        break;
      }
      case 'handcraft-cancel': cancelHandcraft(state); save.markDirty(); refreshUI(); break;
      case 'panel-refresh': refreshUI(); break;
      case 'auto-place': mode = 'direct'; anchor = null; autoPlace = !autoPlace; if (autoPlace && !buildMode) { ui.toast('先选一个建筑，再开自动放置', 'warn'); autoPlace = false; } else ui.toast(autoPlace ? '自动放置已开：机器人走到哪就放到哪' : '自动放置已关'); refreshUI(); break;
      case 'view-dyson': ui.closePanel(); setDyson(true); break;
      case 'dismiss-victory': victoryShown = true; ui.closePanel(); refreshUI(); break;
    }
  }
  (ui as any).haptic = () => { try { if (navigator.vibrate) navigator.vibrate(8); } catch { /* */ } };

  // ---------- events ----------
  let powerToasts = 0;
  function processEvents() {
    if (!Array.isArray(state.events)) state.events = [];
    const evs = drainEvents(state);
    for (const ev of evs) {
      if (ev.kind === 'tech') {
        syncFlightTier();
        const t = techById(ev.id);
        ui.toast('✅ 研究完成：' + (t?.name || ev.id) + (t ? '（' + t.desc.slice(0, 18) + '…）' : ''), 'good');
      } else if (ev.kind === 'craft') {
        const nm = (ITEMS as Record<string, { name: string }>)[ev.id]?.name || ev.id;
        ui.toast('背包合成完成：' + nm, 'good');
      } else if (ev.kind === 'launch') {
        stage.spawnLaunch(ev.x, ev.y);
        try { if (navigator.vibrate) navigator.vibrate(4); } catch { /* */ }
      } else if (ev.kind === 'power') {
        if (state.time - lastPowerToast > 12) { lastPowerToast = state.time; ui.toast('⚡ 电力不足：增加风机或光伏', 'warn'); }
      } else if (ev.kind === 'victory') {
        if (!victoryShown) { victoryShown = true; ui.openPanel('victory'); }
      }
    }
  }

  // ---------- loop ----------
  const STEP = 1 / 30;
  let acc = 0, uiAcc = 0, autoAcc = 0, lastT = performance.now(), raf = 0;
  let lastSig = '';
  // panels that must freeze the world: destructive/save dialogs. Bag / tech / inventory keep the factory + handcraft running.
  function paused(): boolean { return ui.panel === 'save' || ui.panel === 'help' || ui.panel === 'victory'; }
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dtReal = Math.min(0.1, Math.max(0, (now - lastT) / 1000)); lastT = now;
    if (!paused()) {
      acc += dtReal; let n = 0;
      while (acc >= STEP && n < 5) { tick(state, STEP); acc -= STEP; n++; }
      if (acc > STEP * 4) acc = 0;
    }
    processEvents();
    clampSelection();

    // third-person robot: joystick drives the engineer; auto-place lays the current building on the tile the robot stands on
    if (stage.mode === 'planet' && !paused()) {
      const j = joystick.value;
      stage.updateBot(dtReal, j.active ? j.x : 0, j.active ? j.y : 0, boosting || joystick.boostHeld);
      if (stage.landDenied) { stage.landDenied = false; ui.toast('下方有建筑，先飞开一点再降落', 'warn'); }
      // grounded landing auto-disables the button state when a flight tier is lost etc.
      if (!stage.botFlying && boosting) setBoost(false);
      if (autoPlace && buildMode) {
        const bt = stage.botTile();
        if (!lastBotTile || bt.x !== lastBotTile.x || bt.y !== lastBotTile.y) {
          lastBotTile = bt;
          const before = _invalid;
          const okBuild = (() => {
            if (buildMode === 'belt') {
              const d = stage.botGridDir(); beltDir = d;
              const existing = state.tiles[bt.x + ',' + bt.y];
              if (existing) return false;
              return tryBuild(bt.x, bt.y);
            }
            if (state.tiles[bt.x + ',' + bt.y]) return false;
            return tryBuild(bt.x, bt.y);
          })();
          if (!okBuild) { lastBotTile = bt; }
        }
      } else lastBotTile = null;
    }

    // the tile grid is only an aid while placing buildings
    stage.setGridVisible(buildMode !== null && stage.mode === 'planet');

    // ghost preview
    const showGhost = buildMode !== null && stage.mode === 'planet';
    let ghostTile: { x: number; y: number } | null = null;
    if (showGhost && mode === 'direct' && hoverTile) {
      const r = canPlace(state, buildMode!, hoverTile.x, hoverTile.y);
      ghostTile = hoverTile; ghostOk = r.ok || (buildMode === 'belt' && state.tiles[hoverTile.x + ',' + hoverTile.y]?.type === 'belt');
    }
    const ghost = mode !== 'direct' ? anchor : showGhost && hoverTile && !_invalid ? (hoverTile) : (showGhost && _invalid ? { x: _invalid.x, y: _invalid.y } : null);
    const okGhost = planned ? !planned.reason : ghostTile ? ghostOk : false;

    stage.render(state, dtReal, { line: planned?.cells, hoverTile: ghost, ghostOk: okGhost, showGhost: !!(showGhost && ghost), selected: selected, ghostType: buildMode, bot: { x: stage.botFx, y: stage.botFy, moving: stage.botMoving } });

    uiAcc += dtReal;
    if (uiAcc >= 0.2) { uiAcc = 0; refreshUI(); }
    autoAcc += dtReal;
    if (autoAcc >= 0.5) {
      autoAcc = 0;
      const sig = Math.floor(state.time * 2) + ':' + state.stats.placed + ':' + state.stats.removed + ':' + state.stats.delivered + ':' + state.stats.launched + ':' + state.done.length;
      if (sig !== lastSig) { lastSig = sig; save.markDirty(); }
      void save.maybeAutosave(state, getView());
      if (save.saveCount && save.lastSavedISO !== ui.info?.lastSavedISO) refreshUI();
    }
  }

  // ---------- persistence hooks ----------
  const persistNow = () => { void save.saveNow(state, getView()); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persistNow(); else { lastT = performance.now(); acc = 0; } });
  window.addEventListener('pagehide', persistNow);
  window.addEventListener('blur', () => { /* keep running */ });
  window.addEventListener('beforeunload', persistNow);
  try {
    const { App } = await import('@capacitor/app');
    App.addListener('appStateChange', ({ isActive }) => { if (!isActive) persistNow(); else { lastT = performance.now(); acc = 0; } });
    App.addListener('backButton', () => {
      if (ui.panel) { ui.closePanel(); return; }
      if (buildMode) { void onAction(anchor ? 'clear-plan' : 'cancel-build'); return; }
      if (selected) { selected = null; refreshUI(); return; }
      try { App.minimizeApp(); } catch { /* web */ }
    });
  } catch { /* web: no Capacitor App plugin */ }
  try {
    if (isNative()) {
      const { StatusBar, Style } = await import('@capacitor/status-bar');
      await StatusBar.setStyle({ style: Style.Dark });
      await StatusBar.setBackgroundColor({ color: '#070b16' });
    } else {
      const { Capacitor } = await import('@capacitor/core');
      (window as any).Capacitor = Capacitor;
    }
  } catch { /* ignore */ }

  // Phone: ask the browser to lock landscape on the first user gesture (works for fullscreen/PWA; otherwise the rotate hint asks the player).
  const tryLockLandscape = () => {
    try { const so: any = screen.orientation; if (so && typeof so.lock === 'function') { so.lock('landscape').catch(() => {}); } } catch { /* unsupported */ }
    window.removeEventListener('pointerdown', tryLockLandscape);
  };
  window.addEventListener('pointerdown', tryLockLandscape);

  // mark native app so CSS can pad the HUD away from display cutouts even when env(safe-area-inset-*) is unavailable
  if (isNative()) document.documentElement.classList.add('native-app');

  // ---------- first-run messaging ----------
  refreshUI();
  if (outcome.warning) ui.toast(outcome.warning, 'warn');
  if (outcome.source === 'new' && firstRun) ui.openPanel('help');
  else if (outcome.source === 'backup') ui.toast('已从备份恢复', 'good');

  // expose for debugging / e2e
  (window as any).__starloom = { get state() { return state; }, stage, ui, save, get buildMode() { return buildMode; }, get selected() { return selected; }, select: (x: number, y: number) => { selected = { x, y }; refreshUI(); }, setBuildMode: (b: BuildingId | null) => { buildMode = b; refreshUI(); }, applyLoaded, onTap, getView, setDyson, refreshUI, joystick, get bot() { return { x: stage.botFx, y: stage.botFy }; }, get autoPlace() { return autoPlace; }, get boosting() { return boosting; }, setBoost, flightTierNow, syncFlightTier };

  requestAnimationFrame((t) => { lastT = t; frame(t); });
}

boot().catch((e) => {
  console.error(e);
  const root = document.getElementById('ui');
  if (root) root.innerHTML = '<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#04070f;color:#ffd27d;font-size:14px;line-height:1.7;text-align:center;z-index:99">星茧启动失败：<br>' + String((e && (e as Error).message) || e) + '<br>请刷新页面重试。</div>';
});
