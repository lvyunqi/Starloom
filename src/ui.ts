// DOM UI layer: HUD, build bar, inspector, tech tree, inventory, save panel, help, toasts.
import {
  ITEMS, RECIPES, BUILDINGS, BUILD_ORDER, TECHS, TECH_REQUIRES, DIR_NAMES, DIRS, SAIL_GOAL, RECIPE_BY_BUILDING,
  unlocked, powerStats, canResearch, summarize,
} from './index-reexports';
import type { GameState, Tile, BuildingId, RecipeId, ItemId, SaveSummary } from './index-reexports';

export interface UIInfo {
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
}

const ICON: Record<BuildingId, string> = {
  belt: '📦', miner: '⛏️', smelter: '🔥', assembler: '⚙️', lab: '🔬', wind: '🌀', solar: '🔆', depot: '🏠', ejector: '🚀',
};
const TECH_ICON: Record<string, string> = { assembly: '⚙️', matrix_lab: '🔬', energy_matrix: '🔴', structure_matrix: '🟡', silicon: '💎', info_matrix: '🟣', dyson_theory: '☀️', sail_boost: '🚀' };
const fmt = (n: number) => (Math.round(n * 10) / 10).toString();
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

function costChips(cost: Partial<Record<ItemId, number>>, inv: Partial<Record<ItemId, number>>, cls = ''): string {
  return Object.entries(cost).map(([id, n]) => {
    const have = (inv[id as ItemId] || 0) >= (n as number);
    return '<span class="chip ' + (have ? 'ok' : 'lack') + ' ' + cls + '"><i style="background:' + ITEMS[id as ItemId].color + '"></i>' + esc(ITEMS[id as ItemId].name) + ' ' + n + '</span>';
  }).join('');
}

type Panel = 'tech' | 'inv' | 'menu' | 'save' | 'help' | 'victory' | null;

export class UI {
  root: HTMLElement;
  handler: (action: string, id?: string, value?: string) => void;
  info: UIInfo | null = null;
  panel: Panel = null;
  private top!: HTMLElement; private buildbar!: HTMLElement; private inspectorWrap!: HTMLElement;
  private guideEl!: HTMLElement; private modal!: HTMLElement; private toastEl!: HTMLElement;
  private toastTimer = 0; private lastHtmlSig = '';
  private onImportFile?: (file: File) => void;

  constructor(root: HTMLElement, handler: (action: string, id?: string, value?: string) => void, onImportFile: (file: File) => void) {
    this.root = root; this.handler = handler; this.onImportFile = onImportFile;
    root.innerHTML = `
      <div id="topbar"></div>
      <div id="guide"></div>
      <div id="inspector"></div>
      <div id="buildbar"></div>
      <div id="toast"></div>
      <button id="dyson-exit" class="hidden" data-action="toggle-dyson">🪐 返回星球</button>
      <div id="modal" class="hidden"></div>`;
    this.top = root.querySelector('#topbar')!;
    this.guideEl = root.querySelector('#guide')!;
    this.inspectorWrap = root.querySelector('#inspector')!;
    this.buildbar = root.querySelector('#buildbar')!;
    this.toastEl = root.querySelector('#toast')!;
    this.modal = root.querySelector('#modal')!;
    root.addEventListener('click', (ev) => {
      const el = (ev.target as HTMLElement).closest('[data-action]') as HTMLElement | null;
      if (!el) return;
      const action = el.dataset.action!;
      if (action === 'panel') { this.openPanel(el.dataset.panel as Panel); }
      else this.handler(action, el.dataset.id, el.dataset.value);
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
    // ---- topbar ----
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
        <button class="tbtn ${canAny && !active ? 'pulse' : ''}" data-action="panel" data-panel="tech">⚛<span>科技</span></button>
        <button class="tbtn" data-action="panel" data-panel="inv">🎒<span>库存</span></button>
        <button class="tbtn" data-action="panel" data-panel="menu">☰<span>菜单</span></button>
      </div>`;
    if (this.top.innerHTML !== topHtml) this.top.innerHTML = topHtml;
    this.top.classList.toggle('hidden', info.dysonMode);
    const de = this.root.querySelector('#dyson-exit') as HTMLElement;
    de.classList.toggle('hidden', !info.dysonMode);

    // ---- guide / tutorial line ----
    const g = info.dysonMode ? '星茧视图 · 点击右上角 ☀ 返回星球' : info.buildMode === 'belt'
      ? '按住并拖动铺传送带 · 点方向键切换朝向 · 松手结束'
      : info.guide;
    const dirs = info.buildMode && !info.dysonMode
      ? '<span class="dirs">' + (info.buildMode === 'belt' ? [0, 1, 2, 3].map(d => '<button data-action="dir-button" data-id="' + d + '" class="' + (info.beltDir === d ? 'on' : '') + '">' + DIR_NAMES[d] + '</button>').join('') : '') + '<button data-action="cancel-build" class="x">✕</button></span>'
      : '';
    const guideHtml = info.dysonMode ? '' : '<span class="gt">' + esc(g) + '</span>' + dirs;
    if (this.guideEl.innerHTML !== guideHtml) this.guideEl.innerHTML = guideHtml;
    this.guideEl.classList.toggle('hidden', info.dysonMode || !g);

    // ---- buildbar ----
    const bb = `
      <div class="bb-scroll">
        ${BUILD_ORDER.map(id => {
          const b = BUILDINGS[id]; const has = u.buildings.has(id);
          const affordable = Object.entries(b.cost).every(([it, n]) => (inv[it as ItemId] || 0) >= (n as number));
          const sel = info.buildMode === id;
          const badge = id === 'ejector' ? '<i class="bb-count">' + sails + '</i>' : '';
          return '<button class="bb ' + (sel ? 'sel ' : '') + (has ? (affordable ? '' : 'poor ') : 'locked ') + '" data-action="build-button" data-id="' + id + '" title="' + esc(b.name) + '">' +
            '<span class="bb-ic">' + (has ? ICON[id] : '🔒') + badge + '</span><span class="bb-nm">' + esc(b.short) + '</span>' +
            '<span class="bb-cost">' + (has ? costLine(b.cost, inv) : '未解锁') + '</span></button>';
        }).join('')}
      </div>`;
    if (this.buildbar.innerHTML !== bb) this.buildbar.innerHTML = bb;
    this.buildbar.classList.toggle('hidden', info.dysonMode);

    // ---- inspector (selected tile) ----
    const selTile: Tile | undefined = info.selected ? state.tiles[info.selected.x + ',' + info.selected.y] : undefined;
    if (selTile) this.renderInspector(state, selTile, info, ps);
    else if (this.inspectorWrap.innerHTML) this.inspectorWrap.innerHTML = '';

    // ---- panel refresh (tech only autoupdates) ----
    if (this.panel === 'tech' || this.panel === 'menu' || this.panel === 'victory') this.renderPanel();
  }

  private renderInspector(state: GameState, t: Tile, info: UIInfo, ps: { supply: number; demand: number; eff: number }) {
    const b = BUILDINGS[t.type as BuildingId];
    let body = '';
    const inv = state.inv;
    if (t.type === 'belt') {
      body = '<div class="ins-row"><span>方向 <b class="amber">' + DIR_NAMES[t.dir as number] + '</b></span><span>' + t.items.length + ' 件物品</span></div>' +
        '<div class="ins-actions"><button class="btn" data-action="rotate-belt">🔄 旋转</button><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    } else if (t.type === 'miner') {
      const p = Math.round(t.progress * 100);
      body = '<div class="bar"><i style="width:' + p + '%"></i></div><div class="ins-row"><span>' + (t.working ? '开采中' : (ps.eff < 1 ? '电力不足' : '等待出料')) + ' · ' + p + '%</span><span>出货 ' + Object.entries(t.outbuf).map(([k, n]) => ITEMS[k as ItemId].name + ' ' + n).join(' ') + '</span></div>' +
        '<div class="ins-actions"><button class="btn" data-action="collect">👐 收取</button><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    } else if (t.type === 'depot') {
      body = '<div class="ins-row"><span>累计入库 <b class="amber">' + (t.count || 0) + '</b> 件</span><span>物品自动进入库存</span></div>' +
        '<div class="ins-actions"><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    } else if (t.type === 'wind' || t.type === 'solar') {
      body = '<div class="ins-row"><span>发电 <b class="good">' + (-b.power) + ' kW</b></span><span>电网 ' + Math.round(ps.supply) + ' / ' + Math.round(ps.demand) + ' kW</span></div>' +
        '<div class="ins-actions"><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    } else if (t.type === 'ejector') {
      const p = Math.round((t.progress || 0) * 100);
      body = '<div class="bar"><i style="width:' + p + '%"></i></div><div class="ins-row"><span>太阳帆 ' + (t.inbuf.solar_sail || 0) + ' / 40</span><span>' + (t.working ? '弹射中' : '等待太阳帆') + '</span></div>' +
        '<div class="ins-row"><span>星茧进度 <b class="amber">' + (state.dyson?.sails || 0) + ' / ' + SAIL_GOAL + '</b></span><span>松手自动入库</span></div>' +
        '<div class="ins-actions"><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    } else {
      // smelter / assembler / lab
      const mt = t as any;
      const recs = RECIPE_BY_BUILDING[t.type as 'smelter' | 'assembler' | 'lab'] || [];
      const u = unlocked(state);
      const rec = mt.recipe ? RECIPES[mt.recipe as RecipeId] : null;
      const p = Math.round((mt.progress || 0) * 100);
      const btns = recs.map(id => {
        const r = RECIPES[id]; const ok = u.recipes.has(id);
        return '<button class="rbtn ' + (mt.recipe === id ? 'sel ' : '') + (ok ? '' : 'locked ') + '" data-action="recipe" data-id="' + id + '"' + (ok ? '' : ' disabled') + '>' +
          Object.entries(r.out).map(([k, n]) => '<i style="background:' + ITEMS[k as ItemId].color + '"></i>' + esc(r.name) + (ok ? '' : ' 🔒')).join('') + '</button>';
      }).join('');
      const inTxt = rec ? Object.entries(rec.in).map(([k, n]) => ITEMS[k as ItemId].name + ' ' + (mt.inbuf[k as ItemId] || 0) + '/' + n).join(' · ') : '选择下方配方开始生产';
      const outTxt = Object.entries(mt.outbuf).filter(([, n]) => (n as number) > 0).map(([k, n]) => ITEMS[k as ItemId].name + ' ×' + n).join(' · ');
      body = '<div class="recipes">' + btns + '</div>' +
        (rec ? '<div class="bar"><i style="width:' + p + '%"></i></div><div class="ins-row"><span>' + (mt.working ? '生产中' + p + '%' : (ps.eff < 1 ? '电力不足' : '等待原料')) + '</span><span>产出：' + esc(outTxt || '—') + '</span></div><div class="ins-row sub"><span>进料：' + esc(inTxt) + '</span></div>' : '') +
        '<div class="ins-actions"><button class="btn" data-action="collect">👐 收取</button><button class="btn danger" data-action="remove-building">拆除</button><button class="btn ghost" data-action="close-inspector">关闭</button></div>';
    }
    const html = '<div class="ins-card"><div class="ins-head"><span class="ins-ic">' + ICON[t.type as BuildingId] + '</span><span class="ins-name">' + esc(b.name) + '</span><span class="ins-pos">' + t.x + ',' + t.y + '</span></div>' + body + '</div>';
    if (this.inspectorWrap.innerHTML !== html) this.inspectorWrap.innerHTML = html;
  }

  private renderPanel() {
    const state = this.lastState; const info = this.info;
    if (!state || !info) return;
    const p = this.panel;
    if (!p) { this.modal.innerHTML = ''; return; }
    let html = '';
    if (p === 'tech') html = this.techHtml(state);
    else if (p === 'inv') html = this.invHtml(state, info);
    else if (p === 'menu') html = this.menuHtml(state, info);
    else if (p === 'save') html = this.saveHtml(state, info);
    else if (p === 'help') html = this.helpHtml();
    else if (p === 'victory') html = this.victoryHtml(state);
    if (p === 'tech' && this.modal.querySelector('.tech-list')) {
      // update in place so the scroll position is preserved while research ticks
      this.modal.querySelector('.sheet-body')!.innerHTML = html.slice(html.indexOf('<div class="sheet-body">') + '<div class="sheet-body">'.length, html.lastIndexOf('</div></div>'));
      return;
    }
    this.modal.innerHTML = html;
  }

  lastState: GameState | null = null;
  updateState(state: GameState, info: UIInfo) { this.lastState = state; this.info = info; this.update(state, info); }
  haptic() { try { if (navigator.vibrate) navigator.vibrate(8); } catch { /* */ } }

  private techHtml(state: GameState): string {
    const inv = state.inv; const u = unlocked(state);
    const act = state.active;
    const activeCard = act ? (() => { const t = TECHS.find(x => x.id === act.id)!; const pct = Math.round((1 - act.remaining / act.total) * 100); return '<div class="tech-active"><div><b>正在研究：' + esc(t.name) + '</b><span>' + Math.max(0, Math.ceil(act.remaining)) + 's</span></div><div class="bar"><i style="width:' + pct + '%"></i></div></div>'; })() : '';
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
      return '<div class="tech-card ' + (done ? 'done ' : '') + (isAct ? 'active ' : '') + (rb.ok ? 'ready' : '') + '">' +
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
        return '<div class="inv-cell ' + (n > 0 ? '' : 'zero') + '"><i style="background:' + ITEMS[id].color + '"></i><div><b>' + esc(ITEMS[id].name) + '</b><span>' + n + '</span></div></div>';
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
      '<p><b>🕹 操作</b><br>· 单指拖动：旋转星球视角<br>· 双指捏合：缩放<br>· 轻点建筑：选中并打开面板<br>· 底部建造坞：选建筑 → 点地图放置<br>· 传送带：按住并拖动，连续铺设；方向键切换朝向</p>' +
      '<p><b>🏭 怎么开始</b><br>① 在蓝灰色铁矿上放一台<b>采矿机</b><br>② 放一台<b>风机</b>（没有电机器不动）<br>③ 采矿机旁边放<b>电弧熔炉</b>，选「铁锭」配方，会直接从前一级机器进料<br>④ 把熔炉的产出用<b>传送带</b>送到<b>物流货栈</b>，铁锭进入库存<br>⑤ 造出电路板等零件后，打开「科技」研究新配方（矩阵需要矩阵研究站）</p>' +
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
    return '<span class="' + (ok ? '' : 'lack') + '">' + ITEMS[id as ItemId].name.replace('电磁', '').replace('能量', '').replace('结构', '').replace('信息', '').replace('格硅', '硅') + n + '</span>';
  }).join(' ');
}
