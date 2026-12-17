// DOM UI layer: HUD, build bar, inspector, tech tree, inventory, save panel, help, toasts.
import {
  ITEMS, RECIPES, BUILDINGS, BUILD_ORDER, TECHS, TECH_REQUIRES, DIR_NAMES, DIRS, SAIL_GOAL, RECIPE_BY_BUILDING,
  unlocked, powerStats, canResearch, summarize, FLIGHT_TIERS, HAND_RECIPES, handcraftInfo,
} from './index-reexports';
import type { GameState, Tile, BuildingId, RecipeId, ItemId, SaveSummary } from './index-reexports';
import { getMap } from './game/sim';
import { harvest } from './game/mining';
import { accepts, adjacent, connections, portBudget, lane } from './game/logistics';
import { diagnose, production } from './game/production';
import type { BuildMode } from './game/construction';
import { buildingIcon, itemIcon, tinyItemIcon } from './iconKit';

export interface UIInfo {
  mode: BuildMode;
  anchor: { x: number; y: number } | null;
  sorterCount:number;
  focus: number | null;
  reason: string;
  copied: RecipeId | null;
  buildMode: BuildingId | null;
  beltDir: number;
  selected: { x: number; y: number } | null;
  hoverTile: { x: number; y: number } | null;
  ghostOk: boolean;
  guide: string;
  dysonMode: boolean;
  lastSavedISO: string | null;
  storageKind: string;
  showVictory: boolean;
  sorting:boolean;
  bridging:boolean;
  pathCount:number;
  summary:string;
  flight?: { tier: number; flying: boolean; airborne: boolean; speed: number; cap: number; boost: boolean };
  hand?: { id: string; remaining: number; total: number; queue: number } | null;
  flightUnlocked?: boolean;
}

const ICON: Record<BuildingId, string> = {
  belt: '📦', miner: '⛏️', smelter: '🔥', assembler: '⚙️', lab: '🔬', wind: '🌀', solar: '🔆', depot: '🏠', ejector: '🚀',
};
// emoji fallbacks for tech cards only
const TECH_ICON: Record<string, string> = { assembly: '⚙️', matrix_lab: '🔬', energy_matrix: '🔴', structure_matrix: '🟡', silicon: '💎', info_matrix: '🟣', dyson_theory: '☀️', sail_boost: '🚀', jetpack: '🎒', ion_drive: '⚡', solar_wing: '🪽' };
const fmt = (n: number) => (Math.round(n * 10) / 10).toString();
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

function costChips(cost: Partial<Record<ItemId, number>>, inv: Partial<Record<ItemId, number>>, cls = ''): string {
  return Object.entries(cost).map(([id, n]) => {
    const have = (inv[id as ItemId] || 0) >= (n as number);
    return '<span class="chip ' + (have ? 'ok' : 'lack') + ' ' + cls + '">' + tinyItemIcon(id as ItemId) + esc(ITEMS[id as ItemId].name) + ' ' + n + '</span>';
  }).join('');
}

type Panel = 'stats' | 'tech' | 'inv' | 'menu' | 'save' | 'help' | 'victory' | 'bag' | null;

export class UI {
  root: HTMLElement;
  handler: (action: string, id?: string, value?: string) => void;
  info: UIInfo | null = null;
  panel: Panel = null;
  private top!: HTMLElement; private buildbar!: HTMLElement; private inspectorWrap!: HTMLElement;
  private guideEl!: HTMLElement; private modal!: HTMLElement; private toastEl!: HTMLElement;
  private toastTimer = 0; private lastHtmlSig = ''; private buildbarSig = '';
  private onImportFile?: (file: File) => void;

  constructor(root: HTMLElement, handler: (action: string, id?: string, value?: string) => void, onImportFile: (file: File) => void) {
    this.root = root; this.handler = handler; this.onImportFile = onImportFile;
    root.innerHTML = `
      <div id="topbar"></div>
      <div id="guide"></div>
      <div id="plan" class="hidden"></div>
      <div id="inspector"></div>
      <div id="buildbar"></div>
      <div id="toast"></div>
      <button id="dyson-exit" class="hidden" data-action="toggle-dyson">🪐 返回星球</button>
      <div id="joy" aria-label="移动摇杆"><div id="joy-base"><div id="joy-knob"></div><span class="joy-dir">▲</span></div></div>
      <div id="actions">
        <button id="btn-fly" class="act hidden" data-action="fly" title="喷气背包：起飞 / 降落 (Space)"><span class="act-ic">🚀</span><span class="act-lbl">飞行</span></button>
        <button id="btn-boost" class="act hidden" data-action="boost" title="加速 (Shift)"><span class="act-ic">⏩</span><span class="act-lbl">加速</span></button>
        <button id="auto-place" data-action="sorter" title="分拣器"><b>⇥</b> 分拣器</button>
      </div>
      <div id="speed" class="hidden"></div>
      <div id="rotate-hint"><div class="rot-ic">📱</div><b>请横屏游玩</b><span>转动手机，让指挥官展开整片星空</span></div>
      <div id="modal" class="hidden"></div>`;
    this.top = root.querySelector('#topbar')!;
    this.guideEl = root.querySelector('#guide')!;
    this.inspectorWrap = root.querySelector('#inspector')!;
    this.buildbar = root.querySelector('#buildbar')!;
    this.toastEl = root.querySelector('#toast')!;
    this.modal = root.querySelector('#modal')!;
    // A second touch may not generate a compatibility click while the first drives.
    const pressed = new Map<number, HTMLElement>();
    root.addEventListener('pointerdown', e => {
      const button = (e.target as Element).closest<HTMLElement>('button[data-action]');
      if (button && e.pointerType==='touch' && !e.isPrimary && root.querySelector('#joy.held')) {
        pressed.set(e.pointerId, button);
      }
    });
    root.addEventListener('pointercancel', e => pressed.delete(e.pointerId));
    root.addEventListener('pointerup', e => {
      const button = pressed.get(e.pointerId);
      pressed.delete(e.pointerId);
      if (button?.contains(document.elementFromPoint(e.clientX,e.clientY))) button.click();
    });
    root.addEventListener('click', (ev) => {
      if (ev instanceof PointerEvent && ev.pointerType==='touch' && !ev.isPrimary && root.querySelector('#joy.held')) return;
      const el = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
      if (!el) return;
      const action = el.dataset.action!;
      if (action === 'panel') { this.openPanel(el.dataset.panel as Panel); }
      else this.handler(action, el.dataset.id, el.dataset.value);
    });
    window.addEventListener('keydown', (ev) => {
      if (root.classList.contains('removing') || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (ev.code === 'KeyF' || ev.code === 'KeyE') { if (this.panel) this.closePanel(); else this.openPanel('bag'); this.handler('panel-refresh'); }
      if (ev.code === 'KeyT') { if (this.panel) this.closePanel(); else this.openPanel('tech'); this.handler('panel-refresh'); }
    });
    root.addEventListener('change', (ev) => {
      const t = ev.target as HTMLInputElement;
      if (t && t.id === 'import-file' && t.files && t.files[0]) { this.onImportFile?.(t.files[0]); t.value = ''; }
    });
  }

  toast(msg: string, kind: 'info' | 'warn' | 'good' = 'info') {
    this.toastEl.textContent = msg;
    this.toastEl.className = 'show ' + kind;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { this.toastEl.className = ''; }, 2400);
  }

  openPanel(p: Panel) {
    this.panel = p;
    this.renderPanel();
    this.modal.classList.toggle('hidden', !p);
  }
  closePanel() { this.panel = null; this.modal.classList.add('hidden'); this.modal.innerHTML = ''; }

  update(state: GameState, info: UIInfo) {
    this.info = info;
    const inv = state.inv;
    const ps = powerStats(state);
    const u = unlocked(state);
    // ---- topbar (compact) ----
    const powerCls = ps.eff < 0.999 ? 'bad' : 'good';
    const active = state.active;
    const canAny = TECHS.some(t => canResearch(state, t.id).ok);
    const sails = state.dyson?.sails || 0;
    const topHtml = `
      <div class="brand" data-action="panel" data-panel="menu">星茧<span>STARLOOM</span></div>
      <div class="pills">
        <span class="pill ${powerCls}" title="供电 / 耗电">⚡ ${Math.round(ps.supply)}<em>/${Math.round(ps.demand)}</em></span>
        <button class="pill sail" data-action="toggle-dyson" title="星茧视图">☀ ${sails}<em>/${SAIL_GOAL}</em></button>
      </div>
      <div class="topbtns">
        <button class="tbtn" data-action="panel" data-panel="stats" title="生产统计" aria-label="生产统计"><span class="chart-icon"></span></button>
        <button class="tbtn ${canAny && !active ? 'pulse' : ''}" data-action="panel" data-panel="tech" title="科技研究">⚛</button>
        <button class="tbtn" data-action="panel" data-panel="bag" title="背包 · 合成">🎒</button>
        <button class="tbtn" data-action="panel" data-panel="menu" title="菜单">☰</button>
      </div>`;
    if (this.lastHtmlSig !== topHtml) { this.lastHtmlSig = topHtml; this.top.innerHTML = topHtml; }
    this.top.classList.toggle('hidden', info.dysonMode);
    const de = this.root.querySelector('#dyson-exit') as HTMLElement;
    de.classList.toggle('hidden', !info.dysonMode);
    const joy = this.root.querySelector('#joy') as HTMLElement | null;
    if (joy) joy.classList.toggle('hidden', info.dysonMode);
    const ap = this.root.querySelector('#auto-place') as HTMLElement | null;
    if (ap) { ap.classList.toggle('on', info.sorting); ap.classList.toggle('hidden',info.dysonMode); }

    // ---- flight / boost buttons + speed strip ----
    const fl = info.flight;
    const btnFly = this.root.querySelector('#btn-fly') as HTMLElement | null;
    const btnBoost = this.root.querySelector('#btn-boost') as HTMLElement | null;
    if (btnFly) {
      // the flight button is ALWAYS shown bottom-right (even before the jetpack is researched) so players can find it
      btnFly.classList.toggle('hidden', info.dysonMode);
      btnFly.classList.toggle('on', !!fl?.flying);
      btnFly.classList.toggle('locked', !info.flightUnlocked);
      const lbl = btnFly.querySelector('.act-lbl'); if (lbl) lbl.textContent = !info.flightUnlocked ? '未解锁' : (fl?.flying ? '降落' : '飞行');
      const ic = btnFly.querySelector('.act-ic'); if (ic) ic.textContent = !info.flightUnlocked ? '🔒' : '🚀';
    }
    if (btnBoost) {
      btnBoost.classList.toggle('hidden', info.dysonMode || !info.flightUnlocked || !fl?.flying);
      btnBoost.classList.toggle('on', !!fl?.boost);
    }
    const sp = this.root.querySelector('#speed') as HTMLElement | null;
    if (sp) {
      sp.classList.toggle('hidden', info.dysonMode);
      if (fl) {
        const cap = Math.max(1, fl.cap);
        const pct = Math.round(Math.min(1, fl.speed / cap) * 100);
        const tierName = FLIGHT_TIERS[fl.tier]?.label ?? '步行';
        const html = fl.airborne
          ? '<b>✈ ' + fl.speed.toFixed(0) + '<em> / ' + cap + '</em></b><div class="sp-bar"><i style="width:' + pct + '%"></i></div><span>' + esc(tierName) + (fl.boost ? ' · 加速' : '') + '</span>'
          : '<b>🚶 步行</b><span>' + (info.flightUnlocked ? esc(tierName) + ' · 点 🚀 起飞' : '步行中') + '</span>';
        if (sp.dataset.sig !== html) { sp.dataset.sig = html; sp.innerHTML = html; }
      }
    }

    // ---- guide / tutorial line (only when there is something to say; hidden in build mode on small screens handled by CSS) ----
    const g = info.dysonMode ? '星茧视图 · 点击左上角 🪐 返回星球' : info.buildMode === 'belt'
      ? '按住并拖动铺传送带 · 点方向键切换朝向 · 松手结束'
      : info.guide;
    const building = (info.buildMode || info.sorting) && !info.dysonMode;
    this.root.classList.toggle('planning',!!building);
    const arrows = (action: string) => DIR_NAMES.map((name, d) =>
      '<button data-action="' + action + '" data-id="' + d + '" class="' + (action === 'dir-button' && d === info.beltDir ? 'on' : '') + '">' + name + '</button>').join('');
    const modes = ['precise', 'batch'].map((m, i) =>
      '<button class="mode ' + (info.mode === m ? 'on' : '') + '" data-action="place-mode" data-id="' + m + '">' + ['单格','批量'][i] + '</button>').join('');
    const batch = info.buildMode !== 'belt' && info.mode === 'batch' && !info.sorting && !info.bridging;
    const guideHtml = building ? '<span class="dirs">' + (info.sorting ? '分拣器 · 铁锭 1　齿轮 1' : info.bridging ? '跨线桥' :
        (info.buildMode==='belt' ? '<span class="belt-label">'+(info.pathCount>1?'末端':'传送带')+'</span>' : modes) + arrows('dir-button')) +
      '<button data-action="cancel-build" class="x" title="退出建造">✕</button></span>' : '<span class="gt">' + esc(g) + '</span>';
    if (this.guideEl.dataset.sig !== guideHtml) { this.guideEl.dataset.sig = guideHtml; this.guideEl.innerHTML = guideHtml; }
    this.guideEl.classList.toggle('hidden', info.dysonMode || !g);
    this.guideEl.classList.toggle('placing', !!building);
    const plan = this.root.querySelector<HTMLElement>('#plan')!;
    const show = !!building;
    plan.classList.toggle('hidden', !show);
    if (show) {
      const a = info.anchor;
      const left = info.pathCount>1 ?
        '<button data-action="undo-cell" title="撤回最后一格" aria-label="撤回最后一格">↶</button>' +
        (batch ? '<button data-action="all-drafts" class="mode '+(info.focus===null?'on':'')+'">全部</button>' : '') :
        (a && !info.sorting && !info.bridging ? arrows('nudge') : '');
      const rotate=info.bridging?'':info.sorting?'<button data-action="reverse-sorter" title="交换起点和终点">⇄</button>':
        '<button data-action="dir-button" title="旋转" data-id="' + (info.beltDir+1)%4 + '">↻</button>';
      const controls='<div class="dirs shift">'+left+'</div><div class="dirs commit">'+rotate+
        (a?'<button class="mode" data-action="clear-plan">取消</button><button class="mode on" data-action="confirm-line"' + (info.reason ? ' disabled' : '') + '>确认</button>':'')+'</div>';
      if (plan.dataset.sig !== controls) {
        plan.dataset.sig = controls;
        plan.innerHTML = '<span></span>' + controls;
      }
      plan.firstElementChild!.textContent = info.reason || info.summary;
      plan.classList.toggle('blocked', !!info.reason);
    }

    // ---- buildbar: compact icon tiles; costs only in a tooltip row for the selected/affordable state ----
    // The skeleton is built once; per-frame updates only patch classes / badge / cost line.
    // (Rebuilding innerHTML every tick detached buttons mid-tap and made Playwright report "not stable".)
    if (!this.buildbarSig) {
      this.buildbarSig = BUILD_ORDER.join(',');
      this.buildbar.innerHTML =
        '<div class="bb-scroll">' + BUILD_ORDER.map(id => {
          const b = BUILDINGS[id];
          return '<button class="bb ' + (id === 'ejector' ? 'has-badge' : '') + '" data-action="build-button" data-id="' + id + '" title="' + esc(b.name) + '">' +
            '<span class="bb-ic">' + buildingIcon(id as BuildingId) + '<span class="bb-lock">🔒</span>' + (id === 'ejector' ? '<i class="bb-count">0</i>' : '') + '</span>' +
            '<span class="bb-nm">' + esc(b.short) + '</span></button>';
        }).join('') + '</div><div class="bb-hint"><span class="bb-gt">选一个建筑放置 · 传送带按住拖动</span><span class="bb-costline"></span></div>';
    }
    for (const btn of Array.from(this.buildbar.querySelectorAll('.bb'))) {
      const id = (btn as HTMLElement).dataset.id as BuildingId;
      const b = BUILDINGS[id];
      const has = u.buildings.has(id);
      const affordable = Object.entries(b.cost).every(([it, n]) => (inv[it as ItemId] || 0) >= (n as number));
      btn.classList.toggle('sel', info.buildMode === id);
      btn.classList.toggle('locked', !has);
      btn.classList.toggle('poor', has && !affordable);
      const lock = btn.querySelector('.bb-lock') as HTMLElement | null;
      if (lock) lock.style.display = has ? 'none' : '';
      const badge = btn.querySelector('.bb-count') as HTMLElement | null;
      if (badge && badge.textContent !== String(sails)) badge.textContent = String(sails);
    }
    const gtEl = this.buildbar.querySelector('.bb-gt') as HTMLElement | null;
    const gtTxt = info.buildMode ? BUILDINGS[info.buildMode].hint : '选一个建筑放置 · 传送带按住拖动';
    if (gtEl && gtEl.textContent !== gtTxt) gtEl.textContent = gtTxt;
    const costEl = this.buildbar.querySelector('.bb-costline') as HTMLElement | null;
    const total = info.buildMode ? Object.fromEntries(Object.entries(BUILDINGS[info.buildMode].cost).map(([k, n]) => [k, n * (info.pathCount||1)])) : {};
    if(info.sorterCount) for(const k of ['gear','iron_ingot']) total[k]=(total[k]??0)+info.sorterCount;
    const costHtml = info.buildMode ? costLine(total, inv) : '';
    if (costEl && costEl.innerHTML !== costHtml) costEl.innerHTML = costHtml;
    this.buildbar.classList.toggle('hidden', info.dysonMode);

    // ---- inspector (selected tile) ----
    const selTile: Tile | undefined = info.selected ? state.tiles[info.selected.x + ',' + info.selected.y] : undefined;
    if (selTile) this.renderInspector(state, selTile, info, ps);
    else if (this.inspectorWrap.innerHTML) { this.inspectorWrap.innerHTML = ''; this.inspectorKey = ''; }

    // ---- panel refresh (tech only autoupdates) ----
    // the tech panel patches its own DOM in place; other panels are static while open (no rebuild → buttons stay clickable)
    if (this.panel === 'tech') this.patchTech(state);
    if (this.panel === 'bag') this.patchBag(state);
    if (this.panel === 'stats') this.patchStats(state);
  }

  private inspectorKey = '';
  private renderInspector(state: GameState, t: Tile, info: UIInfo, ps: { supply: number; demand: number; eff: number }) {
    const b = BUILDINGS[t.type as BuildingId];
    const key = [t.type, t.x, t.y, 'recipe' in t && t.recipe, state.done.length, info.copied, t.type === 'belt' && t.bridge?.dir,t.facing,state.sorters?.length].join(':');
    let html = '';
    // dynamic fields are marked with data-dyn and updated in place (avoids rebuilding buttons every 0.2 s)
    if (t.type === 'belt') {
      html = '<div class="ins-row"><span>方向 <b class="amber">' + DIR_NAMES[t.dir as number] + '</b></span><span><span data-dyn="b0">' + t.items.length + '</span> 件物品</span></div>' +
        (t.bridge ? '<div class="ins-row">上层 ' + DIR_NAMES[t.bridge.dir] + '<span data-dyn="upper"></span></div>' : '') +
        '<div class="ins-actions"><button class="btn" data-action="rotate-belt">' + (t.bridge ? '下层反向' : '旋转') + '</button>' +
        (t.bridge ? '<button class="btn" data-action="bridge" data-id="reverse">上层反向</button><button class="btn" data-action="bridge" data-id="remove">拆上层</button>' :
          '<button class="btn" data-action="bridge" data-id="add">架桥 · 1 格带材</button>') + '<button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    } else if (t.type === 'miner') {
      html = '<div class="bar"><i data-dyn="bar" style="width:0%"></i></div><div class="ins-row"><span data-dyn="state">开采中 · 0%</span><span data-dyn="out">出货 —</span></div>' +
        '<div class="ins-actions"><button class="btn" data-action="collect">👐 收取</button><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    } else if (t.type === 'depot') {
      html = '<div class="ins-row"><span>累计入库 <b class="amber" data-dyn="b0">' + (t.count || 0) + '</b> 件</span><span>物品自动进入库存</span></div>' +
        '<div class="ins-actions"><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    } else if (t.type === 'wind' || t.type === 'solar') {
      html = '<div class="ins-row"><span>发电 <b class="good">' + (-b.power) + ' kW</b></span><span>电网 ' + Math.round(ps.supply) + ' / ' + Math.round(ps.demand) + ' kW</span></div>' +
        '<div class="ins-actions"><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    } else if (t.type === 'ejector') {
      html = '<div class="bar"><i data-dyn="bar" style="width:0%"></i></div><div class="ins-row"><span data-dyn="in">太阳帆 0 / 40</span><span data-dyn="state">等待太阳帆</span></div>' +
        '<div class="ins-row"><span>星茧进度 <b class="amber">' + (state.dyson?.sails || 0) + ' / ' + SAIL_GOAL + '</b></span><span data-dyn="bag">背包 ' + (state.inv.solar_sail || 0) + ' 枚</span></div>' +
        '<div class="ins-actions"><button class="btn good" data-action="load-sail-all">⚡ 从背包装填</button><button class="btn" data-action="load-sail">+1</button><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    } else {
      const mt = t as any;
      const recs = RECIPE_BY_BUILDING[t.type as 'smelter' | 'assembler' | 'lab'] || [];
      const u = unlocked(state);
      const rec = mt.recipe ? RECIPES[mt.recipe as RecipeId] : null;
      const btns = recs.map(id => {
        const r = RECIPES[id]; const ok = u.recipes.has(id);
        return '<button class="rbtn ' + (mt.recipe === id ? 'sel ' : '') + (ok ? '' : 'locked ') + '" data-action="recipe" data-id="' + id + '"' + (ok ? '' : ' disabled') + '>' +
          Object.entries(r.out).map(([k]) => tinyItemIcon(k as ItemId)).join('') + esc(r.name) + (ok ? '' : ' 🔒') + '</button>';
      }).join('');
      const paste = info.copied && RECIPES[info.copied].building === t.type && info.copied !== mt.recipe;
      const tools = (rec ? '<button class="btn" data-action="copy-recipe">复制配方</button>' : '') +
        (paste ? '<button class="btn good" data-action="paste-recipe">粘贴' + RECIPES[info.copied!].name + '</button>' : '');
      html = '<div class="recipes">' + btns + '</div>' +
        (rec ? '<div class="bar"><i data-dyn="bar" style="width:0%"></i></div><div class="ins-row"><span data-dyn="state">等待原料</span><span data-dyn="out">产出 —</span></div><div class="ins-row sub"><span data-dyn="in">进料 —</span></div>' : '') +
        '<div class="ins-actions">' + tools + '<button class="btn" data-action="collect">👐 收取</button><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    }
    const pos=t.x+','+t.y;
    const links=(state.sorters??[]).map((f,i)=>f.from===pos || f.to===pos ?
      '<button class="btn" data-action="detach" data-id="'+i+'">拆 '+(f.from===pos?'出 → '+f.to:'入 ← '+f.from)+'</button>' : '').join('');
    const turn=t.type==='belt'?'':'<button class="btn" data-action="turn">↻ '+DIR_NAMES[t.facing??1]+'</button>';
    html=html.replace('<div class="ins-actions">','<div class="ins-actions">'+turn+links);
    const head = '<div class="ins-card"><div class="ins-head"><span class="ins-ic">' + buildingIcon(t.type as BuildingId) + '</span><span class="ins-name">' + esc(b.name) + '</span><span class="ins-pos">' + t.x + ',' + t.y + '</span></div>';
    if (this.inspectorKey !== key || !this.inspectorWrap.querySelector('.ins-card')) {
      this.inspectorKey = key;
      this.inspectorWrap.innerHTML = head + '<div class="ins-row sub" data-dyn="ports"></div><div class="diagnosis" data-dyn="hint"></div>' + html + '</div>';
    }
    // update dynamic text
    const set = (dyn: string, text: string) => { const el = this.inspectorWrap.querySelector('[data-dyn="' + dyn + '"]') as HTMLElement | null; if (el && el.textContent !== text) el.textContent = text; };
    if ('inbuf' in t) {
      const network = connections(state);
      const limits = portBudget(t);
      const h=t.type==='miner'?harvest(getMap(state),t):null;
      const r = t.recipe && RECIPES[t.recipe];
      const perMin = r ? Object.entries(r.in).map(([id, n]) => ITEMS[id as ItemId].name + ' ' + fmt(60*n/r.time)).join(' · ') : '';
      set('ports', '入口 ' + (network.incoming.get(t)?.length || 0) + '/' + limits.inputs +
        '　出口 ' + (network.outgoing.get(t)?.length || 0) + '/' + limits.outputs + (perMin ? '　每分需 ' + perMin : '') +
        (h?.ore?'　'+ITEMS[h.ore].name+' ×'+h.cells.length+' · '+fmt(60*h.rate*ps.eff/0.9)+'/分':''));
      const status = diagnose(t, getMap(state), ps.eff);
      set('state', status.label + ' · ' + Math.floor(t.progress * 100) + '%');
      set('hint', status.code === 'noRecipe' ? status.label + ' · ' + status.hint : status.hint);
    } else if (t.type === 'belt') {
      if (t.bridge) set('upper', t.bridge.items.length + ' 件物品');
      const cell = adjacent(state,t,t.dir);
      const next = cell?.type === 'belt' ? lane(cell,t.dir) : cell;
      const id = t.items[0]?.id;
      set('hint', connections(state).outgoing.has(t) ? '已接出料分拣器' : !next ? '末端悬空 · 接入下一格或货栈' : next.type === 'belt' ?
        (next.dir === (t.dir + 2) % 4 ? '相向传送带 · 旋转其中一段' : '') :
        !connections(state).outgoing.has(t) ? '未连接 · 检查入口数量和配方' :
        (!accepts(next, id) ? '下游不接收' + (id ? ITEMS[id]?.name : '来料') + ' · 检查配方与容量' : ''));
    } else if (t.type === 'depot') set('b0', String(t.count));
    if (t.type === 'miner') {
      const p = Math.round(t.progress * 100);
      const bar = this.inspectorWrap.querySelector('[data-dyn="bar"]') as HTMLElement | null; if (bar) bar.style.width = p + '%';
      set('out', '出货 ' + Object.entries(t.outbuf).map(([k, n]) => ITEMS[k as ItemId].name + ' ' + n).join(' '));
    } else if (t.type === 'ejector') {
      const p = Math.round((t.progress || 0) * 100);
      const bar = this.inspectorWrap.querySelector('[data-dyn="bar"]') as HTMLElement | null; if (bar) bar.style.width = p + '%';
      set('in', '太阳帆 ' + (t.inbuf.solar_sail || 0) + ' / 40');
      set('bag', '背包 ' + (state.inv.solar_sail || 0) + ' 枚');
    } else if (t.type === 'belt') {
      const el = this.inspectorWrap.querySelector('[data-dyn="b0"]'); if (el) el.textContent = String(t.items.length);
      const dirEl = this.inspectorWrap.querySelector('.ins-row b.amber'); if (dirEl) dirEl.textContent = DIR_NAMES[t.dir as number];
    } else if (t.type === 'smelter' || t.type === 'assembler' || t.type === 'lab') {
      const mt = t as any; const rec = mt.recipe ? RECIPES[mt.recipe as RecipeId] : null;
      const p = Math.round((mt.progress || 0) * 100);
      const bar = this.inspectorWrap.querySelector('[data-dyn="bar"]') as HTMLElement | null; if (bar) bar.style.width = p + '%';
      const outTxt = Object.entries(mt.outbuf).filter(([, n]) => (n as number) > 0).map(([k, n]) => ITEMS[k as ItemId].name + ' ×' + n).join(' · ');
      set('out', '产出：' + (outTxt || '—'));
      if (rec) set('in', '进料：' + Object.entries(rec.in).map(([k, n]) => ITEMS[k as ItemId].name + ' ' + (mt.inbuf[k as ItemId] || 0) + '/' + n).join(' · '));
      // recipe button selection state
      for (const btn of Array.from(this.inspectorWrap.querySelectorAll('.rbtn'))) {
        const id = (btn as HTMLElement).dataset.id; btn.classList.toggle('sel', id === mt.recipe);
      }
    }
  }

  private renderPanel() {
    const state = this.lastState; const info = this.info;
    if (!state || !info) return;
    const p = this.panel;
    if (!p) { this.modal.innerHTML = ''; return; }
    let html = '';
    if (p === 'tech') html = this.techHtml(state);
    else if (p === 'stats') html = '<div class="sheet modal-sheet"><div class="sheet-head"><h2>生产统计</h2><button class="x" data-action="close-panel">✕</button></div><div class="sheet-body production"><div id="rates"></div><div id="issues"></div></div></div>';
    else if (p === 'inv') html = this.invHtml(state, info);
    else if (p === 'bag') html = this.bagHtml(state, info);
    else if (p === 'menu') html = this.menuHtml(state, info);
    else if (p === 'save') html = this.saveHtml(state, info);
    else if (p === 'help') html = this.helpHtml();
    else if (p === 'victory') html = this.victoryHtml(state);
    if (p === 'tech' && this.modal.querySelector('.tech-list')) { this.patchTech(state); return; }
    this.modal.innerHTML = html;
    if (p === 'stats') this.patchStats(state);
  }

  lastState: GameState | null = null;
  updateState(state: GameState, info: UIInfo) { this.lastState = state; this.info = info; this.update(state, info); }
  haptic() { try { if (navigator.vibrate) navigator.vibrate(8); } catch { /* */ } }

  private patchStats(state: GameState) {
    const rates = this.modal.querySelector<HTMLElement>('#rates')!;
    const issues = this.modal.querySelector<HTMLElement>('#issues')!;
    const { seconds, rows } = production(state);
    const max = Math.max(1, ...rows.map(r => Math.max(r.made, r.used)));
    const row = (name: string, made: number, used: number, stored: number) =>
      '<div class="rate"><span>' + name + '</span><span style="--pct:' + made / max * 100 + '%">' + fmt(made) +
      '</span><span style="--pct:' + used / max * 100 + '%">' + fmt(used) + '</span><span>' + fmt(stored) + '</span></div>';
    const html = '<p>工厂 · 件 / 分　' + (seconds < 60 ? '采样 ' + Math.floor(seconds) + ' 秒，按分钟估算' : '最近 60 秒') + '</p>' +
      '<div class="rate heading"><span>物品</span><span>产出</span><span>消耗</span><span>入库</span></div>' +
      (rows.map(r => row(tinyItemIcon(r.id) + esc(ITEMS[r.id].name), r.made, r.used, r.stored)).join('') || '<p>暂无生产记录</p>');
    if (rates.dataset.sig !== html) { rates.dataset.sig = html; rates.innerHTML = html; }
    const groups = new Map<string, { label: string; hint: string; t: Tile; count: number }>();
    const ps = powerStats(state);
    const map = getMap(state);
    for (const t of Object.values(state.tiles)) {
      if (!('inbuf' in t)) continue;
      const d = diagnose(t, map, ps.eff);
      if (d.code === 'running') continue;
      const k = t.type + d.code + d.hint;
      const group = groups.get(k);
      if (group) group.count++;
      else groups.set(k, { label: d.label, hint: d.hint, t, count: 1 });
    }
    const list = Array.from(groups.values()).sort((a, b) => b.count - a.count);
    const problemHtml = '<p>当前瓶颈 · 电网 ' + ps.supply + ' / ' + ps.demand + ' kW</p>' +
      (list.map(({ label, hint, t, count }) => '<button data-action="inspect-issue" data-id="' + t.x + ',' + t.y +
        '"><b>' + BUILDINGS[t.type].short + ' ×' + count + ' · ' + label + '</b><span>' + esc(hint) +
        '</span><em>' + t.x + ',' + t.y + ' ›</em></button>').join('') || '暂无停机或降速');
    if (issues.dataset.sig !== problemHtml) { issues.dataset.sig = problemHtml; issues.innerHTML = problemHtml; }
  }

  private techHtml(state: GameState): string {
    const inv = state.inv; const u = unlocked(state);
    const act = state.active;
    const activeCard = act ? (() => { const t = TECHS.find(x => x.id === act.id)!; const pct = Math.round((1 - act.remaining / act.total) * 100); return '<div class="tech-active"><div><b>正在研究：' + esc(t.name) + '</b><span class="ta-time">' + Math.max(0, Math.ceil(act.remaining)) + 's</span></div><div class="bar"><i style="width:' + pct + '%"></i></div></div>'; })() : '<div class="tech-active"><div><b>暂无研究</b><span></span></div></div>';
    const cards = TECHS.map(t => {
      const done = state.done.includes(t.id);
      const prereq = TECH_REQUIRES[t.id] || [];
      const missingPre = prereq.filter(r => !state.done.includes(r));
      const rb = canResearch(state, t.id);
      const isAct = act?.id === t.id;
      let btn;
      if (done) btn = '<span class="done-mark">✅ 已完成</span>';
      else if (isAct) btn = '<span class="doing-mark">⏳ 研究中</span>';
      else if (rb.ok) btn = '<button class="btn primary" data-action="research" data-id="' + t.id + '">开始研究</button>';
      else btn = '<button class="btn locked" disabled>' + (missingPre.length ? '前置未完成' : '材料不足') + '</button>';
      const unlocks: string[] = [];
      for (const b of (t.unlocks.buildings || [])) unlocks.push(BUILDINGS[b].name);
      for (const r of (t.unlocks.recipes || [])) unlocks.push(RECIPES[r].name + '配方');
      if (t.unlocks.effect === 'ejector_speed') unlocks.push('弹射速度 ×2');
      if (t.unlocks.effect === 'flight_1') unlocks.push('解锁飞行 · 速度上限 Lv.1 (34)');
      if (t.unlocks.effect === 'flight_2') unlocks.push('速度上限 → Lv.2 (56)');
      if (t.unlocks.effect === 'flight_3') unlocks.push('速度上限 → Lv.3 (84)');
      return '<div class="tech-card ' + (done ? 'done ' : '') + (isAct ? 'active ' : '') + (rb.ok ? 'ready' : '') + '" data-tech="' + t.id + '">' +
        '<div class="tech-head"><span class="tech-ic">' + (TECH_ICON[t.id] || '🧪') + '</span><span class="tech-name">' + esc(t.name) + '</span><span class="tag">' + esc(t.tag) + ' · ' + t.time + 's</span></div>' +
        '<div class="tech-desc">' + esc(t.desc) + '</div>' +
        '<div class="tech-unlocks">解锁：' + esc(unlocks.join('、') || '—') + '</div>' +
        '<div class="tech-cost">' + costChips(t.cost as any, inv) + (missingPre.length ? '<span class="chip lack">需先完成：' + missingPre.map(m => TECHS.find(x => x.id === m)!.name).join('、') + '</span>' : '') + '</div>' +
        '<div class="tech-foot">' + btn + '</div></div>';
    }).join('');
    return '<div class="sheet modal-sheet"><div class="sheet-head"><h2>⚛ 科技研究</h2><button class="x" data-action="close-panel">✕</button></div>' +
      '<div class="sheet-body">' + activeCard +
      '<div class="hint">做出来的蓝/红/黄/紫矩阵会进入库存，用来支付科技花费。完成研究即可解锁新建筑与配方。</div>' +
      '<div class="tech-list">' + cards + '</div></div></div>';
  }

  /** Update the already-rendered tech panel in place (no DOM rebuild → scroll + clickable buttons stay stable). */
  private patchTech(state: GameState) {
    const act = state.active;
    const ta = this.modal.querySelector('.tech-active') as HTMLElement | null;
    if (ta) {
      if (act) {
        const t = TECHS.find(x => x.id === act.id)!;
        const pct = Math.max(0, Math.min(100, Math.round((1 - act.remaining / act.total) * 100)));
        const tt = ta.querySelector('.ta-time'); if (tt) tt.textContent = Math.max(0, Math.ceil(act.remaining)) + 's';
        const bar = ta.querySelector('.bar i') as HTMLElement | null; if (bar) bar.style.width = pct + '%';
        const b = ta.querySelector('b'); const want = '正在研究：' + t.name; if (b && b.textContent !== want) b.textContent = want;
      } else {
        const b = ta.querySelector('b'); if (b && b.textContent !== '暂无研究') b.textContent = '暂无研究';
        const bar = ta.querySelector('.bar i') as HTMLElement | null; if (bar) bar.style.width = '0%';
      }
    }
    for (const card of Array.from(this.modal.querySelectorAll('.tech-card'))) {
      const id = (card as HTMLElement).dataset.tech!;
      const t = TECHS.find(x => x.id === id)!;
      const done = state.done.includes(t.id);
      const isAct = act?.id === t.id;
      const rb = canResearch(state, t.id);
      card.classList.toggle('done', done); card.classList.toggle('active', isAct); card.classList.toggle('ready', rb.ok && !done && !isAct);
      const foot = card.querySelector('.tech-foot') as HTMLElement | null;
      let key = done ? 'done' : isAct ? 'active' : rb.ok ? 'ready' : 'locked:' + (rb.reason || '');
      if (foot && (foot as any).dataset.key !== key) {
        (foot as any).dataset.key = key;
        if (done) foot.innerHTML = '<span class="done-mark">✅ 已完成</span>';
        else if (isAct) foot.innerHTML = '<span class="doing-mark">⏳ 研究中</span>';
        else if (rb.ok) foot.innerHTML = '<button class="btn primary" data-action="research" data-id="' + t.id + '">开始研究</button>';
        else {
          const prereq = TECH_REQUIRES[t.id] || [];
          const missingPre = prereq.filter(r => !state.done.includes(r));
          foot.innerHTML = '<button class="btn locked" disabled>' + (missingPre.length ? '前置未完成' : '材料不足') + '</button>';
        }
      }
      // cost chips affordability
      const cost = card.querySelector('.tech-cost') as HTMLElement | null;
      if (cost) {
        for (const chip of Array.from(cost.querySelectorAll('.chip'))) { void chip; }
        const chips = cost.querySelectorAll('.chip');
        const entries = Object.entries(t.cost as Record<string, number>);
        let okAll = true; for (const [it, n] of entries) if ((state.inv[it as ItemId] || 0) < n) okAll = false;
        cost.classList.toggle('afford', okAll);
      }
    }
  }

  /** Backpack: inventory + handcrafting. Mirrors DSP's inventory/crafting panel: item list on the left, recipes on the right. */
  private bagHtml(state: GameState, info: UIInfo): string {
    const inv = state.inv;
    const h = state.hand;
    const itemCell = (id: ItemId) => {
      const n = inv[id] || 0; const it = ITEMS[id];
      return '<div class="bag-item ' + (n > 0 ? '' : 'zero') + '" data-item="' + id + '" title="' + esc(it.desc) + '">' + itemIcon(id) + '<b>' + n + '</b><span>' + esc(it.name) + '</span></div>';
    };
    const groups: { title: string; kinds: string[] }[] = [
      { title: '原料', kinds: ['ore'] }, { title: '材料', kinds: ['ingot'] }, { title: '零件 · 矩阵', kinds: ['part', 'sail', 'matrix'] },
    ];
    let itemsHtml = '';
    for (const g of groups) {
      const ids = (Object.keys(ITEMS) as ItemId[]).filter(id => g.kinds.includes(ITEMS[id].kind) && ((inv[id] || 0) > 0 || id === 'iron_ore' || id === 'copper_ore' || id === 'coal' || id === 'stone'));
      itemsHtml += '<div class="bag-gt">' + g.title + '</div><div class="bag-grid">' + ids.map(itemCell).join('') + '</div>';
    }
    const canUnlock = (t: typeof TECHS[number]) => t.id === 'jetpack' ? state.done.includes('assembly') : true;
    const recipes = HAND_RECIPES.map(r => {
      const infoR = handcraftInfo(state, r.id)!;
      const isCur = h?.recipe === r.id;
      const outItem = ITEMS[r.id];
      const ins = Object.entries(r.in).map(([k, n]) => '<span class="' + ((inv[k as ItemId] || 0) >= (n as number) ? '' : 'lack') + '">' + ITEMS[k as ItemId].name + ' ' + n + '</span>').join(' + ');
      const cls = (isCur ? 'cur ' : '') + (!infoR.unlocked ? 'locked ' : infoR.have ? 'ok ' : 'poor ');
      return '<button class="recipe ' + cls + '" data-action="handcraft" data-id="' + r.id + '"' + (!infoR.unlocked ? ' disabled' : '') + ' title="' + esc(outItem?.desc || '') + '">' +
        '<span class="rc-ic">' + itemIcon(r.id) + '</span>' +
        '<span class="rc-main"><b>' + esc(r.name) + '<em>' + r.time.toFixed(1) + 's</em></b><span class="rc-in">' + (infoR.unlocked ? ins : '🔒 需要科技：' + infoR.need.map(n => TECHS.find(x => x.id === n)?.name || n).join('、')) + '</span></span>' +
        (isCur ? '<span class="rc-cnt">×' + (1 + (h?.queue || 0)) + '</span>' : '<span class="rc-plus">＋</span>') + '</button>';
    }).join('');
    void canUnlock;
    return '<div class="sheet bag-sheet"><div class="sheet-head"><h2>🎒 背包 · 随身合成</h2><button class="x" data-action="close-panel">✕</button></div>' +
      '<div class="bag-cols"><div class="bag-left">' + itemsHtml + '</div>' +
      '<div class="bag-right"><div class="bag-craft-head">随身合成 <span>点配方排队 · 矿石可直接在背包里炼成锭和零件</span></div>' +
      '<div class="bag-queue" data-dyn="queue">' + this.handQueueHtml(state) + '</div>' +
      '<div class="bag-recipes">' + recipes + '</div></div></div></div>';
  }

  private handQueueHtml(state: GameState): string {
    const h = state.hand;
    if (!h) return '<span class="hq-idle">空闲 —— 选一个配方开始合成</span>';
    const rec = HAND_RECIPES.find(r => r.id === h.recipe);
    const pct = Math.max(0, Math.min(100, Math.round((1 - h.remaining / h.total) * 100)));
    return '<div class="hq-main"><b>合成中：' + esc(rec?.name || h.recipe) + '</b><span>' + h.remaining.toFixed(1) + 's' + (h.queue > 0 ? '（队列还剩 ' + h.queue + ' 个）' : '') + '</span></div><div class="bar"><i style="width:' + pct + '%"></i></div>' +
      '<button class="btn ghost tiny" data-action="handcraft-cancel">取消并退回材料</button>';
  }

  /** Update the bag panel in place: counts, affordability and craft progress. */
  private patchBag(state: GameState) {
    if (!this.modal.querySelector('.bag-sheet')) return;
    const inv = state.inv;
    for (const cell of Array.from(this.modal.querySelectorAll('.bag-item'))) {
      const el = cell as HTMLElement; const id = el.dataset.item as ItemId; const n = inv[id] || 0;
      const b = el.querySelector('b'); if (b) b.textContent = String(n);
      el.classList.toggle('zero', n <= 0);
    }
    const h = state.hand;
    for (const btn of Array.from(this.modal.querySelectorAll('.recipe'))) {
      const el = btn as HTMLElement; const id = el.dataset.id as ItemId;
      const infoR = handcraftInfo(state, id); if (!infoR) continue;
      el.classList.toggle('cur', h?.recipe === id);
      el.classList.toggle('ok', infoR.unlocked && infoR.have);
      el.classList.toggle('poor', infoR.unlocked && !infoR.have);
      el.classList.toggle('locked', !infoR.unlocked);
      const cnt = el.querySelector('.rc-cnt'), plus = el.querySelector('.rc-plus');
      if (h?.recipe === id) {
        if (cnt) cnt.textContent = '×' + (1 + h.queue);
        else { const sp = el.querySelector('.rc-plus'); if (sp) { sp.classList.remove('rc-plus'); sp.classList.add('rc-cnt'); sp.textContent = '×' + (1 + h.queue); } }
        void plus;
      } else if (cnt) { cnt.classList.remove('rc-cnt'); cnt.classList.add('rc-plus'); cnt.textContent = '＋'; }
      const ins = el.querySelectorAll('.rc-in span');
      const entries = Object.entries(infoR.in);
      ins.forEach((sp, i) => { const e = entries[i]; if (e) sp.classList.toggle('lack', (inv[e[0] as ItemId] || 0) < (e[1] as number)); });
    }
    const q = this.modal.querySelector('[data-dyn="queue"]') as HTMLElement | null;
    if (q) {
      const h2 = state.hand;
      const key = h2 ? 'job:' + h2.recipe : 'idle';
      if (q.dataset.sig !== key) { q.dataset.sig = key; q.innerHTML = this.handQueueHtml(state); }
      if (h2) {
        const rec = HAND_RECIPES.find(r => r.id === h2.recipe);
        const pct = Math.max(0, Math.min(100, Math.round((1 - h2.remaining / h2.total) * 100)));
        const timeEl = q.querySelector('.hq-main span') as HTMLElement | null;
        if (timeEl) { const t = h2.remaining.toFixed(1) + 's' + (h2.queue > 0 ? '（队列还剩 ' + h2.queue + ' 个）' : ''); if (timeEl.textContent !== t) timeEl.textContent = t; }
        const bar = q.querySelector('.bar i') as HTMLElement | null; if (bar) bar.style.width = pct + '%';
        const nm = q.querySelector('.hq-main b') as HTMLElement | null; const want = '合成中：' + (rec?.name || h2.recipe); if (nm && nm.textContent !== want) nm.textContent = want;
      }
    }
  }

  private invHtml(state: GameState, info: UIInfo): string {
    const groups: { title: string; kinds: string[] }[] = [
      { title: '原料', kinds: ['ore'] }, { title: '锭与材料', kinds: ['ingot'] }, { title: '零件', kinds: ['part', 'sail'] }, { title: '科技矩阵', kinds: ['matrix'] },
    ];
    let rows = '';
    const inv = state.inv;
    for (const g of groups) {
      const ids = (Object.keys(ITEMS) as ItemId[]).filter(id => g.kinds.includes(ITEMS[id].kind));
      rows += '<div class="inv-group">' + g.title + '</div><div class="inv-grid">' + ids.map(id => {
        const n = inv[id] || 0;
        return '<div class="inv-cell ' + (n > 0 ? '' : 'zero') + '">' + itemIcon(id) + '<div><b>' + esc(ITEMS[id].name) + '</b><span>' + n + '</span></div></div>';
      }).join('') + '</div>';
    }
    return '<div class="sheet modal-sheet"><div class="sheet-head"><h2>🎒 库存</h2><button class="x" data-action="close-panel">✕</button></div><div class="sheet-body">' + rows + '</div></div>';
  }

  private menuHtml(state: GameState, info: UIInfo): string {
    return '<div class="sheet modal-sheet"><div class="sheet-head"><h2>☰ 菜单</h2><button class="x" data-action="close-panel">✕</button></div><div class="sheet-body">' +
      '<div class="menu-grid">' +
      '<button class="menu-btn" data-action="panel" data-panel="save">💾<b>存档管理</b><span>导出 · 导入 · 重置</span></button>' +
      '<button class="menu-btn" data-action="panel" data-panel="help">❓<b>玩法帮助</b><span>操作与目标</span></button>' +
      '<button class="menu-btn" data-action="toggle-dyson">☀️<b>' + (info.dysonMode ? '返回星球' : '星茧视图') + '</b><span>' + (state.dyson?.sails || 0) + ' / ' + SAIL_GOAL + ' 枚太阳帆</span></button>' +
      '<button class="menu-btn" data-action="save-now">📥<b>立即保存</b><span>' + (info.lastSavedISO ? '上次 ' + new Date(info.lastSavedISO).toLocaleTimeString() : '尚未保存') + '</span></button>' +
      '</div><div class="hint">存储：' + (info.storageKind === 'native' ? '设备本地（App 持久存储）' : '浏览器本地存储') + ' · 每 3 秒自动保存</div></div></div>';
  }

  private saveHtml(state: GameState, info: UIInfo): string {
    const stats = state.stats;
    return '<div class="sheet modal-sheet"><div class="sheet-head"><h2>💾 存档管理</h2><button class="x" data-action="close-panel">✕</button></div><div class="sheet-body">' +
      '<div class="hint">自动保存已开启（每 3 秒 / 切后台立即存）。下面是手动备份与导入导出。</div>' +
      '<div class="save-actions">' +
      '<button class="btn primary" data-action="export-file">⬇️ 导出存档文件</button>' +
      '<button class="btn" data-action="export-copy">📋 复制存档文本</button>' +
      '<button class="btn" data-action="save-now">💾 立即保存</button>' +
      '</div>' +
      '<div class="save-sep">导入存档</div>' +
      '<label class="btn filebtn">📂 选择存档文件…<input type="file" id="import-file" accept=".json,application/json,text/plain" /></label>' +
      '<textarea id="import-text" rows="4" placeholder="或把存档 JSON 粘贴到这里…"></textarea>' +
      '<button class="btn" data-action="import-text">导入粘贴的文本</button>' +
      '<div class="save-sep">危险区域</div>' +
      '<button class="btn danger" data-action="reset-game">🗑 重置进度（重新开始）</button>' +
      '<div class="hint">当前：种子 ' + state.seed + ' · 已放建筑 ' + stats.placed + ' · 已送达 ' + stats.delivered + ' 件 · 上次保存 ' + (info.lastSavedISO ? new Date(info.lastSavedISO).toLocaleString() : '尚未保存') + '</div>' +
      '</div></div>';
  }

  private helpHtml(): string {
    return '<div class="sheet modal-sheet"><div class="sheet-head"><h2>❓ 玩法帮助</h2><button class="x" data-action="close-panel">✕</button></div><div class="sheet-body help">' +
      '<p><b>🎯 目标</b>：在星球上搭建自动化工厂，造出 100 枚太阳帆并发射升空，完成戴森球「星茧」。</p>' +
      '<p><b>🕹 第三人称操作</b><br>· 左下任意处按住拖动：摇杆会出现在手指下方，只动内圈（跟手摇杆）；也支持 WASD / 方向键<br>· 拖动屏幕：抓住星球转动视角；双指捏合：缩放 · 轻点建筑：打开面板<br>· 底部小图标：选建筑 → 点地图预览 → 旋转或微调 → 确认。蓝色可建，红色不可建<br>· 传送带：按住并拖动连续铺设，自动拐弯；方向键切换朝向<br>· 🚀 飞行（需研究「喷气背包」）：点一下起飞/降落，按住 ⏩ / Shift 加速，越飞越快，上限由「离子推进」「光帆翼」逐步提升</p>' +
      '<p><b>🎒 背包 · 随身合成（F 键）</b>：点右上 🎒 打开；矿石直接炼成锭、齿轮、线圈、电路板；前期大部分材料都能在背包里手搓，不用先建厂。点配方排队，进度显示在背包顶部。</p>' +
      '<p><b>🏭 怎么开始</b><br>① 在铁矿外围放<b>采矿机</b>，让扇区朝向矿脉，出口朝外<br>② 放一台<b>风机</b>（没有电机器不动）<br>③ 从出口顺向铺带，旁边建<b>电弧熔炉</b>，选铁锭配方，用分拣器从带拖向熔炉<br>④ 分拣器从熔炉拖向另一条带出料，再从带拖向货栈入库<br>⑤ 造出电路板等零件后，打开「科技」研究新配方（矩阵需要矩阵研究站）</p>' +
      '<p><b>⚡ 电力</b>：风机 300 kW、光伏 600 kW；采矿机 120、熔炉 180、装配机 150、研究站 240、弹射器 400。供电不足时全场按比例减速。</p>' +
      '<p><b>🚀 戴森球</b>：研究「戴森球理论」后解锁装配机「太阳帆」配方和<b>电磁弹射器</b>；把太阳帆送进弹射器，它会自动发射。右上角 ☀ 可进入星茧视图看球体成形。</p>' +
      '<p><b>💾 存档</b>：每 3 秒自动保存到浏览器（App 为设备本地）。菜单 → 存档管理可导出 JSON 备份，也可以导入恢复。</p>' +
      '</div></div>';
  }

  private victoryHtml(state: GameState): string {
    return '<div class="victory"><div class="v-glow"></div><div class="v-ico">☀️</div><h2>星茧完成</h2>' +
      '<p>100 枚太阳帆已进入轨道，围绕你的恒星织成了第一座戴森球。</p>' +
      '<div class="v-stats"><div><b>' + Math.floor(state.time / 60) + '</b><span>分钟</span></div><div><b>' + Object.keys(state.tiles).length + '</b><span>建筑</span></div><div><b>' + state.stats.delivered + '</b><span>入库物品</span></div></div>' +
      '<div class="v-actions"><button class="btn primary" data-action="view-dyson">👁 看星茧视图</button><button class="btn" data-action="dismiss-victory">继续经营</button></div></div>';
  }
}

function costLine(cost: Partial<Record<ItemId, number>>, inv: Partial<Record<ItemId, number>>): string {
  return Object.entries(cost).map(([id, n]) => {
    const ok = (inv[id as ItemId] || 0) >= (n as number);
    return '<span class="cost-chip ' + (ok ? '' : 'lack') + '">' + tinyItemIcon(id as ItemId) + ITEMS[id as ItemId].name.replace('电磁', '').replace('能量', '').replace('结构', '').replace('信息', '').replace('格硅', '硅') + ' ' + n + '</span>';
  }).join(' ');
}
