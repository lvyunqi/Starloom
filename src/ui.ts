import {bindBeltNudge} from './input/beltNudge';
import {finePosition} from './game/beltGrid';
import {powerReport,isPole,type GridReport} from './game/powerGrid';
import {patchQueue,patchRecipeTimes} from './craftQueue';
import {circuitHud,powerHeader,powerHeaderState,updateCircuit} from './powerHud';
import { ATMOSPHERE_HEIGHT } from './game/flight';
import { type Orbit, gravity, escapeSpeed, orbitalProfile, parcelDistance } from './game/orbit';
import {bindTower,patchTower} from './towerPanel';
import type { Music } from './music/player';
import {isTower,specs} from './game/freight';
import {upgradeTech} from './game/data';
import {logisticsRates,machinePower,EJECTOR_TIME,PAD_TIME,MINER_TIME} from './game/rates';
import {explored} from './game/expedition';
import {bindResearch,researchView,patchResearch} from './technology';
import {industryPanel,patchIndustry,bindIndustry,survey} from './survey';
import {fuelPanel,patchCharacter,chamberPicker} from './character';
import { Quaternion, Vector3 } from 'three';
// DOM UI layer: HUD, build bar, inspector, tech tree, inventory, save panel, help, toasts.
import {
  ITEMS, RECIPES, BUILDINGS, BUILD_ORDER, TECHS, DIR_NAMES, DIRS, SAIL_GOAL, RECIPE_BY_BUILDING, INDUSTRY_RATE, INDUSTRY_POWER, INDUSTRY_RECIPE_TIER, INDUSTRY_UPGRADE_COST,
  unlocked, renewableOutputKW, planetWindPercent, canResearch, summarize, HAND_RECIPES, handcraftInfo,
} from './index-reexports';
import type { GameState, Tile, BuildingId, RecipeId, ItemId, SaveSummary, WorldSettings } from './index-reexports';
import { BAG,STACK,bins,bag,equipment,isKit,used,kitSeconds } from './game/inventory';
import type {Kit,Sorter} from './game/types';
import {sorterCard,patchSorter} from './sorterPanel';
import {glyph} from './cargoIcon';
import {cargoCounts} from './game/drops';
import {slots} from './inventorySlots';
import { getMap } from './game/sim';
import { generateGalaxy, type Galaxy } from './game/galaxy';
import { goal } from './game/expedition';
import { dysonBuild } from './game/dyson';
import { portName } from './game/layout';
import { StoragePanel } from './input/storage';
import { harvest } from './game/mining';
import { accepts, adjacent, storageOutput, connections, portBudget, downstream,paths } from './game/logistics';
import { diagnose, production } from './game/production';
import type { BuildMode } from './game/construction';
import {floorAt,stackable,topFloor,stackLimit} from './game/labs';
import {gradeTech,replacement} from './game/fabrication';
import { buildingIcon, itemIcon, tinyItemIcon } from './iconKit';

export interface UIInfo {
  mode: BuildMode;
  anchor: { x: number; y: number } | null;
  height:number;fineLanes:boolean;canNudge:boolean;moving:number;
  stacking:boolean;
  focus: number | null;
  reason: string;
  copied: RecipeId | null;
  buildMode: BuildingId | null;
  beltDir: number;
  selected: { x: number; y: number; layer?:number; storey?:number; details?:boolean; sorter?:Sorter } | null;
  inspectLeft?: boolean;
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
  flight?: { escaped:boolean; alt:number; power:number; vertical:number; orbit?:Orbit; burst:boolean; flying: boolean; airborne: boolean; speed: number; cap: number; boost: boolean };
  hand?: { id: string; remaining: number; total: number; queue: number } | null;
  saveSlots?: { slot:number; exists:boolean; savedAt?:string; seed?:number; minutes?:number; buildings?:number; active:boolean; corrupt?:boolean; recovered?:boolean }[];
  saveSlot?: number;
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const flightGlyph = () => '<svg class="flight-glyph" viewBox="0 0 32 32" aria-hidden="true"><path d="m16 3 4 11 9 6-2 4-8-3v6h-6v-6l-8 3-2-4 9-6z" fill="currentColor" fill-opacity=".12" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 27v3m8-3v3M16 7v10m-3 0h6" stroke="currentColor" stroke-width="1.6"/></svg>';
const liftGlyph = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="m6 16 10-10 10 10M16 6v17M7 26h18" stroke="currentColor" stroke-width="2" fill="none"/></svg>';
const cellGlyph = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="m16 2 12 7v14l-12 7-12-7V9z" stroke="currentColor" stroke-width="1.6" fill="none"/><path d="m19 6-10 12h6l-2 8 10-13h-6z" fill="currentColor"/></svg>';
const boostGlyph = '<svg class="boost-glyph" viewBox="0 0 32 32" aria-hidden="true"><path d="M4 10h16M4 16h23M4 22h16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><path d="M23 7l6 9-6 9" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function costChips(cost: Partial<Record<ItemId, number>>, inv: Partial<Record<ItemId, number>>, cls = ''): string {
  return Object.entries(cost).map(([id, n]) => {
    const have = (inv[id as ItemId] || 0) >= (n as number);
    return '<span class="chip ' + (have ? 'ok' : 'lack') + ' ' + cls + '">' + tinyItemIcon(id as ItemId) + esc(ITEMS[id as ItemId].name) + ' ' + n + '</span>';
  }).join('');
}

type Panel = 'station' | 'atlas' | 'industry' | 'fuel' | 'stats' | 'tech' | 'inv' | 'menu' | 'save' | 'help' | 'victory' | 'bag' | null;

export class UI {
  root: HTMLElement;
  handler: (action: string, id?: string, value?: string) => void;
  info: UIInfo | null = null;
  private towerKey='';
  panel: Panel = null;
  private top!: HTMLElement; private buildbar!: HTMLElement; private inspectorWrap!: HTMLElement; private startScreen!: HTMLElement;
  private guideEl!: HTMLElement; private modal!: HTMLElement; private toastEl!: HTMLElement;
  private toastTimer = 0; private lastHtmlSig = ''; private buildbarSig = '';
  private buildCategory = 'all';
  private techSelected: string | null = null;
  private onImportFile?: (file: File) => void;

  constructor(root: HTMLElement, handler: (action: string, id?: string, value?: string) => void, onImportFile: (file: File) => void, private music: Music) {
    this.root = root; this.handler = handler; this.onImportFile = onImportFile;
    root.innerHTML = `
      <div id="topbar"></div>
      <div id="guide"></div>
      <div id="plan" class="hidden"></div>
      <div id="inspector"></div>
      <div id="buildbar"></div>
      <div id="toast"></div>
      <button id="dyson-exit" class="hidden" data-action="toggle-dyson">返回星球</button>
      <output id="dyson-build" class="hidden"></output>
      <div id="joy" aria-label="移动摇杆"><div id="joy-base"><div id="joy-knob"></div><span class="joy-dir">▲</span></div></div>
      <div id="actions">
        <button id="btn-boost" class="act in-flight" data-hold="boost" title="按住加速 (Shift)">${boostGlyph}<span>加速</span></button>
        <button id="btn-rise" class="act in-flight" data-hold="rise" title="按住上升 (R)">${liftGlyph}<span>上升</span></button>
        <button id="btn-burst" class="act in-flight" data-action="burst" title="速率芯 (V)">${cellGlyph}<span>速率芯</span></button>
        <button id="btn-fly" class="act" data-action="fly" title="起飞 / 降落 (Space)">${flightGlyph()}<span>起飞</span></button>
        <button id="btn-sink" class="act in-flight" data-hold="sink" title="按住下降 (C)">${liftGlyph}<span>下降</span></button>
      </div>
      <div id="speed" class="hidden"></div>
      <div id="rotate-hint"><div class="rot-ic"></div><b>横屏模式</b><span>旋转设备继续</span></div>
      <div id="modal" class="hidden"></div>
      <div id="start-screen" class="hidden"></div>`;
    this.top = root.querySelector('#topbar')!;
    this.guideEl = root.querySelector('#guide')!;
    this.inspectorWrap = root.querySelector('#inspector')!;
    this.buildbar = root.querySelector('#buildbar')!;
    this.toastEl = root.querySelector('#toast')!;
    this.modal = root.querySelector('#modal')!;
    this.startScreen = root.querySelector('#start-screen')!;
    // A second touch may not generate a compatibility click while the first drives.
    bindBeltNudge(root.querySelector<HTMLElement>('#plan')!,handler);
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
      if (action === 'music-toggle') {
        this.music.setVolume(this.music.volume || 55, !this.music.silent);
        this.music.save();
        this.updateMusic();
      }
      else if(action==='pick-stack'){
        this.dropKey=this.dropKey===el.dataset.id?'':el.dataset.id!;
        this.patchBag(this.lastState!);
      }
      else if (action === 'panel') { this.openPanel(el.dataset.panel as Panel); }
      else if(action==='power-scope'){
        const summary=this.modal.querySelector<HTMLElement>('.power-summary');
        if(summary)summary.dataset.powerScope=el.dataset.id??'planet';
        if(this.lastState)this.patchStats(this.lastState);
      }
      else if(action==='pick-chamber'||action==='cancel-chamber'){
        const picker=this.modal.querySelector<HTMLElement>('.mech-picker')!;
        picker.hidden=action==='cancel-chamber';
        picker.innerHTML=picker.hidden?'':chamberPicker(this.lastState!,Number(el.dataset.id));
      }
      else if(action==='manage-tower'){this.towerKey=el.dataset.id!;this.previewGalaxy=undefined;this.openPanel('station');}
      else if (action === 'build-category') { const cat=el.dataset.id!;
        this.buildCategory=cat===this.buildCategory?'':cat;
        this.patchBuildbar(); }
      else if (action === 'tech-select') { this.techSelected=el.dataset.id!;patchResearch(this.modal,this.lastState!,this.techSelected,true); }
      else if(action==='planet') {
        const [i,j]=el.dataset.id!.split(',').map(Number);
        this.showSurvey(i,j);
      } else if(action==='hide-survey') this.startScreen.querySelector('.survey-info')?.remove();
      else if (action === 'start-new') this.renderStartNew();
      else if (action === 'start-settings') this.renderStartNew(true);
      else if (action === 'start-back') this.renderStartMenu();
      else if (action === 'start-random') this.randomStartSeed();
      else if (action === 'map-reset') {
        this.resetPreview();
        if(this.previewGalaxy) this.showSurvey(0,0);
      }
      else if (action === 'start-load') this.renderStartSlots();
      else if (action === 'pick-slot') this.pickSlot(Number(el.dataset.id));
      else if (action === 'start-import') this.startScreen.querySelector<HTMLInputElement>('#start-import-file')?.click();
      else this.handler(action, el.dataset.id, el.dataset.value);
    });
    window.addEventListener('keydown', (ev) => {
      if (this.startVisible || root.classList.contains('removing') || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (ev.code === 'KeyF' || ev.code === 'KeyE') { if (this.panel) this.closePanel(); else this.openPanel('bag'); this.handler('panel-refresh'); }
      if (ev.code === 'KeyT') { if (this.panel) this.closePanel(); else this.openPanel('tech'); this.handler('panel-refresh'); }
    });
    root.addEventListener('input', ev => {
      const el = ev.target as HTMLInputElement;
      if (el.id !== 'music-volume') return;
      this.music.setVolume(el.valueAsNumber);
      this.updateMusic();
    });
    root.addEventListener('keydown', ev => {
      if ((ev.target as HTMLElement).closest('.music-control')) ev.stopPropagation();
    });
    root.addEventListener('change', (ev) => {
      const t = ev.target as HTMLInputElement;
      if (t.id === 'music-volume') this.music.save();
      if (t?.id === 'save-slot-select') {
        const slot = t.value;
        t.value = String(this.info?.saveSlot);
        this.handler('select-save-slot', slot);
        return;
      }
      if (t && (t.id === 'import-file' || t.id === 'start-import-file') && t.files && t.files[0]) { this.onImportFile?.(t.files[0]); t.value = ''; }
    });
  }

  private startSave?: number;
  startScene!: HTMLElement;
  previewGalaxy?: Galaxy;
  previewEcology:WorldSettings['ecology']='varied';
  readonly previewRotation = new Quaternion();
  // Start over the home planet. Pinch or wheel out to reveal the home system
  // and then the full three-dimensional galaxy.
  mapTarget={system:0,planet:0,known:true};
  previewZoom = 2.4;
  private resetPreview() {
    this.mapTarget={system:0,planet:0,known:true};
    this.previewRotation.identity();
    this.previewZoom = 2.4;
  }

  get startVisible() { return !this.startScreen.classList.contains('hidden'); }
  showStartMenu(seed?: number) {
    this.startSave = seed;
    this.root.classList.add('launching');
    this.startScreen.classList.remove('hidden');
    this.renderStartMenu();
  }
  hideStartMenu() {
    this.root.classList.remove('launching');
    this.startScreen.classList.add('hidden');
    this.startScreen.replaceChildren();
    this.previewGalaxy = undefined;
  }
  private renderStartMenu() {
    this.previewGalaxy = undefined;
    this.startScreen.innerHTML = `
      <section class="start-layout" aria-label="星茧主菜单">
        <div class="start-brand">
          <svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4">
            <circle cx="32" cy="32" r="21" stroke-dasharray="48 18" />
            <ellipse cx="32" cy="32" rx="10" ry="31" transform="rotate(42 32 32)" stroke="#ffbf68" />
            <path d="M32 16 Q33 31 45 32 Q33 33 32 48 Q31 33 19 32 Q31 31 32 16" fill="currentColor"/>
          </svg>
          <strong>星茧</strong><span>STARLOOM</span>
        </div>
        <nav class="start-actions">
          <button data-action="start-new">新游戏</button>
          <button data-action="start-continue" ${this.startSave === undefined ? 'disabled' : ''}>继续游戏</button>
          <button data-action="start-load">载入存档</button>
          <button data-action="start-settings">世界设定</button>
        </nav>
        <div class="start-scene" aria-hidden="true"></div>
        ${this.musicControl(true)}
      </section>`;
    this.startScene = this.startScreen.querySelector('.start-scene')!;
  }
  private renderStartSlots() {
    const slots=this.info?.saveSlots??[];
    const cards = slots.map(s => `
      <button class="save-slot-card" data-action="pick-slot" data-id="${s.slot}">
        <b>存档位 ${s.slot}${s.active && s.exists ? ' · 最近使用' : ''}</b>
        <span>${s.corrupt ? '存档损坏' : s.exists ? `种子 ${s.seed} · ${s.minutes} 分钟 · ${s.buildings} 座建筑` : '空存档位'}</span>
        ${s.savedAt ? `<small>${new Date(s.savedAt).toLocaleString()}${s.recovered ? ' · 备份恢复' : ''}</small>` : ''}
      </button>`).join('');
    this.startScreen.innerHTML = `<section class="start-settings start-slots">
      <header><h1>载入存档</h1><output></output></header>
      <div class="save-slot-list">${cards}</div>
      <footer>
        <button data-action="start-back">返回</button>
        <button data-action="start-import">导入存档</button>
        <button data-action="start-export">导出存档</button>
        <button class="start-confirm" data-action="start-load-slot">载入游戏</button>
      </footer>
      <input id="start-import-file" type="file" accept=".json,application/json,text/plain" hidden>
    </section>`;
    this.startScene = this.startScreen;
    this.pickSlot(this.info?.saveSlot ?? 1);
    this.startScreen.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
  }
  get pickedSlot() {
    return Number(this.startScreen.querySelector<HTMLElement>('.save-slot-card[aria-pressed=true]')?.dataset.id);
  }
  private pickSlot(slot: number) {
    const target = this.info?.saveSlots?.find(s => s.slot === slot);
    if (!target) return;
    this.startScreen.querySelectorAll<HTMLElement>('.save-slot-card').forEach(card =>
      card.setAttribute('aria-pressed', String(Number(card.dataset.id) === slot)));
    this.startScreen.querySelector('output')!.textContent = `已选存档位 ${slot}`;
    this.startScreen.querySelectorAll<HTMLButtonElement>('[data-action=start-export],[data-action=start-load-slot]').forEach(button => {
      button.disabled = !target.exists;
      button.dataset.id = String(slot);
    });
  }
  private renderStartNew(settings = false) {
    this.startScreen.innerHTML = `
      <section class="start-settings world-setup">
        <header><h1>${settings ? '世界设定' : '建立新世界'}</h1>
          <output class="world-info"></output>
          <button data-action="map-reset" title="复位视角" aria-label="复位视角">复位视角</button>
        </header>
        <div class="world-fields">
          <label>存档位<select id="start-new-slot">${(this.info?.saveSlots??[]).map(s=>`<option value="${s.slot}" ${s.slot===((this.info?.saveSlots??[]).find(x=>!x.exists&&!x.corrupt)?.slot??this.info?.saveSlot??1)?'selected':''}>${s.slot} · ${s.corrupt?'损坏':s.exists?`已有存档（种子 ${s.seed}）`:'空位'}</option>`).join('')}</select></label>
          <label>世界种子<input id="start-seed" inputmode="numeric" maxlength="10" value="20261216" enterkeyhint="done"></label>
          <label>星系规模<select id="start-size">
            <option value="compact">紧凑 · 5</option><option value="standard" selected>标准 · 8</option><option value="vast">辽阔 · 12</option>
          </select></label>
          <label>资源丰度<select id="start-resources">
            <option value="0.25">25% · 极难</option><option value="0.5">50% · 困难</option><option value="0.75">75%</option><option value="1" selected>100%</option><option value="1.5">150%</option><option value="2">200%</option>
          </select></label>
          <label>生态分布<select id="start-ecology">
            <option value="varied">多样</option><option value="frontier">边疆</option><option value="abundant">繁茂</option>
          </select></label>
        </div>
        <div class="seed-preview-stage" data-seed-preview role="img" aria-label="三维星图"></div>
        <footer>
          <button data-action="start-back">返回</button>
          <button class="start-confirm" data-action="start-new-confirm">开始游戏</button>
          <button data-action="start-random">随机种子</button>
        </footer>
      </section>`;
    this.startScene = this.startScreen.querySelector('[data-seed-preview]')!;
    this.startScreen.querySelector('.world-fields')!.addEventListener('input', () => this.updatePreview());
    this.seedInput.onkeydown = e => { if (e.key === 'Enter') this.seedInput.blur(); };
    this.resetPreview();
    this.bindSeedPreview();
    this.updatePreview();
  }

  private get seedInput() { return this.startScreen.querySelector<HTMLInputElement>('#start-seed')!; }
  getStartSeed() { return Number(this.seedInput.value); }
  getStartSlot() { return Number(this.startScreen.querySelector<HTMLSelectElement>('#start-new-slot')?.value ?? 1); }
  getStartSettings(): WorldSettings {
    const value = (id: string) => this.startScreen.querySelector<HTMLSelectElement>(id)!.value;
    return { galaxySize: value('#start-size') as WorldSettings['galaxySize'],
      ecology: value('#start-ecology') as WorldSettings['ecology'], resourceMultiplier: Number(value('#start-resources')) };
  }
  private randomStartSeed() {
    this.seedInput.value = String(Math.floor(Math.random() * 2147483646) + 1);
    this.updatePreview();
  }
  private updatePreview() {
    const seed = this.getStartSeed();
    const valid = /^\d+$/.test(this.seedInput.value) && seed > 0 && seed <= 2147483647;
    this.startScreen.querySelector<HTMLButtonElement>('.start-confirm')!.disabled = !valid;
    this.seedInput.setAttribute('aria-invalid', String(!valid));
    const info = this.startScreen.querySelector('output')!;
    if (!valid) { info.textContent = '种子范围 1 至 2147483647'; return; }
    const settings=this.getStartSettings();
    this.previewEcology=settings.ecology;
    const galaxy = this.previewGalaxy = generateGalaxy(seed, settings);
    this.startScreen.querySelector('.survey-info')?.remove();
    this.resetPreview();
    this.mapLabels(galaxy);
    const planets = galaxy.systems[0].planets;
    info.textContent = `${galaxy.systems.length} 个星系　启明系 ${planets.length} 颗行星　${planets.filter(p => p.hasLife).length} 颗生命星球`;
  }

  private showSurvey(i:number,j:number) {
    const galaxy=this.previewGalaxy!;
    const known=explored(galaxy,i,this.startVisible?undefined:this.lastState!);
    if(!known) j=-1;
    this.mapTarget={system:i,planet:j,known};
    this.previewZoom=known?2.4:.62;
    this.mapLabels(galaxy);
    const host=this.startScene.parentElement!;
    let pane=host.querySelector<HTMLElement>('.survey-info');
    if(!pane) {pane=document.createElement('aside');pane.className='survey-info';host.appendChild(pane);}
    pane.innerHTML=survey(this.previewGalaxy!,i,j,this.startVisible?undefined:this.lastState!);
    pane.scrollTop=0;
    const select=pane.querySelector('select')!;
    select.onchange=()=>this.showSurvey(+select.value,-1);
    this.startScene.querySelectorAll<HTMLElement>('.map-label').forEach(node=>node.classList.toggle('chosen',
      Number(node.dataset.index)===i && Number(node.dataset.planet??-1)===j));
  }

  private mapLabels(galaxy:Galaxy) {
    const home=this.mapTarget.system;
    const labels=galaxy.systems.map((system,i) => {
      const name = document.createElement('span');
      name.className = 'map-label ' + (system.id === galaxy.homeSystemId ? 'home' : system.starType);
      name.textContent = system.name;
      name.dataset.index=String(i);
      name.tabIndex=0; name.setAttribute('role','button');
      name.onkeydown=e=>{if(e.key==='Enter'||e.key===' ') this.showSurvey(i,-1);};
      return name;
    });
    if(this.mapTarget.known) galaxy.systems[home].planets.forEach((planet,j)=>{
      const name=labels[home].cloneNode(false) as HTMLElement;
      name.textContent=planet.name;
      name.dataset.planet=String(j);
      name.onkeydown=e=>{if(e.key==='Enter'||e.key===' ') this.showSurvey(home,j);};
      labels.push(name);
    });
    this.startScene.replaceChildren(...labels);
  }

  private bindSeedPreview() {
    const el = this.startScene;
    const pointers = new Map<number, PointerEvent>();
    const zoom = (factor:number) => this.previewZoom = Math.max(.62,Math.min(this.mapTarget.known?3:.62,this.previewZoom*factor));
    el.onwheel = e => { e.preventDefault(); zoom(Math.exp(-Math.max(-180,Math.min(180,e.deltaY))*.001)); };
    let tap:PointerEvent|undefined;
    el.onpointerdown = e => {
      tap=pointers.size?undefined:e;
      if (pointers.size >= 2) return;
      pointers.set(e.pointerId,e);
      el.setPointerCapture(e.pointerId);
    };
    el.onpointermove = e => {
      if(tap && Math.hypot(tap.clientX-e.clientX,tap.clientY-e.clientY)>6) tap=undefined;
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const other = [...pointers.values()].find(p => p.pointerId !== e.pointerId);
      if (other) {
        const distance = (p:PointerEvent) => Math.max(8,Math.hypot(p.clientX-other.clientX,p.clientY-other.clientY));
        zoom(distance(e)/distance(prev));
      } else {
        // Rotate around screen-space axes even after crossing either pole.
        const dx = e.clientX-prev.clientX, dy = e.clientY-prev.clientY;
        const angle = Math.hypot(dx,dy) * Math.min(.016, Math.max(.007, 3/el.clientHeight));
        if (angle) this.previewRotation.premultiply(
          new Quaternion().setFromAxisAngle(new Vector3(dy,dx,0).normalize(),angle)
        ).normalize();
      }
      pointers.set(e.pointerId,e);
    };
    el.onlostpointercapture = el.onpointercancel = e => { pointers.delete(e.pointerId); tap=undefined; };
    el.onpointerup=e=>{
      pointers.delete(e.pointerId);
      if(tap?.pointerId!==e.pointerId) return;
      const label=(tap.target as Element).closest<HTMLElement>('.map-label');
      tap=undefined;
      const inspect=(node:HTMLElement)=>this.showSurvey(Number(node.dataset.index),Number(node.dataset.planet??-1));
      if(label) return inspect(label);
      const b=el.getBoundingClientRect();
      let d=Infinity,nearest:HTMLElement|undefined;
      for(const node of el.querySelectorAll<HTMLElement>('.map-label')) {
        if(node.hidden) continue;
        const delta=Math.hypot(e.clientX-b.left-b.width/2-Number(node.dataset.mx),e.clientY-b.top-b.height/2-Number(node.dataset.my));
        if(delta<d && delta<=Math.max(20,Number(node.dataset.radius))) {d=delta;nearest=node;}
      }
      if(nearest) inspect(nearest);
    };
  }

  toast(msg: string, kind: 'info' | 'warn' | 'good' = 'info') {
    this.toastEl.textContent = msg;
    this.toastEl.className = 'show ' + kind;
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { this.toastEl.className = ''; }, 2400);
  }

  private dropKey='';
  openPanel(p: Panel) {
    this.dropKey='';
    this.modal.classList.toggle('atlas-mode',p==='atlas');
    this.panel = p;
    this.modal.classList.toggle('hidden', !p);
    this.renderPanel();
  }
  closePanel() { if(this.panel==='atlas')this.previewGalaxy=undefined;this.modal.classList.remove('atlas-mode');this.panel = null; this.modal.classList.add('hidden'); this.modal.innerHTML = ''; }

  update(state: GameState, info: UIInfo) {
    this.info = info;
    const inv = state.inv;
    const grid=powerReport(state),ps=grid.total;
    const u = unlocked(state);
    // ---- topbar (compact) ----
    const powerCls=powerHeaderState(grid);
    const active = state.active;
    const canAny = TECHS.some(t => canResearch(state, t.id).ok);
    const sails = state.dyson?.sails || 0;
    const topHtml = `
      <div class="brand" data-action="panel" data-panel="menu">星茧<span>STARLOOM</span></div>
      <div class="pills">
        <button class="pill ${powerCls}" data-action="panel" data-panel="stats" title="点击查看电力统计。不同电网的余电不能跨网共享">${Math.round(ps.supply)}<em>/${Math.round(ps.demand)}</em></button>
        <button class="pill sail" data-action="toggle-dyson" title="星茧视图">☀ ${sails}<em>/${SAIL_GOAL}</em></button>
        <button class="pill energy" data-action="panel" data-panel="fuel" title="工程机甲"></button>
      </div>
      <div class="topbtns">
        <button class="tbtn" data-action="panel" data-panel="atlas" title="星系勘探">星图</button>
        <button class="tbtn" data-action="panel" data-panel="industry" title="工程图谱">图谱</button>
        <button class="tbtn" data-action="panel" data-panel="stats" title="生产统计" aria-label="生产统计"><span class="chart-icon"></span></button>
        <button class="tbtn ${canAny && !active ? 'pulse' : ''}" data-action="panel" data-panel="tech" title="科技研究">科技</button>
        <button class="tbtn" data-action="panel" data-panel="bag" title="背包 · 合成">背包</button>
        <button class="tbtn" data-action="panel" data-panel="menu" title="菜单">菜单</button>
      </div>`;
    if (this.lastHtmlSig !== topHtml) { this.lastHtmlSig = topHtml; this.top.innerHTML = topHtml; }
    const battery=this.top.querySelector<HTMLElement>('.energy')!;
    battery.textContent=(grid.mechKW>0?'⚡':'')+Math.ceil(state.charge??60)+' MJ';
    battery.title=grid.mechKW>0?'电网补能 +'+Math.round(grid.mechKW)+' kW':'工程机甲';
    battery.classList.toggle('bad',(state.charge??60)<12);
    this.top.classList.toggle('hidden', info.dysonMode);
    const de = this.root.querySelector('#dyson-exit') as HTMLElement;
    de.classList.toggle('hidden', !info.dysonMode);
    const status = this.root.querySelector<HTMLElement>('#dyson-build')!;
    status.classList.toggle('hidden', !info.dysonMode);
    if (info.dysonMode) {
      const build = dysonBuild(sails);
      status.textContent = state.project?.rockets ? '外层骨架 '+state.project.rockets+' / '+goal.rockets+'　集光板 '+state.project.panels+' / '+goal.panels : build.phase + '　' + Math.min(sails,SAIL_GOAL) + ' / ' + SAIL_GOAL;
      status.style.setProperty('--built', ((state.project?.rockets?state.project.panels/goal.panels:build.progress)*100)+'%');
    }
    const joy = this.root.querySelector('#joy') as HTMLElement | null;
    if (joy) joy.classList.toggle('hidden', info.dysonMode);
    const ap = this.root.querySelector('#auto-place') as HTMLElement | null;
    if (ap) { ap.classList.toggle('on', info.sorting); ap.classList.toggle('hidden',info.dysonMode); }

    const fl = info.flight;
    this.root.classList.toggle('airborne', !!fl?.airborne);
    const actions = this.root.querySelector<HTMLElement>('#actions')!;
    actions.classList.toggle('hidden', info.dysonMode);
    actions.classList.toggle('flying', !!fl?.flying);
    const sp = this.root.querySelector<HTMLElement>('#speed')!;
    sp.classList.toggle('hidden', info.dysonMode || !fl?.airborne);
    if (fl) {
      const button = (id:string, label:string, active:boolean) => {
        const el=actions.querySelector<HTMLButtonElement>('#btn-'+id)!;
        el.classList.toggle('on',active);
        const text=el.querySelector('span')!;
        if(text.textContent!==label) text.textContent=label;
        return el;
      };
      button('fly',fl.flying?'降落':fl.airborne?'接管':'起飞',fl.flying);
      button('boost','加速',fl.boost).disabled=fl.burst;
      button('burst',fl.burst?Math.ceil(state.boostLeft??0)+' s':'速率芯',fl.burst).disabled=!fl.escaped;
      if(fl.airborne) {
        const mode=!fl.flying?'着陆':fl.orbit?(fl.boost?'加速':'环绕'):fl.burst?'速率飞行':
          fl.escaped?(fl.boost?'加速':fl.speed>.1?'巡航':'静止'):
          fl.vertical>.2?'爬升':fl.vertical<-.2?'下降':fl.speed>.1?'巡航':'近地飞行';
        const zone=fl.orbit?'同步轨道':fl.alt<ATMOSPHERE_HEIGHT?'大气层':fl.escaped?'已脱离':'近地';
        const target=escapeSpeed(fl.alt).toFixed(1);
        const height=fl.alt>=10000?(fl.alt/1000).toFixed(1)+' km':Math.round(fl.alt)+' m';
        const detail=fl.orbit?'逃逸 '+target+' m/s':
          fl.alt<ATMOSPHERE_HEIGHT?'出大气层 '+ATMOSPHERE_HEIGHT+' m':
          !fl.escaped && !fl.boost?'同步高度 '+Math.round(orbitalProfile(state).altitude)+' m':
          !fl.escaped?'逃逸 '+target+' m/s':state.boostLeft?'余量 '+Math.ceil(state.boostLeft)+' s':'速率芯 × '+(state.burstCount??0);
        const html='<header>'+mode+'<small>'+zone+' · '+height+'</small></header>'+
          '<b>'+fl.speed.toFixed(1)+' <em>/ '+fl.cap+' m/s</em><small>'+Math.round(fl.power*1000)+' kW</small></b>'+
          '<div class="sp-bar"><i style="width:'+Math.min(100,100*fl.speed/fl.cap)+'%"></i></div>'+
          '<footer>'+detail+'<small>'+(fl.escaped?0:gravity(fl.alt)).toFixed(2)+' m/s²</small></footer>';
        if(sp.dataset.sig!==html){sp.dataset.sig=html;sp.innerHTML=html;}
      }
    }

    // ---- guide / tutorial line (only when there is something to say; hidden in build mode on small screens handled by CSS) ----
    const g = info.dysonMode ? '星茧视图' : info.buildMode === 'belt'
      ? '拖动铺带 · 升降调整坡度'
      : info.guide;
    const building = (info.buildMode || info.sorting) && !info.dysonMode;
    this.root.classList.toggle('planning',!!building);
    const modes = ['precise', 'batch'].map((m, i) =>
      '<button class="mode ' + (info.mode === m ? 'on' : '') + '" data-action="place-mode" data-id="' + m + '">' + ['单格','批量'][i] + '</button>').join('');
    const batch = info.buildMode !== 'belt' && info.mode === 'batch' && !info.sorting && !info.bridging;
    const guideHtml = building ? '<span class="dirs">' + (info.stacking?(info.buildMode==='lab'?'叠加研究站':'叠加储存箱'):info.moving?'移动 ×'+info.moving:info.sorting?'分拣器':info.bridging?'跨线桥':
        info.buildMode==='belt'?(state.kits?'<button class="mode '+(info.fineLanes?'on':'')+'" data-action="fine-lanes" aria-pressed="'+info.fineLanes+'">精铺</button>':'')+'<button data-action="height" data-id="-1" title="下降">下降</button><span class="belt-label">'+(info.height?'高架 '+info.height:'地面')+'</span><button data-action="height" data-id="1" title="上升">上升</button>':modes) +
      '<button data-action="cancel-build" class="x" title="退出建造">✕</button></span>' : '<span class="gt">' + esc(g) + '</span>';
    if (this.guideEl.dataset.sig !== guideHtml) { this.guideEl.dataset.sig = guideHtml; this.guideEl.innerHTML = guideHtml; }
    this.guideEl.classList.toggle('hidden', info.dysonMode || !!info.selected || !g || (!!fl?.airborne && !building));
    this.guideEl.classList.toggle('placing', !!building);
    const plan = this.root.querySelector<HTMLElement>('#plan')!;
    const show = !!building;
    plan.classList.toggle('hidden', !show);
    if (show) {
      const a = info.anchor;
      const left = info.pathCount>1 ?
        '<button data-action="undo-cell" title="撤回最后一格" aria-label="撤回最后一格">↶</button>' +
        (batch ? '<button data-action="all-drafts" class="mode '+(info.focus===null?'on':'')+'">全部</button>' : '') :
        '';
      const rotate=info.stacking||info.bridging||info.moving?'':info.sorting?'<button data-action="reverse-sorter" title="交换起点和终点">⇄</button>':
        '<button data-action="dir-button" title="旋转" data-id="' + (info.beltDir+1)%4 + '">↻</button>';
      const nudge=info.canNudge?'<button class="belt-nudge" aria-label="滑动微调传送带位置" title="上下或左右滑动微调"><i></i>微调</button>':'';
      const controls='<div class="dirs shift">'+left+nudge+'</div><div class="dirs commit">'+rotate+
        (a?'<button class="mode" data-action="clear-plan">取消</button><button class="mode on" data-action="confirm-line"' + (info.reason ? ' disabled' : '') + '>确认</button>':'')+'</div>';
      if (plan.dataset.sig !== controls) {
        plan.dataset.sig = controls;
        plan.innerHTML = '<span></span>' + controls;
      }
      plan.firstElementChild!.textContent = info.sorting && (!info.anchor || info.reason==='选择终点') ? info.summary : info.reason || info.summary;
      plan.classList.toggle('ready',!!a&&!info.reason);
      plan.classList.toggle('blocked', !!info.reason && !(info.sorting && (!a || info.reason==='选择终点')));
    }

    // ---- buildbar: compact icon tiles; costs only in a tooltip row for the selected/affordable state ----
    // The skeleton is built once; per-frame updates only patch classes / badge / cost line.
    // (Rebuilding innerHTML every tick detached buttons mid-tap and made Playwright report "not stable".)
    if (!this.buildbarSig) {
      this.buildbarSig = BUILD_ORDER.join(',');
      const tools:Kit[]=[...BUILD_ORDER]; tools.splice(1,0,'sorter');
      const groups:Record<string,{name:string;ids:Kit[]}>= {
        logistics:{name:'物流',ids:['belt','sorter','storage','tower','relay']},
        extraction:{name:'采集',ids:['miner','pump','well']},
        production:{name:'生产',ids:['smelter','assembler','refinery','chemical','separator','lab']},
        power:{name:'能源',ids:['wind','pole','pylon','spaceRelay','solar','thermal','nuclear','fusionPlant','exchange']},
        orbital:{name:'轨道',ids:['ejector','launchpad']},
      };
      const known=new Set(Object.values(groups).flatMap(g=>g.ids));
      groups.logistics.ids.push(...tools.filter(id=>!known.has(id)));
      const tabs='<div class="bb-categories"><button class="select-area" data-action="box-select"><svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M7 2H2v5m11-5h5v5M2 13v5h5m11-5v5h-5"/><path d="M6 6h8v8H6z" stroke-dasharray="2 2"/></svg>框选</button>'+[...Object.entries(groups).map(([id,g])=>[id,g.name] as const),['all','全部']].map(([id,name])=>
        '<button class="bb-cat" data-action="build-category" data-id="'+id+'">'+name+'</button>').join('')+'</div>';
      const scroll=Object.entries(groups).map(([key,g])=>'<div class="bb-group" data-group="'+key+'"><span class="bb-group-name">'+g.name+'</span><div class="bb-scroll">'+g.ids.map(id=>
        '<button class="bb" data-action="'+(id==='sorter'?'sorter':'build-button')+'" data-id="'+id+'" title="'+equipment[id].name+'"><span class="bb-ic">'+glyph(id)+'<i class="bb-count"></i></span><span class="bb-nm">'+equipment[id].short+'</span></button>'
      ).join('')+'</div></div>').join('');
      this.buildbar.innerHTML=tabs+'<div class="bb-drawer">'+scroll+'</div>'+'<div class="bb-hint"><span class="bb-gt"></span><span class="bb-costline"></span></div>';
    }
    for(const btn of this.buildbar.querySelectorAll<HTMLElement>('.bb')) {
      const id=btn.dataset.id as Kit,n=state.kits?.[id]??0;
      btn.classList.toggle('sel',id==='sorter'?info.sorting:info.buildMode===id);
      btn.classList.toggle('locked',id!=='sorter'&&!u.buildings.has(id));
      btn.classList.toggle('poor',!n);
      const badge=btn.querySelector('i')!;
      if(badge.textContent!==String(n)) badge.textContent=String(n);
    }
    const gtEl = this.buildbar.querySelector('.bb-gt') as HTMLElement | null;
    const gtTxt = info.buildMode ? BUILDINGS[info.buildMode].hint : '选择建筑 · 拖动预览';
    if (gtEl && gtEl.textContent !== gtTxt) gtEl.textContent = gtTxt;
    const costEl = this.buildbar.querySelector('.bb-costline') as HTMLElement | null;
    const costHtml=info.buildMode?'库存 '+(state.kits?.[info.buildMode]??0):'';
    if (costEl && costEl.innerHTML !== costHtml) costEl.innerHTML = costHtml;
    this.patchBuildbar();
    this.buildbar.classList.toggle('hidden', info.dysonMode);

    // ---- inspector (selected tile) ----
    const selTile: Tile | undefined = info.selected ? state.tiles[info.selected.x + ',' + info.selected.y] : undefined;
    if (selTile) this.renderInspector(state, selTile.type==='belt'?paths(selTile)[info.selected?.layer??0]??selTile:selTile, info, grid);
    else if (this.inspectorWrap.innerHTML) { this.inspectorWrap.innerHTML = ''; this.inspectorKey = ''; }

    // ---- panel refresh (tech only autoupdates) ----
    // the tech panel patches its own DOM in place; other panels are static while open (no rebuild → buttons stay clickable)
    if (this.panel === 'tech') patchResearch(this.modal,state,this.techSelected);
    if(this.panel==='station')patchTower(this.modal,state,this.towerKey);
    if (this.panel === 'fuel') patchCharacter(this.modal,state,grid.mechKW);
    if (this.panel === 'industry') patchIndustry(this.modal,state);
    if (this.panel === 'bag') this.patchBag(state);
    if (this.panel === 'stats') this.patchStats(state);
  }

  private patchBuildbar() {
    const drawer=this.buildbar.querySelector<HTMLElement>('.bb-drawer')!;
    if(drawer.dataset.open===this.buildCategory)return;
    drawer.dataset.open=this.buildCategory;
    for(const tab of this.buildbar.querySelectorAll<HTMLElement>('.bb-cat'))tab.setAttribute('aria-pressed',String(tab.dataset.id===this.buildCategory));
    for(const group of drawer.querySelectorAll<HTMLElement>('.bb-group'))group.hidden=this.buildCategory!=='all'&&group.dataset.group!==this.buildCategory;
    drawer.hidden=!this.buildCategory;
    drawer.scrollLeft=0;
  }

  private inspectorKey = '';
  private storage=new StoragePanel((a,id,value)=>this.handler(a,id,value),()=>this.haptic());
  private renderInspector(state: GameState, t: Tile, info: UIInfo, grid:GridReport) {
    const base=t;
    const ps=grid.byTile.get(base)??grid.offline;
    t=floorAt(base,info.selected?.storey)??base;
    const b = BUILDINGS[t.type as BuildingId];
    const tierTools=(tier:number|undefined,action:string,id?:number)=>{
      const current=tier??1;
      if(current>=3)return '<span class="tag">III 级 · 已达上限</span>';
      const kind=id!==undefined?'sorter':t.type;
      if(replacement(kind,2))return ([2,3] as const).filter(n=>n>current).map(n=>{
        const part=replacement(kind,n)!,tech=gradeTech(kind,n),known=state.done.includes(tech);
        const count=state.inv[part]??0;
        const label=known?ITEMS[part].name+' ×1 · 持有 '+count:'需'+TECHS.find(v=>v.id===tech)!.name;
        return '<button class="btn '+(known&&count?'good':'locked')+'" data-action="'+action+'" data-value="'+n+'"'+(id===undefined?'':' data-id="'+id+'"')+(known&&count?'':' disabled')+'>'+tinyItemIcon(part)+' 升级 · '+label+'</button>';
      }).join('');
      const next=current+1,tech=upgradeTech(id!==undefined||t.type==='belt',next),cost=INDUSTRY_UPGRADE_COST[next as 2|3];
      const ready=state.done.includes(tech);
      const price=Object.entries(cost).map(([k,n])=>ITEMS[k as ItemId].name+' ×'+n).join(' · ');
      return '<button class="btn '+(ready?'good':'locked')+'" data-action="'+action+'"'+(id===undefined?'':' data-id="'+id+'"')+' '+(ready?'':'disabled')+' title="'+price+'">升级至 '+(next===2?'II':'III')+' 级 · '+(ready?price:'需'+TECHS.find(v=>v.id===tech)!.name)+'</button>';
    };
    const stackControl=(target:Tile,levels:number)=>{
      if(!stackable(target))return '';
      const limit=stackLimit(state,target);
      if(target.type==='lab'&&!state.done.includes('lab_stack'))return '<button class="btn locked" data-action="stack-storage" disabled title="研究「垂直实验室」后可堆叠研究站">需研究垂直实验室</button>';
      if(levels+1>=limit)return target.type==='storage'?'':
        '<span class="tag">'+(state.done.includes('lab_array')?'已达 8 层上限':'已达 4 层 · 研究矩阵阵列可提升至 8 层')+'</span>';
      const name=target.type==='lab'?'研究站':'储存箱';
      if(!state.kits?.[target.type])return '<button class="btn" data-action="stack-storage" title="制造 1 个'+name+'后即可叠加">需'+name+' ×1</button>';
      return '<button class="btn" data-action="stack-storage" title="消耗 1 个'+name+'">'+(target.type==='lab'?'叠加研究站':'叠加')+'</button>';
    };
    const stocks=['belt','smelter','assembler','sorter'].map(k=>[2,3].map(n=>state.inv[(k+'_'+n) as ItemId]??0).join(',')).join('/')+
      '/lab:'+String(state.kits?.lab??0)+'/storage:'+String(state.kits?.storage??0);
    const arm=info.selected?.sorter;
    if(arm){
      const i=state.sorters?.indexOf(arm)??-1;
      const details=!!info.selected?.details;
      const key=['sorter',stocks,i,arm.tier,details,state.done.length,arm.from,arm.to].join(':');
      if(this.inspectorKey!==key){
        this.inspectorKey=key;
        this.inspectorWrap.classList.toggle('dock-left',!!info.inspectLeft);
        this.inspectorWrap.innerHTML=sorterCard(state,arm,i,details,tierTools(arm.tier,'upgrade-sorter',i));
      }
      if(details)patchSorter(this.inspectorWrap,arm,grid);
      return;
    }
    const root=state.tiles[t.x+','+t.y];
    const layers=root.type==='belt'?paths(root):[];
    const key = [t.type, t.x, t.y, 'recipe' in t && t.recipe,t.type==='refinery'&&t.swapOutputs, 'tier' in t&&t.tier, state.done.length, info.copied, layers.length,info.selected?.layer,info.selected?.storey,info.selected?.details,stocks,topFloor(base),t.facing,(state.sorters??[]).map(f=>f.tier??1).join(','),state.sorters?.length].join(':');
    const top=topFloor(base);
    const level=info.selected?.storey??0;
    const floor=top?' · '+(level+1)+' 层':'';
    const name='<span class="ins-ic">'+buildingIcon(t.type)+'</span><span class="ins-name">'+esc(b.name)+floor+'</span>';
    const selector=top?`<div class="floor-switch">
        <button class="btn" data-action="select-floor" data-id="${level-1}" aria-label="下一层" ${level?'':'disabled'}>−</button>
        <b>${level+1} / ${top+1} 层</b>
        <button class="btn" data-action="select-floor" data-id="${level+1}" aria-label="上一层" ${level<top?'':'disabled'}>＋</button>
        </div>`:name;
    if(!info.selected?.details) {
      if(this.inspectorKey===key) return;
      this.inspectorKey=key;
      const extra=stackControl(base,top)||
        (t.type==='belt'?'<span class="belt-layer" aria-pressed="true">'+(t.level?'高架 '+t.level:'地面')+'</span><button class="btn" data-action="select-segment">全段选择</button>':'');
      this.inspectorWrap.innerHTML='<div class="ins-card selection-strip"><div class="ins-head">'+selector+'</div><div class="ins-quick">'+
        '<button class="btn primary" data-action="inspect-details">'+(t.type==='storage'?'打开':'详情')+'</button>'+extra+
        '<button class="btn" data-action="move-building">移动'+(top?'整组':'')+'</button><button class="btn danger" data-action="remove-building">回收'+(top?'本层':'')+'</button>'+
        '<button class="btn ghost" data-action="close-inspector" aria-label="取消选择">✕</button></div></div>';
      return;
    }
    let html = '';
    // dynamic fields are marked with data-dyn and updated in place (avoids rebuilding buttons every 0.2 s)
    if (t.type === 'belt') {
      const choices=layers.map((b,i)=>{
        const level=b.level??0,exit=b.rise??level;
        const title=b.elevated?'跨线桥':level!==exit?level+' → '+exit:level?'高架 '+level:'地面';
        return '<button class="btn belt-layer" data-action="belt-layer" data-id="'+i+'" aria-pressed="'+(t===b)+'">'+title+'</button>';
      }).join('');
      html = '<div class="ins-row"><span>'+choices+'</span><span>方向 <b class="amber">' + DIR_NAMES[t.dir as number] + '</b></span><span>Lv.'+(t.tier??1)+' · '+Math.round(logisticsRates(t.tier??1).belt)+' 件/分</span><span data-dyn="b0"></span></div>' +
        '<div class="ins-actions">'+tierTools(t.tier,'upgrade-industry')+'<button class="btn" data-action="rotate-belt">↻</button><button class="btn good" data-action="select-segment">全段选择</button>' +
        (layers.length>1||t.level||t.rise||t.fine?'':
          '<button class="btn" data-action="bridge" data-id="add">架桥</button>') + '</div>';
    } else if (t.type === 'miner'||t.type==='pump'||t.type==='well') {
      html = '<div class="ins-row">Lv.'+(t.tier??1)+' · '+(t.type==='miner'?'单点采速 ':'采速 ')+Math.round((t.type==='miner'?60/MINER_TIME:60)*INDUSTRY_RATE[t.tier??1])+'/分 · 功耗 '+Math.round(b.power*INDUSTRY_POWER[t.tier??1])+' kW</div><div class="bar"><i data-dyn="bar" style="width:0%"></i></div><div class="ins-row"><span data-dyn="state">开采中 · 0%</span><span data-dyn="out">出货 —</span></div>' +
        '<div class="ins-actions">'+tierTools(t.tier,'upgrade-industry')+'<button class="btn" data-action="collect"> 收取</button></div>';
    } else if(isTower(t)){
      html='<div class="ins-row" data-dyn="tower"></div><div class="ins-actions"><button class="btn primary" data-action="manage-tower" data-id="'+t.x+','+t.y+'">管理物流塔</button></div>';
    } else if (t.type === 'storage') {
      html='<div class="ins-actions"><button class="btn" data-action="stack-storage">叠加一层</button></div><div data-dyn="bins"></div>';
    } else if(t.type==='tank'){
      html='<div class="ins-row" data-dyn="tank-stock"></div><div class="ins-row sub" data-dyn="tank-ports"></div><div class="ins-actions"></div>';
    } else if(t.type==='thermal'||t.type==='nuclear'||t.type==='fusionPlant'){
      html='<div class="ins-row"><span>当前输出 <b class="good" data-dyn="gen"></b></span><span>额定 '+(-b.power)+' kW</span></div>'+
        '<div class="ins-row" data-dyn="fuel"></div><div class="ins-row sub" data-dyn="buffer"></div>'+
        '<div class="ins-actions"></div>';
    } else if(isPole(t.type)){
      html='<div class="ins-row">中继耗电 '+b.power+' kW</div>';
    } else if (t.type === 'wind' || t.type === 'solar') {
      html = '<div class="ins-row"><span>当前发电 <b class="good" data-dyn="gen"></b></span><span data-dyn="env"></span></div>' +
        '<div class="ins-row"><span>额定功率 '+(-b.power)+' kW</span></div>' +
        '<div class="ins-actions"></div>';
    } else if(t.type==='launchpad'){
      html='<div class="ins-row">装填 '+fmt(PAD_TIME/INDUSTRY_RATE[t.tier??1])+' 秒 · '+machinePower(t.type,t.tier??1)+' kW</div>'+
        '<div class="bar"><i data-dyn="bar"></i></div><div class="ins-row"><span data-dyn="in"></span><span data-dyn="state"></span></div>'+
        '<div class="ins-actions">'+tierTools(t.tier,'upgrade-industry')+'<button class="btn good" data-action="deliver">装填发射台</button></div>';
    } else if (t.type === 'ejector') {
      html = '<div class="bar"><i data-dyn="bar" style="width:0%"></i></div><div class="ins-row"><span data-dyn="in">太阳帆 0 / 40</span><span data-dyn="state">等待太阳帆</span></div>' +
        '<div class="ins-row"><span>星茧进度 <b class="amber">' + (state.dyson?.sails || 0) + ' / ' + SAIL_GOAL + '</b></span><span data-dyn="bag">背包 ' + (state.inv.solar_sail || 0) + ' 枚</span></div>' +
        '<div class="ins-row">'+fmt(60/EJECTOR_TIME*INDUSTRY_RATE[t.tier??1]*(state.done.includes('sail_boost')?2:1))+' 帆/分</div><div class="ins-actions">'+tierTools(t.tier,'upgrade-industry')+'<button class="btn good" data-action="load-sail-all">从背包装填</button><button class="btn" data-action="load-sail">+1</button></div>';
    } else {
      const mt = t as any;
      const machineTier=(mt.tier??1) as 1|2|3;
      const recs = RECIPE_BY_BUILDING[t.type] || [];
      const u = unlocked(state);
      const rec = mt.recipe ? RECIPES[mt.recipe as RecipeId] : null;
      let category='';
      const btns = recs.map(id => {
        const r = RECIPES[id]; const known = u.recipes.has(id);
        const minTier=INDUSTRY_RECIPE_TIER[id]??1, tierOk=(mt.tier??1)>=minTier, ok=known&&tierOk;
        const requirement=!known?' 🔒':!tierOk?' · '+(minTier===2?'II':'III')+'级':'';
        const section=id.startsWith('kit_')?'建筑与设备':/^(assembler|smelter|belt|sorter)_[23]$/.test(id)?'升级成品':'零件与组件';
        const heading=t.type==='assembler'&&section!==category?'<div class="recipe-section">'+section+'</div>':'';
        category=section;
        return heading+'<button class="rbtn ' + (mt.recipe === id ? 'sel ' : '') + (ok ? '' : 'locked ') + '" data-action="recipe" data-id="' + id + '"' + (ok ? '' : ' disabled') + ' title="'+(known&&!tierOk?'需要 '+(minTier===2?'II':'III')+' 级设备':'')+'">' +
          Object.entries(r.out).map(([k]) => tinyItemIcon(k as ItemId)).join('') + esc(r.name) + requirement + '</button>';
      }).join('');
      const paste = info.copied && RECIPES[info.copied].building === t.type && info.copied !== mt.recipe;
      const products=rec?Object.entries(rec.out):[];
      if('swapOutputs' in t&&t.swapOutputs)products.reverse();
      const outlets=products.length>1?'<div class="ins-row">'+products.map(([id,n],i)=>{
        const link=state.sorters?.find(f=>f.from===t.x+','+t.y&&f.outlet===i);
        return (i+1)+' · '+ITEMS[id as ItemId].name+' ×'+n+' → '+(link?.to??'未接');
      }).join('　')+
        ' <button class="btn" data-action="swap-outputs">交换出口</button></div>':'';
      const tools = (rec ? '<button class="btn" data-action="copy-recipe">复制配方</button>' : '') +
        (paste ? '<button class="btn good" data-action="paste-recipe">粘贴' + RECIPES[info.copied!].name + '</button>' : '')+tierTools(machineTier,'upgrade-industry');
      html = '<div class="ins-row">Lv.'+machineTier+' · 加工速度 '+Math.round(100*INDUSTRY_RATE[machineTier])+'% · '+(mt.recipe==='discharge'?'最大供电 ':'功耗 ')+Math.round(machinePower(t.type,machineTier))+' kW</div><div class="recipes">' + btns + '</div>' + outlets +
        (rec ? '<div class="bar"><i data-dyn="bar" style="width:0%"></i></div><div class="ins-row"><span data-dyn="state">等待原料</span><span data-dyn="out">产出 —</span></div><div class="ins-row sub"><span data-dyn="in">进料 —</span></div>' : '') +
        '<div class="ins-actions">' + tools + '<button class="btn" data-action="collect"> 收取</button></div>';
    }
    if(stackable(base)&&base.type==='lab') {
      const stack=stackControl(base,top);
      if(top||stack)html='<div class="ins-row">'+(top?selector:'')+stack+'</div>'+html;
    }
    if('inbuf' in t&&'recipe' in t) html+='<div class="buffers"></div>';
    const pos=t.x+','+t.y;
    const links=(state.sorters??[]).map((f,i)=>(f.from===pos || f.to===pos) &&
      (t.type!=='belt'&&!stackable(t)||((f.from===pos?f.fromStorey:f.toStorey)??0)===(t.type==='belt'?t.level??0:level)) ?
      tierTools(f.tier,'upgrade-sorter',i)+'<button class="btn" data-action="detach" data-id="'+i+'">拆 '+(f.from===pos?'出 → '+f.to:'入 ← '+f.from)+'</button>' : '').join('');
    const turn=t.type==='belt'?'':'<button class="btn" data-action="turn" title="旋转">↻</button>';
    html=html.replace('<div class="ins-actions">','<div class="ins-actions">'+turn+links);
    const power=b.category==='power';
    const head = '<div class="ins-card '+(t.type==='storage'?'stock-hud':'machine-hud')+'"><div class="ins-head">' + name + '<span class="ins-pos">' + (t.type==='belt'&&t.fine?finePosition(t):pos) + '</span><button class="btn ghost ins-close" data-action="close-inspector" aria-label="关闭">✕</button></div>';
    if (this.inspectorKey !== key || !this.inspectorWrap.querySelector('.ins-card')) {
      // Dock once on open. Don't move controls under a finger during camera movement.
      if(this.inspectorWrap.dataset.site!==pos || !this.inspectorWrap.querySelector('.machine-hud,.power-hud')){
        this.inspectorWrap.dataset.site=pos;
        this.inspectorWrap.classList.toggle('dock-left',!!info.inspectLeft);
      }
      this.inspectorKey = key;
      const content='<div class="ins-row sub" data-dyn="ports"></div><div class="diagnosis" data-dyn="hint"></div>'+html;
      this.inspectorWrap.innerHTML = power
        ? '<div class="ins-card power-hud">'+powerHeader(esc(b.name),t)+'<div class="power-scroll">'+circuitHud(t)+'<div class="power-detail">'+content+'</div></div></div>'
        : head + content + '</div>';
    }
    // update dynamic text
    const set = (dyn: string, text: string) => { const el = this.inspectorWrap.querySelector('[data-dyn="' + dyn + '"]') as HTMLElement | null; if (el && el.textContent !== text) el.textContent = text; };
    if(power)updateCircuit(this.inspectorWrap,ps,ps!==grid.offline);
    if(t.type==='thermal'||t.type==='nuclear'||t.type==='fusionPlant'){
      const network=connections(state),queued=Object.values(t.outbuf).reduce((n,v)=>n+(v??0),0);
      set('gen',Math.round(t.outputKW??0)+' kW');
      set('fuel',t.fire?ITEMS[t.fire.id].name+' 燃烧中 · 剩余 '+fmt(t.fire.mj)+' MJ':'待机 · '+(Object.keys(t.inbuf).filter(id=>(t.inbuf[id as ItemId]??0)>0).map(id=>ITEMS[id as ItemId].name+' ×'+t.inbuf[id as ItemId]).join(' · ')||'等待燃料'));
      set('buffer','入口 '+(network.incoming.get(t)?.length??0)+'/3 · 出口 '+(network.outgoing.get(t)?.length??0)+'/3 · 转运 '+queued+' 件');
    } else if ('inbuf' in t && 'recipe' in t) {
      const buffers=this.inspectorWrap.querySelector('.buffers')!;
      const content='进料'+slots(t.inbuf,1)+'产出'+slots(t.outbuf,1);
      if(buffers.innerHTML!==content) buffers.innerHTML=content;
      const network = connections(state);
      const limits = portBudget(base);
      const h=t.type==='miner'||t.type==='well'?harvest(getMap(state),t):null;
      const r = t.recipe && RECIPES[t.recipe];
      const perMin = r ? Object.entries(r.in).map(([id, n]) => ITEMS[id as ItemId].name + ' ' + fmt(60*n*INDUSTRY_RATE[t.tier??1]/r.time)).join(' · ') : '';
      set('ports', '入口 ' + (network.incoming.get(base)?.length || 0) + '/' + limits.inputs +
        '　出口 ' + (network.outgoing.get(base)?.length || 0) + '/' + limits.outputs + (perMin ? '　每分需 ' + perMin : '') +
        (t.type==='pump'?'　水 · 无限 · '+fmt(60*ps.eff*INDUSTRY_RATE[t.tier??1])+'/分':h?.ore?'　'+ITEMS[h.ore].name+' ×'+h.cells.length+' · 余 '+h.cells.reduce((n,p)=>n+getMap(state).amounts![p.y*getMap(state).W+p.x],0).toLocaleString()+' · '+fmt(60*h.rate*ps.eff*INDUSTRY_RATE[t.tier??1]/(t.type==='well'?1:MINER_TIME))+'/分':''));
      const status = diagnose(t, getMap(state), ps.eff,state);
      set('state', status.label + ' · ' + Math.floor(t.progress * 100) + '%');
      set('hint', status.code === 'noRecipe' ? status.label + ' · ' + status.hint : status.hint);
    } else if (t.type === 'belt') {
      if (t.bridge) set('upper', t.bridge.items.length + ' 件物品');
      const cell = adjacent(state,t,t.dir);
      const next = cell?.type === 'belt' ? downstream(t,cell) : cell;
      const id = t.items[0]?.id;
      const network=connections(state);
      const source=network.incoming.get(t)?.find(link=>!link.sorter&&link.source.type==='storage');
      if(source?.source.type==='storage'){
        const box=source.source,out=storageOutput(bins(box),network.outgoing.get(box)!,source);
        const level=box.stacked?' · '+((out?.floor??source.sourceStorey??0)+1)+' 层':'';
        set('ports','储存箱 '+portName(box,t)+level+' · '+(out?'待发 '+ITEMS[out.id].name:'无待发货物'));
      }else set('ports','');
      const links=network.outgoing.get(t);
      const direct=links?.find(link=>!link.sorter);
      if(direct) {
        const dest=direct.target;
        const label='直连'+BUILDINGS[dest.type].short+' · '+portName(dest,t)+'进料';
        set('hint',id&&!accepts(dest,id)?label+' · 下游无法接收'+ITEMS[id].name:label);
      } else if(links) set('hint','已接出料分拣器');
      else if(!next) set('hint',t.items.some(i=>i.p>=.999)?'末端积货 · 等待接通下游':'末端悬空 · 接入下一格或储存箱');
      else if(next.type==='belt') set('hint',next.dir===(t.dir+2)%4?'相向传送带 · 旋转其中一段':'');
      else set('hint','未连接 · 检查入口数量和配方');
    } else if(isTower(t))set('tower','储能 '+fmt(t.energy)+' / '+specs[t.type].mj+' MJ　货仓 '+t.bays.length+' / '+specs[t.type].slots);
    else if (t.type === 'storage') {
      const pane=this.inspectorWrap.querySelector<HTMLElement>('[data-dyn=bins]')!;
      this.storage.update(pane,state,t,level);
    } else if(t.type==='tank'){
      const id=Object.keys(t.stock).find(key=>(t.stock[key as ItemId]??0)>0) as ItemId|undefined;
      const network=connections(state);
      set('tank-stock',(id?ITEMS[id].name:'空')+' · '+Object.values(t.stock).reduce((n,v)=>n+(v??0),0)+' / 10000');
      set('tank-ports','入口 '+(network.incoming.get(t)?.length??0)+'/4 · 出口 '+(network.outgoing.get(t)?.length??0)+'/4');
    } else if(t.type==='wind'||t.type==='solar'){
      const output=renewableOutputKW(state,t);
      set('gen',Math.round(output)+' kW');
      set('env',t.type==='wind'?'星球风力 '+planetWindPercent(state)+'%':'局部受光 '+Math.round(output/-BUILDINGS.solar.power*100)+'%');

    }
    if (t.type === 'miner'||t.type==='pump'||t.type==='well') {
      const p = Math.round(t.progress * 100);
      const bar = this.inspectorWrap.querySelector('[data-dyn="bar"]') as HTMLElement | null; if (bar) bar.style.width = p + '%';
      set('out', '出货 ' + Object.entries(t.outbuf).map(([k, n]) => ITEMS[k as ItemId].name + ' ' + n).join(' '));
    } else if(t.type==='launchpad'){
      const bar=this.inspectorWrap.querySelector<HTMLElement>('[data-dyn=bar]')!;
      bar.style.width=t.progress*100+'%';
      set('in','火箭 '+(t.inbuf.rocket??0)+' / 4 · 集光板 '+(t.inbuf.panel??0)+' / 24');
      if(state.dyson.sails<SAIL_GOAL)set('state','等待首层完成');
      else if((state.project?.rockets??0)+(state.rocketsInFlight?.length??0)>=goal.rockets)set('state','发射完成');
    } else if (t.type === 'ejector') {
      const p = Math.round((t.progress || 0) * 100);
      const bar = this.inspectorWrap.querySelector('[data-dyn="bar"]') as HTMLElement | null; if (bar) bar.style.width = p + '%';
      set('in', '太阳帆 ' + (t.inbuf.solar_sail || 0) + ' / 40');
      set('bag', '背包 ' + (state.inv.solar_sail || 0) + ' 枚');
    } else if (t.type === 'belt') {
      const cargo=new Map<ItemId,number>();
      for(const {id} of t.items)cargo.set(id,(cargo.get(id)??0)+1);
      set('b0',Array.from(cargo,([id,n])=>ITEMS[id].name+' ×'+n).join(' · ')||'空载');
      const dirEl = this.inspectorWrap.querySelector('.ins-row b.amber'); if (dirEl) dirEl.textContent = DIR_NAMES[t.dir as number];
    } else if ('recipe' in t) {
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
    if(p==='atlas') {
      this.modal.innerHTML='<section class="atlas world-setup"><header><h1>星系勘探</h1><button data-action="map-reset">复位视角</button><button data-action="close-panel">返回地表</button></header><div class="seed-preview-stage"></div></section>';
      this.startScene=this.modal.querySelector('.seed-preview-stage')!;
      this.resetPreview();this.bindSeedPreview();
      this.previewGalaxy=state.galaxy!;
      this.mapLabels(this.previewGalaxy);
      this.showSurvey(0,0);
      return;
    }
    if(p==='station'){
      bindTower(this.modal,state,this.towerKey,msg=>this.toast(msg),()=>this.handler('tower-dirty'));
      return;
    }
    if(p==='industry') html=industryPanel(state);
    else if(p==='fuel') html=fuelPanel(state);
    else if (p === 'tech') {
      this.techSelected=state.active?.id??TECHS.find(t=>canResearch(state,t.id).ok)?.id??TECHS[0].id;
      this.modal.innerHTML=researchView();
      bindResearch(this.modal);
      patchResearch(this.modal,state,this.techSelected,true);
      return;
    }
    else if (p === 'stats') html = '<div class="sheet modal-sheet"><div class="sheet-head"><h2>生产统计</h2><button class="x" data-action="close-panel">✕</button></div><div class="sheet-body production"><div id="power-summary"></div><div id="rates"></div><div id="issues"></div></div></div>';
    else if (p === 'inv') html = this.invHtml(state, info);
    else if (p === 'bag') html = this.bagHtml(state, info);
    else if (p === 'menu') html = this.menuHtml(state, info);
    else if (p === 'save') html = this.saveHtml(state, info);
    else if (p === 'help') html = this.helpHtml();
    else if (p === 'victory') html = this.victoryHtml(state);
    this.modal.innerHTML = html;
    if(p==='fuel')patchCharacter(this.modal,state,powerReport(state).mechKW);
    if(p==='industry')bindIndustry(this.modal,state);
    if (p === 'stats') this.patchStats(state);
  }

  lastState: GameState | null = null;
  updateState(state: GameState, info: UIInfo) { this.lastState = state; this.info = info; this.update(state, info); }
  haptic() { try { if (navigator.vibrate) navigator.vibrate(8); } catch { /* */ } }

  private patchStats(state: GameState) {
    const power=this.modal.querySelector<HTMLElement>('#power-summary');
    const rates = this.modal.querySelector<HTMLElement>('#rates')!;
    const issues = this.modal.querySelector<HTMLElement>('#issues')!;
    const { seconds, rows } = production(state);
    const max = Math.max(1, ...rows.map(r => Math.max(r.made, r.used)));
    const row = (name: string, made: number, used: number, stored: number) =>
      '<div class="rate"><span>' + name + '</span><span style="--pct:' + made / max * 100 + '%">' + fmt(made) +
      '</span><span style="--pct:' + used / max * 100 + '%">' + fmt(used) + '</span><span>' + fmt(stored) + '</span></div>';
    const {moving,loose}=cargoCounts(state);
    const stock=[...new Set([...Object.keys(moving),...Object.keys(loose)])] as (ItemId|Kit)[];
    const ledger=stock.map(id=>'<div class="cargo-line"><span>'+(isKit(id)?equipment[id].name:ITEMS[id].name)+'</span><span>输送中 '+(moving[id]??0)+'</span><span>散落 / 在轨 '+(loose[id]??0)+'</span></div>').join('');
    const html = '<p>工厂 · 件 / 分　' + (seconds < 60 ? '采样 ' + Math.floor(seconds) + ' 秒，按分钟估算' : '最近 60 秒') + '</p>' +
      '<div class="rate heading"><span>物品</span><span>产出</span><span>消耗</span><span>入库</span></div>' +
      (rows.map(r => row(tinyItemIcon(r.id) + esc(ITEMS[r.id].name), r.made, r.used, r.stored)).join('') || '<p>暂无生产记录</p>')+ledger;
    if (rates.dataset.sig !== html) { rates.dataset.sig = html; rates.innerHTML = html; }
    const groups = new Map<string, { label: string; hint: string; t: Tile; count: number }>();
    const grid=powerReport(state),ps=grid.total;
    const scope=this.modal.querySelector<HTMLElement>('[data-power-scope]')?.dataset.powerScope??'planet';
    if(power){
      const planets=state.galaxy?.systems.reduce((sum,system)=>sum+system.planets.length,0)??1;
      const currentLabel=scope==='planet'?'当前星球':scope==='system'?'本星系':'全宇宙';
      const unavailable=scope!=='planet';
      const covered=scope==='planet'?'1 / 1':'1 / '+(scope==='system'?String(state.galaxy?.systems.find(system=>system.id===state.galaxy?.homeSystemId)?.planets.length??1):String(planets))+' 个星球已模拟';
      const html='<section class="power-summary" data-power-scope="'+scope+'"><div class="power-scope-head"><b>电力概览 · '+currentLabel+'</b><div class="power-scopes">'+
        [['planet','星球'],['system','星系'],['universe','宇宙']].map(([id,label])=>'<button data-action="power-scope" data-id="'+id+'" class="'+(scope===id?'selected':'')+'">'+label+'</button>').join('')+
        '</div></div>'+(unavailable?'<p class="power-scope-note">当前版本只模拟已进入星球的地表电网，其他星球和星系尚无独立地表发电数据，暂不把未知值计作零。</p>':
        '<div class="power-totals"><span>发电 <b>'+fmt(ps.supply)+' kW</b></span><span>需求 <b>'+fmt(ps.demand)+' kW</b></span><span>有效供电 <b>'+Math.round(ps.eff*100)+'%</b></span></div><div class="power-scope-note">'+covered+' · '+grid.regions.length+' 个独立电网 · 未接入负载 '+fmt(grid.offline.demand)+' kW</div>'+
        '<p class="power-scope-note">各独立电网不能共享余电。机器按所连接的本地电网计算供电，因此全局发电有盈余时，局部产线仍可能缺电。</p>')+'</section>';
      if(power.dataset.sig!==html){power.dataset.sig=html;power.innerHTML=html;}
    }
    const map = getMap(state);
    for (const t of Object.values(state.tiles)) {
      if (!('inbuf' in t)||!('recipe' in t)) continue;
      const d = diagnose(t, map, grid.byTile.get(t)?.eff??0,state);
      if (d.code === 'running'||d.code==='standby'||d.code==='complete') continue;
      const k = t.type + d.code + d.hint;
      const group = groups.get(k);
      if (group) group.count++;
      else groups.set(k, { label: d.label, hint: d.hint, t, count: 1 });
    }
    const list = Array.from(groups.values()).sort((a, b) => b.count - a.count);
    const problemHtml = '<p>当前瓶颈 · 电网 ' + fmt(ps.supply) + ' / ' + fmt(ps.demand) + ' kW</p>' +
      (list.map(({ label, hint, t, count }) => '<button data-action="inspect-issue" data-id="' + t.x + ',' + t.y +
        '"><b>' + BUILDINGS[t.type].short + ' ×' + count + ' · ' + label + '</b><span>' + esc(hint) +
        '</span><em>' + t.x + ',' + t.y + ' ›</em></button>').join('') || '暂无停机或降速');
    if (issues.dataset.sig !== problemHtml) { issues.dataset.sig = problemHtml; issues.innerHTML = problemHtml; }
  }

  /** Backpack: inventory + handcrafting. Mirrors DSP's inventory/crafting panel: item list on the left, recipes on the right. */
  focusKit(id:Kit) {
    const el=this.modal.querySelector<HTMLElement>('.recipe[data-id="'+id+'"]');
    el?.scrollIntoView({block:'center'}); el?.classList.add('focus-kit');
  }
  private bagHtml(state: GameState, info: UIInfo): string {
    const catalog=[...Object.entries(equipment).map(([id,d])=>({id,name:d.name,in:d.cost,time:kitSeconds(id as Kit)})),...HAND_RECIPES.filter(r=>!Object.hasOwn(INDUSTRY_RECIPE_TIER,r.id))];
    const known=unlocked(state).buildings;
    const recipes=catalog.map(r=>({
      r,ok:isKit(r.id)?r.id==='sorter'||known.has(r.id):!!handcraftInfo(state,r.id as ItemId)?.unlocked
    })).sort((a,b)=>Number(b.ok)-Number(a.ok)).map(({r,ok})=>{
      const id=r.id;
      return '<button class="recipe" data-action="handcraft" data-id="'+id+'" '+(ok?'':'disabled')+'><span class="rc-ic">'+glyph(id)+'</span><span class="rc-main"><b>'+r.name+'<em data-base="'+r.time+'s">'+r.time+'s</em></b><span class="rc-in">'+(ok?Object.entries(r.in).map(([k,n])=>ITEMS[k as ItemId].name+' '+n).join(' · '):'科技未解锁')+'</span></span><span class="rc-plus">＋</span></button>';
    }).join('');
    return `<div class="sheet bag-sheet">
      <section class="hud-pane">
        <div class="sheet-head"><h2>工程背包</h2><span class="remaining"></span></div>
        <div class="workline"><b>制造队列</b><div class="jobs"></div></div>
        <div class="bag-left"></div>
      </section>
      <section class="hud-pane">
        <div class="sheet-head"><h2>随身制造</h2><button class="x" data-action="close-panel" aria-label="关闭">✕</button></div>
        <div class="bag-recipes">${recipes}</div>
      </section>
    </div>`;
  }

  private patchBag(s: GameState) {
    const left=this.modal.querySelector<HTMLElement>('.bag-left');
    if(!left) return;
    const all=bag(s),jobs=s.jobs??[];
    const orbit=this.info?.flight?.orbit;
    const entries=orbit?(s.parcels??[]).map((p,i)=>{
      const d=Math.ceil(parcelDistance(s,orbit,p));
      return '<button class="slot" data-action="orbit-pick" data-id="'+i+'" '+(d>80?'disabled':'')+' title="'+(isKit(p.id)?equipment[p.id].name:ITEMS[p.id].name)+'">'+glyph(p.id)+'<b>'+(p.count??1)+' · '+d+'m</b></button>';
    }).join(''):'';
    const [key,offset]=this.dropKey.split(':'),id=key as ItemId|Kit;
    const n=Math.min(STACK,(all[id]??0)-Number(offset));
    if(!(n>0))this.dropKey='';
    const sig=JSON.stringify([all,!!orbit,entries,this.dropKey]);
    if(left.dataset.sig!==sig) {
      left.dataset.sig=sig;
      const drop=(amount:number)=>'<button data-action="discard" data-id="'+id+'" data-value="'+amount+'">'+(orbit?'投放':'丢出')+' ×'+amount+'</button>';
      const actions=n>0?'<span>'+(isKit(id)?equipment[id].name:ITEMS[id].name)+'</span>'+drop(1)+(n>1?drop(n):''):
        '<span>储存格　'+used(all)+' / '+BAG+'</span><small>点选物品 · '+(orbit?'轨道投放':'丢出')+'</small>';
      left.innerHTML='<div class="drop-actions">'+actions+'</div>'+slots(all,BAG,{kind:'discard',selected:this.dropKey});
      if(orbit)left.insertAdjacentHTML('afterbegin','<div class="bag-craft-head">同步轨道 · 回收范围 80 m</div><div class="slots">'+entries+'</div>');
    }
    patchQueue(this.modal,jobs,glyph);
    patchRecipeTimes(this.modal,s);
  }

  private invHtml(state: GameState, info: UIInfo): string {
    const groups: { title: string; kinds: string[] }[] = [
      { title: '原料与流体', kinds: ['ore','fluid'] }, { title: '锭与材料', kinds: ['ingot'] }, { title: '零件', kinds: ['part', 'sail'] }, { title: '科技矩阵', kinds: ['matrix'] },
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
    return '<div class="sheet modal-sheet"><div class="sheet-head"><h2> 库存</h2><button class="x" data-action="close-panel">✕</button></div><div class="sheet-body">' + rows + '</div></div>';
  }

  private musicControl(compact = false) {
    const {silent, volume, title} = this.music;
    return `<div class="music-control">
      <button data-action="music-toggle" aria-pressed="${!silent}" aria-label="音乐与音效">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 9h4l5-4v14l-5-4H3Z"/><path class="sound-on" d="M16 8q4 4 0 8m3-11q7 7 0 14"/><path class="sound-off" d="m16 10 5 5m0-5-5 5"/>
        </svg>${compact ? '' : '声音'}
      </button>
      ${compact ? '' : `<span>${title}</span>
        <input id="music-volume" aria-label="游戏音量" type="range" min="0" max="100" value="${volume}">
        <output for="music-volume">${silent ? '静音' : volume + '%'}</output>`}
    </div>`;
  }

  updateMusic() {
    const el = this.root.querySelector('.music-control');
    if (!el) return;
    const { silent, volume, title } = this.music;
    const button = el.querySelector('button')!;
    if (button.getAttribute('aria-pressed') !== String(!silent)) button.setAttribute('aria-pressed',String(!silent));
    const slider = el.querySelector('input');
    if (!slider) return;
    if (slider.valueAsNumber !== volume) slider.valueAsNumber = volume;
    const label = el.querySelector('span')!, output = el.querySelector('output')!;
    if (label.textContent !== title) label.textContent = title;
    const value = silent ? '静音' : volume + '%';
    if (output.value !== value) output.value = value;
  }

  private menuHtml(state: GameState, info: UIInfo): string {
    return '<div class="sheet modal-sheet"><div class="sheet-head"><h2>☰ 菜单</h2><button class="x" data-action="close-panel">✕</button></div><div class="sheet-body">' +
      this.musicControl() + '<div class="menu-grid">' +
      '<button class="menu-btn" data-action="panel" data-panel="save"><b>存档管理</b><span>导出 · 导入 · 重置</span></button>' +
      '<button class="menu-btn" data-action="panel" data-panel="help"><b>玩法帮助</b><span>操作与目标</span></button>' +
      '<button class="menu-btn" data-action="toggle-dyson"><b>' + (info.dysonMode ? '返回星球' : '星茧视图') + '</b><span>' + (state.dyson?.sails || 0) + ' / ' + SAIL_GOAL + ' 枚太阳帆</span></button>' +
      '<button class="menu-btn" data-action="save-now"><b>立即保存</b><span>' + (info.lastSavedISO ? '上次 ' + new Date(info.lastSavedISO).toLocaleTimeString() : '尚未保存') + '</span></button>' +
      '</div><button class="btn" style="width:100%;min-height:42px;margin-top:8px" data-action="check-update">'+(info.storageKind==='native'?'检查更新':'下载安卓版')+'</button><div class="hint">存储：' + (info.storageKind === 'native' ? '设备本地（App 持久存储）' : '浏览器本地存储') + ' · 每 3 秒自动保存</div></div></div>';
  }

  private saveHtml(state: GameState, info: UIInfo): string {
    const stats = state.stats;
    const slotOptions=(info.saveSlots??[]).map(s=>`<option value="${s.slot}" ${s.slot===(info.saveSlot??1)?'selected':''}>存档位 ${s.slot} · ${s.corrupt?'损坏':s.exists?`种子 ${s.seed} · ${s.minutes} 分钟${s.recovered?' · 备份':''}`:'空'}</option>`).join('');
    return '<div class="sheet modal-sheet"><div class="sheet-head"><h2> 存档管理</h2><button class="x" data-action="close-panel">✕</button></div><div class="sheet-body">' +
      '<div class="hint">自动保存 · 每 3 秒 / 切入后台　　读写范围 · 当前存档位</div>' +
      '<label class="save-slot-label">当前存档位<select id="save-slot-select">'+slotOptions+'</select></label>' +
      '<div class="save-actions">' +
      '<button class="btn primary" data-action="export-file"> 导出存档文件</button>' +
      '<button class="btn" data-action="export-copy"> 复制存档文本</button>' +
      '<button class="btn" data-action="save-now"> 立即保存</button>' +
      '</div>' +
      '<div class="save-sep">导入存档</div>' +
      '<label class="btn filebtn"> 选择存档文件…<input type="file" id="import-file" accept=".json,application/json,text/plain" /></label>' +
      '<textarea id="import-text" rows="4" placeholder="或把存档 JSON 粘贴到这里…"></textarea>' +
      '<button class="btn" data-action="import-text">导入粘贴的文本</button>' +
      '<div class="save-sep">危险区域</div>' +
      '<button class="btn danger" data-action="reset-game"> 重置进度（重新开始）</button>' +
      '<div class="hint">当前：种子 ' + state.seed + ' · 已放建筑 ' + stats.placed + ' · 已送达 ' + stats.delivered + ' 件 · 上次保存 ' + (info.lastSavedISO ? new Date(info.lastSavedISO).toLocaleString() : '尚未保存') + '</div>' +
      '</div></div>';
  }

  private helpHtml(): string {
    return '<div class="sheet modal-sheet"><div class="sheet-head"><h2> 玩法帮助</h2><button class="x" data-action="close-panel">✕</button></div><div class="sheet-body help">' +
      '<p><b>移动与视角</b><br>移动　左摇杆 / WASD / 方向键<br>旋转　拖动地表　　缩放　双指捏合 / 滚轮</p>' +
      '<p><b>飞行</b><br>起降　空格　　升降　R / C　　加速　Shift<br>到达同步轨道高度后自动环绕，可从背包投放与回收<br>重力范围内松开升降会下坠；持续加速至逃逸速度自动脱离<br>速率芯　V　　脱离引力区后可用，再按暂停</p>' +
      '<p><b>建造</b><br>拖动预览 → 旋转 → 确认<br>连续铺带　按住拖动　　坡道　升高 / 降低</p>' +
      '<p><b>野外采集</b><br>着陆后轻点附近的矿石或树冠，移动或再次点按停止。背包已满时，物资留在地面。<br>在背包点选一格，可丢出单件或整组。靠近至 16 米内自动拾取。</p>' +
      '<p><b>首条产线</b><br>轻点建筑查看详情，长按选中后可拖动或回收。<br>风机供电 · 采矿机扇区覆盖铁矿<br>矿机 → 传送带 → 分拣器 → 熔炉（铁锭）<br>铁锭 + 铜锭 → 装配机（电路板）</p>' +
      '<p><b>背包与仓储</b><br>背包 F · 40 格　　储存箱 24 格 / 层<br>整组转移　拖放　　拆分　长按物品 → 调整数目</p>' +
      '<p><b>运输</b><br>行星内　运输机　　行星间　货运火箭<br>跨星系　星际物流塔 + 曲率芯</p>' +
      '<p><b>星茧工程</b><br>首层　太阳帆 ×100<br>外层　火箭 ×40 · 集光板 ×240</p>' +
      '<p><b>音乐与音效</b><br>菜单音量统一控制配乐、机甲、工厂和研究音效。音乐随建造、航行和发射自动变化。<br>钢琴采样　Alexander Holm · Salamander Grand Piano V2（CC BY 3.0）<br>管弦乐采样　Versilian Studios · VSCO 2 CE（CC0）<br>采样均经过调音、剪辑和混音。<a href="./music-credits.txt" target="_blank" rel="noopener">采样来源与许可</a></p>' +
      '</div></div>';
  }

  private victoryHtml(state: GameState): string {
    const complete=state.project?.panels===goal.panels;
    return '<div class="victory"><div class="v-glow"></div><div class="v-ico"></div><h2>'+(complete?'双层星茧建成':'首层星茧合拢')+'</h2>' +
      '<p>'+(complete?'集光板 240 / 240 · 恒星采能壳运行中':'太阳帆 100 / 100 · 下一阶段　恒星工程')+'</p>' +
      '<div class="v-stats"><div><b>' + Math.floor(state.time / 60) + '</b><span>分钟</span></div><div><b>' + Object.keys(state.tiles).length + '</b><span>建筑</span></div><div><b>' + state.stats.delivered + '</b><span>入库物品</span></div></div>' +
      '<div class="v-actions"><button class="btn primary" data-action="view-dyson">星茧视图</button><button class="btn" data-action="dismiss-victory">继续经营</button></div></div>';
  }
}

function costLine(cost: Partial<Record<ItemId, number>>, inv: Partial<Record<ItemId, number>>): string {
  return Object.entries(cost).map(([id, n]) => {
    const ok = (inv[id as ItemId] || 0) >= (n as number);
    return '<span class="cost-chip ' + (ok ? '' : 'lack') + '">' + tinyItemIcon(id as ItemId) + ITEMS[id as ItemId].name.replace('电磁', '').replace('能量', '').replace('结构', '').replace('信息', '').replace('格硅', '硅') + ' ' + n + '</span>';
  }).join(' ');
}
