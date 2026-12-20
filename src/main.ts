import {shiftBelt,nudgeAxis} from './game/fineStroke';
import {BeltSteering,outletSwipe,sameDock} from './input/beltSteering';
import {finePosition,snapLane} from './game/beltGrid';
import {fieldAt,portless,setMechPosition} from './game/powerGrid';
import {dockRoute} from './game/beltRouting';
import {pitch,snapColumn} from './game/rings';
import {STEP} from './game/rates';
import {MineralHUD} from './mineralHUD';
import {DIRS,flightTier,walkSpeed} from './game/data';
import {scout,deploy} from './game/freight';
import { goal,burn,refuel,fuelMJ,deliver,loadFuelChamber,unloadFuelChamber,loadBoostChamber,unloadBoostChamber,solarRecharge } from './game/expedition';
import {solarEfficiency} from './game/astronomy';
// Starloom entry: wires Stage (three.js), UI, gestures, save service and the game loop.
import './styles.css';
import './music/music.css';
import { Music } from './music/player';
import './console.css';
import './engineer.css';
import './flight.css';
import { ATMOSPHERE_HEIGHT } from './game/flight';
import {collect,discard} from './game/drops';
import {HarvestControl} from './harvestControl';
import type {CargoId} from './game/inventory';
import { recoverParcel } from './game/orbit';
import { FlightControls } from './input/flight';
import type { SaveView } from './save/envelope';
import './mineralHUD.css';
import './powerHud.css';
import './holographic.css';
import {createUpdater,prepareResources} from './platform/updates';
import {removeSelection,removeStorageLayer,upgradeIndustry} from './game/sim';
import {beltSegment,paths} from './game/logistics';
import {floorAltitude} from './render3d/storey';
import {buildFloor,stackable,topFloor,floorAt,stackLimit,type Stack} from './game/labs';
import {removeLabFloor} from './game/sim';
import type {Dock,StorageTile,Sorter} from './game/types';
import { workshop,enqueue,cancelLatest,transfer } from './game/inventory';
import { relocate } from './game/relocate';
import { beltLanding, beltOrigin, beltOwner, snap, owner, offset, socket, socketAt, sorterPortForTarget, sorterSourceForPointer, portPad, STORAGE_SLOTS, storageBeltCell, wrap, span, radius, expandWorld, LAT_SHIFT, portName, storageLevel, STOREY_HEIGHT, BELT_HEIGHT, hasDockLevel, MAX_BELT_LEVEL } from './game/layout';
import { extendRow, extendStroke, retraceBelt, orient, type Draft } from './game/stroke';
import { Demolition } from './input/demolition';
import {onShore} from './game/coast';
import { harvest } from './game/mining';
import { beltStart, detachSorter, installSorter, sorterError, invalidateLinks } from './game/logistics';
import { factoryGuide } from './game/guide';
import { buildLine, preview, type BuildMode, type Plan } from './game/construction';
import { neighbor, changeBridge, type Direction } from './game/index';
import {
  newGame, getMap, tick, place, canPlace, remove, setRecipe, collectOutputs, setBeltDir, rotateBelt, loadEjector,
  unlocked, canResearch, startResearch, drainEvents, techById,
  RECIPES, RECIPE_BY_BUILDING, BUILDINGS, ITEMS, TECHS, DIR_NAMES, SAIL_GOAL, MAP_W, MAP_H, START_X, START_Y, generateGalaxy,
} from './game/index';
import type { GameState, BuildingId, RecipeId, ItemId, Tile } from './game/index';
import { Stage } from './render3d/stage';
import {BELT_SURFACE} from './render3d/beltKit';
import { StellarScene } from './render3d/launch';
import { handcraft, cancelHandcraft } from './game/index';
import { Gestures } from './input/gestures';
import { Joystick } from './input/joystick';
import { UI, type UIInfo } from './ui';
import { getAdapter, isNative } from './platform/native';
import { SaveService } from './save/service';
import { makeEnvelope, parseEnvelope, summarize } from './save/envelope';

async function boot() {
  const resourceCode=await prepareResources();
  const canvas = document.getElementById('gl') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  const stage = new Stage(canvas);
  const adapter = await getAdapter();
  const save = new SaveService(adapter);
  const music = new Music(adapter);
  const [outcome] = await Promise.all([save.load(), music.init()]);
  let saveSlots = await save.listSlots();
  if (outcome.suspended) save.suspended = true;
  let state: GameState = outcome.state ?? newGame();
  workshop(state);
  expandWorld(state,outcome.view,!outcome.state);
  stage.setBot(START_X+.5,START_Y+LAT_SHIFT+3);
  let victoryShown = state.flags.victory;
  let firstRun = state.flags.tutorial;

  // ---------- runtime state ----------
  let buildMode: BuildingId | null = null;
  let mode: BuildMode = 'precise';
  let anchor: { x: number; y: number } | null = null;
  let focus:number|null=null;
  let stopped='';
  let copied: RecipeId | null = null;
  let beltDir = 1;                       // 0=north(up) 1=east(right) 2=south 3=west, same order as DIRS
  let selected:UIInfo["selected"] = null;
  function inspected():Tile|undefined {
    if(!selected||selected.sorter) return;
    const tile=state.tiles[coord(selected)];
    return tile?.type==='belt'?paths(tile)[selected.layer??0]:tile;
  }
  let hoverTile: { x: number; y: number } | null = null;
  let ghostOk = true;
  let selectedInvalid = false;
  const lastRecipe: Partial<Record<BuildingId, RecipeId>> = {};
  let lastPowerToast = -99;
  let lastBotTile: { x: number; y: number } | null = null;

  const resize = () => {
    const w = uiRoot.clientWidth || window.innerWidth, h = uiRoot.clientHeight || window.innerHeight;
    stage.resize(w, h);
  };
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 150));
  resize();

  const getView = () => ({ yaw: stage.cam.yaw, pitch: stage.cam.pitch, dist: stage.cam.dist, bx: stage.botFx, by: stage.botFy, alt: stage.botAlt, flying: stage.botFlying, orbit: stage.orbit, drift:stage.drift });
  const applyView = (v: SaveView) => {
    stage.restoreFlight(v.alt, v.flying, v.orbit, v.drift);
    stage.cam.yaw = v.yaw; stage.cam.pitch = Math.min(stage.cam.maxPitch, Math.max(stage.cam.minPitch, v.pitch));
    stage.cam.dist = Math.min(stage.cam.maxDist, Math.max(stage.cam.minDist, v.dist));
  };
  const rebuildTerrain = () => {
    // Restoring an orbit needs the loaded planet's rotation before the first frame.
    stage.setGround(state);
    stage.buildTerrain(getMap(state), state.world?.ecology??'varied');
    stage.signature = '';
  };

  rebuildTerrain();
  syncFlightTier();
  if (outcome.view) { applyView(outcome.view); if (typeof (outcome.view as any).bx === 'number') { stage.setBot((outcome.view as any).bx, (outcome.view as any).by); } else { stage.cam.yaw = 0; } }

  // ---------- helpers ----------
  function tileAt(px: number, py: number): { x: number; y: number } | null {
    if (stage.mode !== 'planet') return null;
    return stage.pickTile(px, py);
  }
  function tileAtPoint(x: number, y: number): Tile | undefined { return owner(state,{x,y}); }

  function defaultRecipeFor(type: BuildingId): RecipeId | undefined {
    const list = RECIPE_BY_BUILDING[type] || [];
    const u = unlocked(state).recipes;
    const pref = lastRecipe[type];
    if (pref && u.has(pref)) return pref;
    return list.find(r => u.has(r));
  }

  function guideText(): string {
    const tiles = Object.values(state.tiles);
    if(state.scouting) return '星际勘探 · '+Math.ceil(state.scouting.left)+' 秒';
    if(state.deploying)return '物流塔部署中 · '+Math.ceil(state.deploying.left)+' 秒';
    if (state.flags.victory) return state.project?.panels===goal.panels?'双层星茧建成':'首层星茧完成 · 系外采运后建造发射台，装填火箭与集光板';
    const task = factoryGuide(state);
    if (task) return task;
    const u = unlocked(state);
    if (u.buildings.has('assembler') && !tiles.some(t => t.type === 'assembler')) return '⑥ 建装配机做齿轮和电路板，再用传送带送进储存箱';
    if (u.buildings.has('lab') && !tiles.some(t => t.type === 'lab')) return '⑦ 建「矩阵研究站」，造蓝色电磁矩阵来研究下一步';
    if (!state.done.includes('petroleum'))return '⑧ 用 8 蓝矩阵、4 钢材研究油气精炼';
    if (!tiles.some(t=>t.type==='well'))return '⑨ 原油点上放采油井，出口接地面传送带';
    if (!tiles.some(t=>t.type==='refinery'&&t.recipe==='naphtha'))return '⑩ 炼油厂选择油气联产，分别用分拣器送走轻质油和氢';
    if (!state.done.includes('chemistry'))return '轻质油可裂解 · 2 石墨和 2 氢气合成红矩阵';
    if (!u.buildings.has('ejector')) return '🌱 继续研究科技，最终解锁戴森球理论';
    const ejectors = tiles.filter(t => t.type === 'ejector');
    if (!ejectors.length) return '🚀 建一台电磁弹射器，再装配「太阳帆」送进去';
    return '☀ 已发射 ' + (state.dyson.sails || 0) + ' / ' + SAIL_GOAL + ' 枚太阳帆 —— 继续生产太阳帆！';
  }

  // ---------- UI ----------
  let changingSave = false;
  async function withSaveLock(operation: () => Promise<void>) {
    if (changingSave) return;
    changingSave = true;
    uiRoot.inert = true;
    try { await operation(); }
    catch (e) { ui.toast('存档操作失败：' + String(e), 'warn'); }
    finally { changingSave = false; uiRoot.inert = false; }
  }
  const ui = new UI(uiRoot, (action, id, value) => {
    const run = () => onAction(action, id, value);
    if (['start-new-confirm','start-load-slot','select-save-slot','save-now','import-text','reset-game','start-export'].includes(action)) void withSaveLock(run);
    else void run();
  }, file => { void withSaveLock(() => onFile(file)); }, music);
  const joystick = new Joystick(uiRoot.querySelector('#joy') as HTMLElement, uiRoot.querySelector('#joy-base') as HTMLElement, uiRoot.querySelector('#joy-knob') as HTMLElement);
  const controls = new FlightControls(uiRoot);
  type Cell = { x:number; y:number };
  let sorting=false, bridging=false;
  let end:Cell|null=null;
  const demolition=new Demolition(uiRoot);
  let path:Draft[]=[];
  let dragOrigin:Cell|null=null;
  let fromMachine:Tile|null=null, toMachine:Tile|null=null;
  let moving:Tile[]=[],delta={x:0,y:0},height=0;
  let stack:Stack|null=null;
  const coord=(t:Cell)=>t.x+','+t.y;
  let sorterFromStorey=0,sorterToStorey=0;
  let sourceDock:Dock|undefined,targetDock:Dock|undefined;
  function dock(t:Tile,storey:number,{side,slot}:Dock['port']):Dock {
    return {t,storey,port:{side,slot}};
  }
  function clearPlan() { sourceDock=targetDock=undefined;stack=null; fromMachine=toMachine=dragOrigin=null; beforeStroke=null; painting=false; anchor=null; path=[]; end=null; sorterFromStorey=sorterToStorey=0; focus=null; stopped=''; }
  function exitTool() { moving=[];height=0;clearPlan(); sorting=bridging=false; buildMode=null; }
  const sortReason=()=>anchor && end ? sorterError(state,coord(anchor),coord(end),sorterFromStorey,sorterToStorey,sourceDock?.port,targetDock?.port) : anchor ? '选择终点' : '选择起点';
  let botFx = START_X, botFy = START_Y;
  let cameraMode: 'third' | 'overview' = 'third';
  let botHeading = 0;

  function plan(): Plan | null {
    return anchor && buildMode && !bridging && !stack ? {
      reuse:buildMode==='belt' && !!path[0]?.reroute,
      type: buildMode, dir: beltDir as Direction, origin: anchor, count: path.length || 1, path:path.length?path:undefined,
      recipe: defaultRecipeFor(buildMode)
    } : null;
  }
  let planned: ReturnType<typeof preview> | null = null;
  function currentInfo(): UIInfo {
    const p = plan();
    planned = p && !moving.length ? preview(state,p) : null;
    return {
      mode, height, fineLanes:!!(path[0]?.fine||fineLanes), canNudge:!!state.kits&&buildMode==='belt'&&!!path.length&&!path[0].reroute&&!moving.length&&!bridging, moving:moving.length, anchor, focus, stacking:!!stack, copied, sorting, bridging, pathCount:path.length,
      reason: moving.length?relocate(state,moving,delta.x,delta.y):sorting ? sortReason() : bridging ? bridgeReason() : planned?.reason || (stopped==='无法接通目标口'?stopped:''),
      summary: stack?BUILDINGS[stack.type].short+' · 第 '+(topFloor(stack)+2)+' 层':moving.length&&anchor?'目标  '+(moving[0].type==='belt'&&moving[0].fine?finePosition(anchor):coord(anchor)):planSummary(),
      buildMode, beltDir, selected, hoverTile, ghostOk, guide: guideText(), dysonMode: stage.mode === 'dyson',
      inspectLeft:!!selected?.details && stage.projectDir(selected.x,selected.y).px > stage.width*.53,
      lastSavedISO: save.lastSavedISO, storageKind: adapter.kind, showVictory: state.flags.victory,
      saveSlots, saveSlot: save.activeSlot,
      flight: { escaped:stage.escaped, power: stage.flightPower, vertical: stage.verticalSpeed, orbit: stage.orbit, burst: stage.bursting, flying: stage.botFlying, airborne: stage.isAirborne(), alt:stage.botAlt,speed: stage.flightSpeed, cap: stage.flightCap(), boost: stage.boosting },
      hand: state.hand ? { id: state.hand.recipe, remaining: state.hand.remaining, total: state.hand.total, queue: state.hand.queue } : null,
    };
  }
  let strokeDirty=false;
  function refreshUI() {
    if(selected?.sorter&&!state.sorters?.includes(selected.sorter))selected=null;
    strokeDirty=false; ui.updateState(state, currentInfo());
    mineralHUD.update(state,stage,stage.botAlt>ATMOSPHERE_HEIGHT||ui.startVisible||!!ui.panel||!!selected?.details||stage.mode!=='planet'||!!buildMode||sorting||demolition.active);
  }
  function hasCell() { return (state.boostLeft??0)>0 || !!(state.burstCell && state.burstCount); }
  function flightTierNow() {return flightTier(state.done);}

  function syncFlightTier() { stage.setFlightTier(flightTierNow());stage.walkSpeed=walkSpeed(state.done); }

  function clampSelection() {
    if (selected && !state.tiles[coord(selected)]) selected = null;
  }

  // ---------- actions ----------
  function toggleBuild(id: BuildingId | undefined) {
    demolition.close(); moving=[];height=0;
    if (!id || !BUILDINGS[id]) return;
    if (stage.mode === 'dyson') setDyson(false);
    clearPlan(); sorting=bridging=false;
    const stock=state.kits?.[id];
    if (buildMode === id && stock) exitTool();
    else {
      if (!unlocked(state).buildings.has(id)) { ui.toast('尚未解锁：' + BUILDINGS[id].name, 'warn'); return; }
      // Saves created before the craftable building-kit system have no `kits`
      // field and intentionally keep unlimited placement. Only enforce stock
      // when the save has opted into kit inventory.
      if (state.kits && !stock) { buildMode=null; refreshUI(); ui.openPanel('bag'); ui.focusKit(id); return; }
      buildMode = id; selected = null;
      if (RECIPE_BY_BUILDING[id]) {
        const rec = defaultRecipeFor(id);
        if (rec) ui.toast('已选择 ' + BUILDINGS[id].short + '（' + RECIPES[rec].name + '），点地图放置');
      }
    }
    refreshUI();
  }

  function bridgeReason() {
    return state.kits?.belt?'':'传送带库存不足';
  }
  function dockLabel(d:Dock) {
    const {t,port:{side,slot},storey}=d;
    const floor=topFloor(t)?(storey+1)+'层 · ':'';
    const lane=t.type==='storage'?slot+1:t.wide?slot+2:'';
    return floor+['北','东','南','西'][side]+lane+'口';
  }
  function planSummary() {
    if(sorting) {
      const label=(d:Dock|undefined,h:number)=>d?dockLabel(d):h?'高架 '+h:'传送带';
      return anchor?label(sourceDock,sorterFromStorey)+' → '+(end?label(targetDock,sorterToStorey):'选择终点'):'分拣器';
    }
    if(path.length && buildMode==='belt') {
      if(path[0].fine) return [sourceDock?dockLabel(sourceDock)+(fromMachine?'出料':'需分拣器'):'精铺','传送带 ×'+(path.length-Number(!!path[0].reroute)),targetDock?dockLabel(targetDock)+(toMachine?'进料':''):'',stopped].filter(Boolean).join(' · ');
      const first=path[0],prev=neighbor(first.x,first.y,(first.dir+2)%4,state.geology?.rings);
      const supplier=prev && owner(state,prev,first);
      const a=fromMachine ? (sourceDock?dockLabel(sourceDock):portName(fromMachine,first))+'出料' :
        supplier && !first.level && !portless(supplier.type) && !['belt','storage','well','miner','pump','tank'].includes(supplier.type)
          ? BUILDINGS[supplier.type].short+'需分拣器' : '';
      const last=path[path.length-1];
      const b=toMachine && (socket(toMachine,last).side+2)%4===last.dir
        ? (targetDock?dockLabel(targetDock):portName(toMachine,last))+'进料' : '';
      if(a || b || path[0].reroute || stopped) return [a || (path[0].reroute?'改道':''),'带 ×'+(path.length-Number(!!path[0].reroute)),b,stopped].filter(Boolean).join(' · ');
    }
    if(!anchor) return buildMode==='belt'?'传送带蓝图':mode==='batch'?'批量蓝图':'选择位置';
    if(bridging) return '上层 '+DIR_NAMES[beltDir];
    if(buildMode==='miner' && mode!=='batch') {
      const h=harvest(getMap(state),{...anchor,facing:beltDir as Direction});
      return h.ore ? ITEMS[h.ore].name+' ×'+h.cells.length+' · '+Math.round(60*h.rate/0.9)+'/分 · 出口 '+DIR_NAMES[beltDir] : '';
    }
    if((path.length>1 || stopped) && buildMode) return BUILDINGS[buildMode].short+' ×'+path.length+
      (focus!==null?' · 第 '+(focus+1)+' 台':'')+(stopped?' · '+stopped:'');
    return coord(anchor);
  }

  function snapPump(p:{x:number;y:number}) {
    if(buildMode!=='pump') return;
    for(let i=0;i<4;i++) {
      const d=(beltDir+i)%4 as Direction;
      if(onShore(getMap(state),p.x,p.y,d)) {beltDir=d;break;}
    }
  }
  let painting=false;
  // A tap on a building centre has no normal. Resolve it on the first drag
  // sample, then keep the selected source even inside another port's range.
  let pendingFace:Tile|null=null;
  let pressedDock:Dock|undefined;
  let grabbedDeck=false;
  const steering=new BeltSteering();
  let fineLanes=false;
  let gridStart=false,explicitSource=false;
  function pickedStoragePort(machine:StorageTile,px:number,py:number,storey=0) {
    let best=Infinity,chosen=socketAt(machine,0,0);
    for(let side=0;side<4;side++) for(const slot of STORAGE_SLOTS) {
      const pad=portPad(machine,side,slot);
      const pos=stage.projectDir(pad.x,pad.y,2.6+STOREY_HEIGHT*storey);
      const distance=Math.hypot(pos.px-px,pos.py-py);
      if(distance<best) {best=distance;chosen=socketAt(machine,side,slot);}
    }
    return chosen;
  }
  function machineStart(machine:Tile,toward:Cell,selectedPort?:ReturnType<typeof socket>,storey=0,fine=false) {
    const fixed=machine.type==='miner'||machine.type==='well'||machine.type==='pump';
    const p=fixed?socketAt(machine,machine.facing??1):selectedPort??socket(machine,toward);
    fromMachine=fixed||machine.type==='storage'?machine:null;
    const cell=beltLanding(state,machine,p,fine);
    anchor=cell??{x:machine.x,y:machine.y};
    beltDir=p.side;
    sourceDock=dock(machine,storey,p);targetDock=undefined;toMachine=null;stopped='';
    height=machine.type==='storage'?storageLevel(storey):0;
    const first:Draft={...anchor,dir:p.side as Direction,level:height,...fine?{fine:true}:{}};
    if(fromMachine) {
      first.feed=first.dir;
      if(beltStart(state,first)?.source===fromMachine) first.reroute=true;
    }
    path=[first];
  }
  const snapshot=()=>({delta,anchor,end,fromMachine,toMachine,path:path.map(c=>({...c})),focus,beltDir,height,sorterFromStorey,sorterToStorey,sourceDock,targetDock,stopped});
  let nudge:ReturnType<typeof snapshot>|undefined;
  function adjustBelt(axis:'x'|'y',steps:number){
    if(!nudge||buildMode!=='belt'||!nudge.path.length)return;
    const base=nudge.path,mid=base[Math.floor(base.length/2)];
    const screen=(x:number,y:number)=>{
      const {px,py}=stage.projectDir(x,y,(mid.level??0)*BELT_HEIGHT);
      return {x:px,y:py};
    };
    const dir=nudgeAxis(screen(mid.x,mid.y),screen(mid.x+pitch(mid.y,state.geology?.rings),mid.y),
      screen(mid.x,mid.y+1),axis);
    const shifted=shiftBelt(base,dir,steps,state);
    if(!shifted){ui.toast('微调超出网格范围或 128 小格上限','warn');return;}
    path=shifted;anchor=path[0];stopped='';
    fromMachine=steps?null:nudge.fromMachine;toMachine=steps?null:nudge.toMachine;
    sourceDock=steps?undefined:nudge.sourceDock;targetDock=steps?undefined:nudge.targetDock;
    if(!steps)stopped=nudge.stopped;
    strokeDirty=true;
    if(steps)ui.haptic();
  }
  let beforeStroke:ReturnType<typeof snapshot>|null=null;
  function draw(px:number,py:number,start=false) {
    const belt=buildMode==='belt';
    if(start)grabbedDeck=false;
    const base=belt&&!moving.length?height*BELT_HEIGHT:0;
    let raw=stage.pickGrid(px,py,base+(grabbedDeck?BELT_SURFACE:0));
    if(!raw)return;
    const rings=state.geology?.rings;
    let t=snapLane(raw,rings);
    if(start){steering.begin(raw);pressedDock=undefined;}
    let pad=(belt||sorting)&&!moving.length?stage.pickPort(px,py):undefined;
    let fine=moving.length>0&&moving.every(b=>b.type==='belt'&&b.fine);
    let deliberate=false;
    if(fine||belt&&!moving.length&&state.kits) {
      const q=snapLane(raw,rings,true);
      const pt=pad&&stage.projectDir(pad.pad.x,pad.pad.y,2.6+floorAltitude(pad.t,pad.storey));
      deliberate=!!pt&&Math.hypot(px-pt.px,py-pt.py)<6;
      if(!moving.length) {
        fine=!!(path.length?path[0].fine:fineLanes);
        // Let a stroke on the casing's outer grid line pass a socket tangentially.
        // Only the bright centre of the pad wins over the first free lane.
        if(start&&!path.length&&!fine) {
          const box=owner(state,t);
          const edge=box?.type==='storage'&&box.wide?Math.max(Math.abs(offset(box.x,q.x))/(box.pitch??1),Math.abs(box.y-q.y)):0;
          const lane=state.tiles[coord(q)];
          const nearLane=state.tiles[coord(t)]?.type==='belt'&&coord(q)!==coord(t);
          fine=!deliberate&&!pad?.storey&&(edge>=1&&edge<=1.5||nearLane||lane?.type==='belt'&&!!lane.fine);
        }
      }
      if(fine){
        t=q;
        if(pad) {
          const box=pad.t;
          const inside=Math.max(Math.abs(offset(box.x,q.x))/(box.pitch??1),Math.abs(box.y-q.y))<(box.size??2)/2;
          if(!inside&&!deliberate)pad=undefined;
        }
      }
    }
    if(belt&&!moving.length&&path.length) {
      // A second drag may start at the raised target marker, away from its
      // ground cell. Resume the same preview instead of starting a new outlet.
      if(start){
        const tail=path.at(-1)!;
        if(sameDock(pad,targetDock)){
          dragOrigin=null;steering.begin(tail);return;
        }
        // The deck can project a full small cell behind its ground address.
        // Grab the free end at the same height as its mesh and keep that
        // plane for this gesture. Interior cells still move the whole plan.
        if(fine&&!deliberate&&path.length>1){
          const deck=stage.pickGrid(px,py,base+BELT_SURFACE);
          if(deck&&coord(snapLane(deck,rings,true))===coord(tail)){
            grabbedDeck=true;dragOrigin=null;steering.begin(deck);return;
          }
        }
      }
      if(!start&&!dragOrigin){
        const home=gridStart?undefined:sourceDock;
        const returning=home&&sameDock(pad,home)&&deliberate;
        if(returning){
          raw=t={x:path[0].x,y:path[0].y};
          pad=undefined;
        } else if(home && state.kits && !pendingFace){
          const raised=home.t.type==='storage'&&(fine||path.length===1)
            ?stage.pickGrid(px,py,2.6+STOREY_HEIGHT*home.storey):null;
          const swipe=outletSwipe(home,path[0],raw,path.length===1,pad,raised,pressedDock);
          if(swipe.turn) {
            const {t:box,port:{side,slot},storey}=swipe.turn;
            machineStart(box,t,socketAt(box,side,slot),storey,true);
            fine=true;
          }
          raw=swipe.point;
          t=snapLane(raw,rings,fine);
          if(swipe.skipPad||fine&&pad?.t===home.t)pad=undefined;
        }
        // A real destination wins over any path cell under its projected pad.
        if(!pad || !deliberate&&!fine){
          const goal=steering.retreat(state,path,raw,t);
          const tip=retraceBelt(path,goal);
          if(tip||returning){
            const last=path.at(-1)!;
            if(returning&&last.feed!==undefined)last.dir=last.feed;
            height=last.rise??last.level??0;beltDir=last.dir;
            targetDock=undefined;toMachine=null;stopped='';focus=null;
            steering.begin(raw);strokeDirty=true;return;
          }
          const guided=steering.guide(state,path,raw,t,height);
          if(guided!==t){t=guided;pad=undefined;}
        }
      }
    }
    const pickedObject=!fine&&(sorting||!pad&&belt)&&!moving.length?stage.pickObjectDetail(state,px,py):undefined;
    // A neighbouring pad may project over the machine we are dragging
    // from. Ignore it while the pointer is still over the source casing.
    if(sorting&&!start&&pad&&sourceDock&&pad.t!==sourceDock.t&&pickedObject?.tile===sourceDock.t){
      const center=stage.projectDir(pad.pad.x,pad.pad.y,2.6+floorAltitude(pad.t,pad.storey));
      if(Math.hypot(center.px-px,center.py-py)>5)pad=undefined;
    }
    // A belt is a real pickup surface, even where a projected pad overlaps it.
    if(sorting && pickedObject?.tile.type==='belt' && (start || coord(pickedObject.tile)!==coord(anchor??t))) pad=undefined;
    // The short sorter landing shares screen space with its own furnace port.
    if(sorting && anchor && pad?.t===sourceDock?.t && state.tiles[coord(t)]?.type==='belt') pad=undefined;
    const picked=pad?{tile:pad.t,storey:pad.storey}:
      pickedObject;
    if(start) {pendingFace=null;gridStart=false;explicitSource=false;}
    else if(pendingFace) {
      if(pad?.t===pendingFace) {
        machineStart(pendingFace,t,socketAt(pendingFace,pad.port.side,pad.port.slot),pad.storey);
        pendingFace=null;strokeDirty=true;return;
      }
      if(coord(t)===coord(pendingFace)) return;
      machineStart(pendingFace,t,undefined,sourceDock?.storey);
      pendingFace=null;
      strokeDirty=true;
    }
    if(!start && belt && pad && sourceDock?.t===pad.t && path.length===1 && !gridStart && !targetDock) {
      machineStart(pad.t,t,socketAt(pad.t,pad.port.side,pad.port.slot),pad.storey);
      strokeDirty=true;return;
    }
    const first=path[0];
    if(!start && !fine && !dragOrigin && buildMode==='belt' && first?.feed!==undefined && path.length===1) {
      const dx=offset(first.x,t.x),dy=t.y-first.y;
      const [fx,fy]=DIRS[first.feed];
      if(gridStart&&fromMachine?.type==='storage'&&!(dx*fx+dy*fy)&&(dx*fy||dy*fx)){
        delete first.feed;fromMachine=null;sourceDock=undefined;
      }
      if(dx*fx+dy*fy<0 && (dx*fy || dy*fx)) t=fx?{x:snapColumn(first.x,t.y,state.geology?.rings),y:t.y}:{x:snapColumn(t.x,first.y,state.geology?.rings),y:first.y};
    }
    const groundHit=fine?undefined:(belt?beltOwner:owner)(state,t,start?undefined:path.at(-1));
    const hit=pad?.t??(sorting&&groundHit?.type==='belt'&&!picked?groundHit:
      picked && (sorting||picked.tile.type==='storage')?picked.tile:groundHit);
    const hitStorey=stackable(hit)&&picked?.tile===hit?picked.storey:hit?.type==='belt'?hit.level??0:0;
    const r=buildMode?radius(buildMode):0;
    if(start) dragOrigin=null;
    if(moving.length) {
      if(start) {
        const grabbed={x:wrap(t.x-delta.x),y:t.y-delta.y};
        // Keep the grab offset for direct dragging, but let the Move action
        // target an empty cell with one tap.
        dragOrigin=!beforeStroke || moving.some(c=>Math.abs(offset(c.x,grabbed.x))<=radius(c.type)*(c.pitch??1)
          && Math.abs(c.y-grabbed.y)<=radius(c.type))?grabbed:moving[0];
      }
      if(dragOrigin) delta={x:offset(dragOrigin.x,t.x),y:t.y-dragOrigin.y};
      anchor={x:wrap(moving[0].x+delta.x),y:moving[0].y+delta.y};
    } else if(sorting) {
      const p=hit?{x:hit.x,y:hit.y}:t;
      const hadEnd=!!end;
      const anchorTile=anchor&&state.tiles[coord(anchor)];
      const sameAnchor=!!anchorTile&&hit===anchorTile;
      const inferred=hit && hit.type!=='belt' && !sameAnchor ? dock(hit,hitStorey,pad?.port??socket(hit,anchor??t)):undefined;
      if(start && (!anchor || end)) {
        anchor=p; end=null; sorterFromStorey=hitStorey;sorterToStorey=0;
        if(hit && !portless(hit.type)) music.sound('anchor');
        sourceDock=hit && hit.type!=='belt'?dock(hit,hitStorey,pad?.port??socket(hit,t)):undefined;
        targetDock=undefined;
      } else if(anchor && sameAnchor && !end) {
        // Crossing the building body has no direction. Keep the held channel
        // until another highlighted pad on this same machine is deliberately reached.
        if(pad?.t===anchorTile) {
          const port=sorterSourceForPointer(anchorTile,sourceDock?.port,pad.port);
          if(port)sourceDock=dock(anchorTile,hitStorey,port);
        }
      } else if(anchor && (coord(p)!==coord(anchor) || hit?.type==='belt')) {
        // A machine body is not an endpoint. Require its highlighted mouth so
        // a pass over a neighboring casing cannot select a diagonal channel.
        if(hit?.type!=='belt' && hit && hit!==anchorTile && !pad) return;
        end=p;sorterToStorey=hitStorey;targetDock=inferred;
        if(sourceDock && !beforeStroke?.anchor && !explicitSource) {
          sourceDock=dock(sourceDock.t,sourceDock.storey,sorterPortForTarget(sourceDock.t,p,sourceDock.port,hadEnd));
        }
      }
      if(!end && pad) explicitSource=true;
    } else if(dragOrigin && beforeStroke) {
      const dx=offset(dragOrigin.x,t.x),dy=t.y-dragOrigin.y;
      const source=beforeStroke.path;
      if(source.some(c=>c.y+dy<0||c.y+dy>=MAP_H)) return;
      path=source.map(c=>({...c,x:wrap(c.x+dx),y:c.y+dy}));
      anchor=path[0];
      if(dx||dy) {
        focus=null; stopped='';
        const machineAt=(p:Draft,d:number)=>{
          if(p.fine)return null;
          const n=neighbor(p.x,p.y,d,state.geology?.rings);
          const target=n && owner(state,n,p);
          if(!target || ((p.level||p.rise) && (target.type!=='storage'||!hasDockLevel(target,p.level??0)))) return null;
          if((target.type==='well'||target.type==='miner'||target.type==='pump')) return (target.facing??1)===(d+2)%4 && d!==p.dir?target:null;
          if(target.type!=='storage') return null;
          const port=socket(target,p);
          const mouth=storageBeltCell(target,port.side,port.slot,state);
          return mouth && coord(mouth)===coord(p) && port.side===(d+2)%4?target:null;
        };
        const first=path[0],last=path[path.length-1];
        delete first.reroute;
        fromMachine=belt?machineAt(first,((first.feed??first.dir)+2)%4):null;
        toMachine=belt?machineAt(last,last.dir):null;
        sourceDock=fromMachine?dock(fromMachine,Math.round((first.level??0)*BELT_HEIGHT/STOREY_HEIGHT),socket(fromMachine,first)):undefined;
        targetDock=toMachine?dock(toMachine,Math.round((last.rise??last.level??0)*BELT_HEIGHT/STOREY_HEIGHT),socket(toMachine,last)):undefined;
        if(!fromMachine) delete first.feed;
      } else {
        sourceDock=beforeStroke.sourceDock;targetDock=beforeStroke.targetDock;
        fromMachine=beforeStroke.fromMachine;
        toMachine=beforeStroke.toMachine;
      }
    } else if(start || !path.length) {
      const i=path.findIndex(c=>Math.abs(offset(c.x,t.x))<=r*pitch(c.y,state.geology?.rings) && Math.abs(c.y-t.y)<=r);
      if(i>=0) {
        if(!belt || i!==path.length-1) dragOrigin=t;
        if(!belt) { focus=i; beltDir=path[i].dir; }
        stopped='';
      } else {
        focus=null; stopped=''; fromMachine=toMachine=null;sourceDock=targetDock=undefined;
        anchor=buildMode?snap(state,t,buildMode):t; snapPump(anchor);
        const candidate=belt && !pad && !hitStorey && beltStart(state,{...t,level:height});
        const head=candidate&&!!candidate.b.fine===fine?candidate:undefined;
        if(head) {
          fromMachine=head.source;
          beltDir=head.dir;
        } else if(belt && (!height||hit?.type==='storage') && hit && hit.type!=='belt' && !portless(hit.type)) {
          if(!pad && coord(hit)===coord(t) && !['miner','well','pump'].includes(hit.type)) pendingFace=hit;
          machineStart(hit,t,pad?socketAt(hit,pad.port.side,pad.port.slot):hit.type==='storage'?pickedStoragePort(hit,px,py,hitStorey):undefined,hitStorey,fine);
          if(pad)pressedDock=sourceDock;
          strokeDirty=true;
          return;
        } else if(belt && !height && !hit && !fine) {
          gridStart=true;
          const origin=beltOrigin(state,t);
          if(origin) {
            beltDir=origin.dir;
            sourceDock=dock(origin.machine,0,socket(origin.machine,t));
            if(!origin.sorter) fromMachine=origin.machine;
          }
        }
        const first:Draft={...anchor,dir:beltDir as Direction,level:height,...fine?{fine:true}:{}};
        if(fromMachine) first.feed=first.dir;
        if(head) first.reroute=true;
        path=[first];
      }
    } else {
      const tail=path[path.length-1];
      if(belt && hit && hit.type!=='belt') {
        if(hit===sourceDock?.t && !gridStart && !fromMachine) return;
        if(hit===fromMachine) {
          // A landing cell can suggest an outlet for a tap. Dragging from the
          // grid back into that box explicitly asks for the opposite flow.
          if(hit.type!=='storage'||first.reroute||path.length!==1||!gridStart) return;
          fromMachine=null;sourceDock=undefined;
          delete first.feed;
        }
        if((hit.type==='well'||hit.type==='miner'||hit.type==='pump')) {stopped='采集设备仅出料';strokeDirty=true;return;}
        if(portless(hit.type)||height&&(hit.type!=='storage'||storageLevel(hitStorey)!==height)) {stopped=portless(hit.type)?'无物流口':'高度不匹配 · 调整传送带高度';strokeDirty=true;return;}
        const dockLevel=hit.type==='storage'?storageLevel(hitStorey):0;
        if((tail.rise??tail.level??0)!==dockLevel) {stopped='高度不匹配 · 调整传送带高度';strokeDirty=true;return;}
        // Keep the approach face when a finger overshoots the row and
        // reaches a perpendicular pad on the roof. Slide along that face.
        const approach=socket(hit,path.length<=6?first:tail);
        const side=fine&&pad?pad.port.side:targetDock?.t===hit?targetDock.port.side:approach.side;
        const p=pad?.port.side===side?socketAt(hit,side,pad.port.slot):
          targetDock?.t===hit?socketAt(hit,side,targetDock.port.slot):approach;
        const outer=beltLanding(state,hit,p,fine);
        const exit=(p.side+2)%4 as Direction;
        if(outer && dockRoute(state,path,outer,exit,height)) {
          targetDock=dock(hit,hitStorey,p);
          toMachine=hit.type==='storage'?hit:null;
          stopped=toMachine?'':'需分拣器';
          beltDir=exit;
          steering.begin(path.at(-1)!);
        } else stopped='无法接通目标口';
        strokeDirty=true; return;
      }
      if(stopped==='已接入'&&path.length>1) {
        const previous=path[path.length-2].dir;
        if(tail.dir%2!==previous%2)tail.dir=beltDir=previous;
      }
      if(coord(t)===coord(tail)) {
        if(belt&&fine&&targetDock&&!pad){
          targetDock=undefined;toMachine=null;strokeDirty=true;
          beltDir=tail.dir=path.at(-2)?.dir??tail.feed??tail.dir;
        }
        if(stopped) { stopped=''; strokeDirty=true; }
        return;
      }
      focus=null; toMachine=null;targetDock=undefined;
      const previousLength=path.length;
      stopped=r?extendRow(path,t,beltDir as Direction,state,span(buildMode!)):extendStroke(path,t,belt,beltDir as Direction,state,height);
      if(belt && path.length>previousLength) music.sound('rail');
      if(belt) {const tip=path[path.length-1];beltDir=tip.dir;height=tip.rise??tip.level??0;}
      // Keep tracking a side merge until release. A retreat restores the straight run.
    }
    // Preserve each sample, but perform validation and layout only once per frame.
    strokeDirty=true;
  }

  function selectArm(sorter:Sorter,details:boolean) {
    const source=state.tiles[sorter.from];
    if(!source||!state.sorters?.includes(sorter))return;
    exitTool();gather.stop();
    selected={x:source.x,y:source.y,sorter,details};
    refreshUI();
  }

  function onTap(px: number, py: number,details=true,detail=stage.pickSelection(state,px,py)) {
    if (stage.mode === 'dyson') return;
    if(demolition.active) { demolition.toggle(detail&&('sorter' in detail?detail.sorter:detail.tile)); return; }
    if (bridging || stack) return;
    if(detail&&'sorter' in detail){selectArm(detail.sorter,details);return;}
    const t = tileAt(px, py);
    if((buildMode||sorting) && detail) exitTool();
    if (buildMode || sorting) {
      if(t) { anchor=buildMode?snap(state,t,buildMode):t; snapPump(anchor); path=[{...anchor,dir:beltDir as Direction}]; focus=null; stopped=''; refreshUI(); }
      return;
    }
    const hit=detail?.tile;
    if(hit||!t)gather.stop();
    if (hit && detail) {
      const cell=state.tiles[coord(hit)];
      selected={x:hit.x,y:hit.y,details,...(stackable(hit)?{storey:detail.storey}:{})};
      if(cell.type==='belt' && hit.type==='belt') selected.layer=paths(cell).indexOf(hit);
      refreshUI();
    }
    else {
      if(t) {
        if(gather.tap(state,t,px,py)){selected=null;refreshUI();return;}
        const node=fieldAt(state,t,stage.visibleFields);
        if(node){selected={x:node.x,y:node.y,details:true};refreshUI();return;}
        const map=getMap(state),index=t.y*MAP_W+t.x,id=map.res[index];
        if(id) ui.toast(ITEMS[id].name+' · '+coord(t)+' · 剩余 '+map.amounts![index].toLocaleString()+' 份');
      }
      selected = null; refreshUI();
    }
  }

  function beginMove(target=inspected(),group?:Tile[]) {
    if(!target) return false;
    moving=group??[target];demolition.close();clearPlan();selected=null;
    delta={x:0,y:0};mode='precise';buildMode=target.type;anchor={x:target.x,y:target.y};
    refreshUI();return true;
  }

  // ---------- gestures ----------
  let moveSelection:UIInfo["selected"]|undefined;
  const gestures = new Gestures(canvas, {
    onTap,
    onLongPress:(x,y)=>{
      if(stage.mode!=='planet'||ui.panel||demolition.active||anchor||sorting||stack||bridging)return false;
      const hit=stage.pickSelection(state,x,y);
      if(!hit)return false;
      onTap(x,y,false,hit);
      ui.haptic();
      return true;
    },
    startBox:(x,y)=>{
      if(!demolition.active||stage.mode!=='planet'||ui.panel||buildMode||sorting) return false;
      selected=null; refreshUI(); ui.haptic();
      demolition.start(state,stage,x,y);
      return true;
    },
    moveBox:(x,y)=>demolition.move(x,y),
    endBox:cancel=>demolition.finish(cancel),
    onOrbit: (dx, dy) => {
      if (stage.mode === 'dyson' && stellar) {
        stellar.yaw += dx*.008;
        stellar.pitch = Math.max(-1.55, Math.min(1.55,stellar.pitch+dy*.008));
      } else if (!demolition.active) stage.cam.rotate(dx, dy);
    },
    onPinch: (factor) => zoom(factor),
    onWheel: (deltaY) => zoom(1 / Math.max(.1,1 + deltaY * .0012)),
    onPaintStart: (x,y)=>{ beforeStroke=snapshot(); painting=true; draw(x,y,true); },
    onPaintHold:(x,y)=>{
      if(beforeStroke?.anchor||moving.length||ui.panel)return false;
      const hit=stage.pickSelection(state,x,y);
      if(!hit||!('sorter' in hit))return false;
      beforeStroke=null;
      selectArm(hit.sorter,false);
      ui.haptic();
      return true;
    },
    onPaintMove: (x,y)=>{ if(painting) draw(x,y); },
    onPaintEnd: (cancelled,tap)=>{
      if(tap&&!moving.length&&!beforeStroke?.anchor&&(!path[0]?.fine||!!state.tiles[coord(path[0])])) {
        const hit=stage.pickSelection(state,tap.x,tap.y);
        if(hit&&(!sorting||'sorter' in hit)){
          pendingFace=null;beforeStroke=null;painting=false;onTap(tap.x,tap.y,true,hit);return;
        }
      }
      if(cancelled && beforeStroke) ({delta,anchor,end,fromMachine,toMachine,path,focus,beltDir,height,sorterFromStorey,sorterToStorey,sourceDock,targetDock,stopped}=beforeStroke);
      pendingFace=null; beforeStroke=null;
      painting=false;
      refreshUI();
    },
    isMoveTarget:(x,y)=>{
      if(!selected||selected.details||stage.mode!=='planet'||ui.panel||demolition.active||buildMode||sorting)return false;
      const hit=stage.pickSelection(state,x,y);
      return !!hit&&'tile' in hit&&hit.tile===inspected()&&hit.storey===(selected.storey??0);
    },
    onMoveStart:(x,y)=>{
      const target=inspected();
      if(!target) return false;
      moveSelection=selected;
      if(!beginMove(target)) return false;
      draw(x,y,true);return true;
    },
    onMove:(x,y)=>draw(x,y),
    onMoveEnd:cancelled=>{if(cancelled){exitTool();selected=moveSelection??null;}moveSelection=undefined;refreshUI();},
    onHover: (px, py) => { if (window.matchMedia('(pointer: fine)').matches) { hoverTile = tileAt(px, py); } },
    onHoverEnd: () => { hoverTile = null; },
    isPaintMode: () => (sorting || (!!buildMode && !bridging && !stack && (buildMode==='belt'||mode==='batch'||!!anchor))) && stage.mode==='planet',
  });
  // UI builds its root markup in the constructor, so mount the HUD afterwards.
  const gather=new HarvestControl(uiRoot,stage,music,message=>ui.toast(message));
  let pickupAt=0;
  const mineralHUD=new MineralHUD(uiRoot);

  window.addEventListener('keydown', (e) => {
    if (ui.startVisible || e.repeat) return;
    if(ui.panel){if(e.code==='Escape') ui.closePanel();return;}
    const tg = (e.target as HTMLElement | null)?.tagName; if (tg === 'INPUT' || tg === 'TEXTAREA') return;
    if(demolition.active) {
      if(e.code==='Escape') demolition.close();
      return;
    }
    if(e.code==='KeyR' && buildMode && !bridging && !stack) void onAction('dir-button',String((beltDir+1)%4));
    if(stage.botFlying && !buildMode && !sorting && stage.mode==='planet' && !e.ctrlKey && !e.metaKey) {
      if(e.code==='KeyV') void onAction('burst');
    }
    if (e.code === 'Space' && stage.mode==='planet' && !buildMode && !sorting) { e.preventDefault(); void onAction('fly'); }
  });
  function zoom(factor:number) {
    if (stage.mode === 'dyson' && stellar) stellar.zoom = Math.max(.6, Math.min(3.5, stellar.zoom*factor));
    else if (!demolition.active) stage.cam.zoomBy(1/factor);
  }
  function setDyson(on: boolean) {
    demolition.close();
    stage.mode = on ? 'dyson' : 'planet';
    if (on) { exitTool(); selected = null; ui.closePanel(); }
    refreshUI();
  }

  function applyLoaded(newState: GameState, view?: SaveView) {
    gather.stop();pickupAt=0;
    music.reset();
    const fresh=!view && !newState.gridWidth && !newState.stats?.placed;
    workshop(newState);
    expandWorld(newState,view,fresh);
    if(fresh) stage.setBot(START_X+.5,START_Y+LAT_SHIFT+3);
    controls.reset();
    stage.restoreFlight();
    state = newState;
    demolition.close();
    exitTool(); copied=null; mode='precise';
    for (const k of Object.keys(lastRecipe)) delete lastRecipe[k as BuildingId];
    state.events = [];
    if (state.hand === undefined) state.hand = null;
    syncFlightTier();
    if (!state.dyson) state.dyson = { sails: 0 };
    if (!state.stats) state.stats = { placed: 0, removed: 0, delivered: 0, launched: 0 };
    if (!state.active) state.active = null;
    if (!state.flags) state.flags = { victory: false, victoryAt: null, tutorial: false };
    firstRun = state.flags.tutorial;
    if (!state.world) state.world = { galaxySize: 'standard', resourceMultiplier: 1, ecology: 'varied' };
    if (!state.galaxy) state.galaxy = generateGalaxy(state.seed, state.world);
    victoryShown = !!state.flags.victory;
    buildMode = null; selected = null; hoverTile = null; painting = false;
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

  async function importText(text: string, slot = save.activeSlot): Promise<boolean> {
    const r = parseEnvelope(text);
    if (!r.ok || !r.env) { ui.toast('导入失败：' + (r.reason || '存档无效'), 'warn'); return false; }
    const env = r.env;
    const s = summarize(env);
    const target = saveSlots.find(item => item.slot === slot);
    if (!target) return false;
    const warning = target.corrupt ? '将覆盖损坏的数据。' : target.exists || !ui.startVisible ? '将覆盖此存档位，原进度会先备份。' : '将写入空存档位。';
    const msg = `导入到存档位 ${slot} 并载入游戏？\n\n种子 ${s.seed} · ${s.minutes} 分钟 · ${s.buildings} 座建筑\n${new Date(s.savedAt).toLocaleString()}\n\n${warning}`;
    if (!window.confirm(msg)) return false;
    const ok = await save.installEnvelope(env, ui.startVisible ? undefined : state, getView(), slot);
    if (!ok) { ui.toast('写入存档失败：' + (save.lastError || ''), 'warn'); return false; }
    applyLoaded(JSON.parse(JSON.stringify(env.game)), env.view);
    saveSlots=await save.listSlots();
    ui.closePanel();
    refreshUI();
    ui.toast('已导入存档（种子 ' + env.game.seed + '）', 'good');
    return true;
  }
  async function onFile(file: File) {
    const slot = ui.startVisible ? ui.pickedSlot : save.activeSlot;
    try { const text = await file.text(); if (await importText(text, slot)) ui.hideStartMenu(); }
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
      case 'fuel': {
        if(refuel(state,id as keyof typeof fuelMJ)) {save.markDirty(); ui.openPanel('fuel');refreshUI();}
        break;
      }
      case 'fuel-load': {
        const result=loadFuelChamber(state,id as ItemId,Number(_value)||1);
        if(result.ok){save.markDirty();ui.openPanel('fuel');refreshUI();}
        else ui.toast(result.reason??'无法装填燃料','warn');
        break;
      }
      case 'fuel-load-to': {
        const result=loadFuelChamber(state,id as ItemId,99,Number(_value));
        if(result.ok){save.markDirty();ui.openPanel('fuel');refreshUI();}
        else ui.toast(result.reason??'无法装填燃料','warn');
        break;
      }
      case 'fuel-unload': {
        const result=unloadFuelChamber(state,Number(id));
        if(result.ok){save.markDirty();ui.openPanel('fuel');refreshUI();}
        else ui.toast('背包空间不足','warn');
        break;
      }
      case 'fuel-boost-load': {
        const result=loadBoostChamber(state,id as ItemId,50);
        if(result.ok){save.markDirty();ui.openPanel('fuel');refreshUI();}
        else ui.toast(result.reason??'无法装载速率燃料','warn');
        break;
      }
      case 'fuel-boost-unload': {
        const result=unloadBoostChamber(state,50);
        if(result.ok){save.markDirty();ui.openPanel('fuel');refreshUI();}
        else ui.toast('背包空间不足','warn');
        break;
      }
      case 'deliver': {
        if(deliver(state,ui.panel==='industry'||!selected?undefined:coord(selected))) {
          save.markDirty();
          ui.toast('发射台已装填');
          refreshUI();
        }
        else ui.toast('装填失败 · 需空闲发射台、火箭 ×1、集光板 ×6','warn');
        break;
      }
      case 'scout': {
        if(scout(state,Number(id))) {
          save.markDirty();ui.closePanel();ui.toast('勘探已出发','good');refreshUI();
        }
        break;
      }
      case 'deploy': {
        const [i,j,kind]=(id??'').split(',');
        const reason=deploy(state,+i,+j,kind as 'tower'|'relay');
        if(reason)ui.toast(reason,'warn');
        else {save.markDirty();ui.closePanel();ui.toast('物流塔升空 · 抵达后在星图配置货仓','good');refreshUI();}
        break;
      }
      case 'tower-dirty': save.markDirty();refreshUI();break;
      case 'build-button': toggleBuild(id as BuildingId); break;
      case 'upgrade-industry':
      case 'upgrade-sorter': {
        const arm=selected?.sorter;
        const target=arm?state.tiles[arm.from]:inspected();
        if(!target||arm&&state.sorters?.[Number(id)]!==arm) break;
        const unit=floorAt(target,selected?.storey);
        if(!unit)break;
        const result=upgradeIndustry(state,unit,action==='upgrade-sorter'?Number(id):undefined,_value?Number(_value):undefined);
        if(result.ok) {invalidateLinks(state);stage.signature='';save.markDirty();ui.haptic();ui.toast('设备已升级 · 生产与物流速度提升','good');}
        else ui.toast(result.reason||'升级失败','warn');
        refreshUI();break;
      }
      case 'inspect-issue': {
        const t = id && state.tiles[id];
        if (!t) break;
        ui.closePanel(); exitTool();
        selected = { x: t.x, y: t.y, details:true };
        refreshUI(); break;
      }
      case 'nudge-start': if(!painting&&path.length)nudge=snapshot();break;
      case 'nudge-step': adjustBelt(id==='x'?'x':'y',Number(_value));break;
      case 'nudge-end': if(id==='cancel')adjustBelt('x',0);nudge=undefined;break;
      case 'fine-lanes': {
        if(path.length){ui.toast('先确认或取消当前蓝图');break;}
        fineLanes=!fineLanes;
        ui.toast(fineLanes?'精铺 · 一小格一件 · 从白口拖出':'常规铺设 · 自动吸附接口');
        refreshUI();break;
      }
      case 'height': {
        height=Math.max(0,Math.min(MAX_BELT_LEVEL,height+Number(id)));
        const last=path.at(-1);
        if(last) {
          const base=last.level??0;
          height=Math.max(base-1,Math.min(base+1,height));
          last.rise=height;
        }
        refreshUI();break;
      }
      case 'reverse-sorter':
        if(anchor && end) { [anchor,end]=[end,anchor]; [sourceDock,targetDock]=[targetDock,sourceDock]; [sorterFromStorey,sorterToStorey]=[sorterToStorey,sorterFromStorey]; refreshUI(); }
        break;
      case 'box-select':
        exitTool(); selected=null; demolition.select([]); refreshUI(); break;
      case 'cancel-remove': demolition.close(); break;
      case 'belt-layer': {
        const t=selected && state.tiles[coord(selected)];
        if(selected && t?.type==='belt' && paths(t)[Number(id)]) {
          selected={...selected,layer:Number(id)};
          refreshUI();
        }
        break;
      }
      case 'select-segment': {
        const seed=demolition.active?demolition.tiles[0]:inspected();
        if(seed?.type!=='belt') break;
        selected=null;
        demolition.select(beltSegment(state,seed));
        ui.haptic();refreshUI();break;
      }
      case 'confirm-remove': {
        const list=demolition.tiles;
        const count=list.length+demolition.sorters.length;
        const r=removeSelection(state,list,demolition.sorters);
        if(!r.ok) {ui.toast(r.reason!,'warn');break;}
        music.sound('recycle');
        demolition.close();
        save.markDirty(); ui.haptic(); refreshUI();
        stage.signature='';
        ui.toast('已拆除 '+count+' 项');
        break;
      }
      case 'sorter':
        demolition.close();
        if(stage.mode==='dyson') setDyson(false);
        if(!state.kits?.sorter){ui.openPanel('bag');ui.focusKit('sorter');break;}
        moving=[];height=0;clearPlan(); buildMode=null; selected=null; bridging=false; sorting=!sorting; refreshUI(); break;
      case 'detach':
        if(selected?.sorter&&state.sorters?.[Number(id)]!==selected.sorter)break;
        if(!detachSorter(state,Number(id))) {ui.toast('背包空间不足','warn');break;}
        if(selected?.sorter)selected=null;
        ui.toast('已回收分拣器');music.sound('recycle');
        stage.signature=''; save.markDirty(); refreshUI(); break;
      case 'turn': {
        const t=selected && tileAtPoint(selected.x,selected.y);
        if(t && t.type!=='belt') {
          const next=((t.facing??1)+1)%4 as Direction;
          if(t.type==='pump' && !onShore(getMap(state),t.x,t.y,next)) {ui.toast('吸水管必须朝向水面','warn');break;}
          t.facing=next;
          invalidateLinks(state); stage.signature=''; save.markDirty(); refreshUI();
        }
        break;
      }
      case 'place-mode':
        mode = id as BuildMode; clearPlan(); refreshUI(); break;
      case 'nudge':
        if(path.length>1) break;
        fromMachine=toMachine=null; stopped='';
        if(anchor) {
          anchor=neighbor(anchor.x,anchor.y,Number(id),state.geology?.rings)??anchor;
          path=[{x:anchor.x,y:anchor.y,dir:beltDir as Direction}];
        }
        refreshUI(); break;
      case 'all-drafts': focus=null; refreshUI(); break;
      case 'undo-cell':
        path.pop(); toMachine=null;targetDock=undefined; focus=null; stopped='';
        height=path.at(-1)?.rise??path.at(-1)?.level??0;
        if(!path.length) clearPlan();
        else if(buildMode==='belt') beltDir=path[path.length-1].dir=path.at(-2)?.dir??path[0].feed??path[0].dir;
        refreshUI(); break;
      case 'confirm-line': {
        if(stopped==='无法接通目标口' && !moving.length && buildMode==='belt') break;
        if(stack) {
          if(!buildFloor(state,stack)){
            const name=BUILDINGS[stack.type].short;
            const reason=state.tiles[coord(stack)]!==stack?name+'已变化，请重新选择':
              !state.kits?.[stack.type]?name+'库存不足，请先制造一座'+name:
              topFloor(stack)+1>=stackLimit(state,stack)?name+'已达到当前堆叠上限':'无法叠加'+name;
            ui.toast(reason,'warn');exitTool();refreshUI();break;
          }
          music.sound('place');
          selected={x:stack.x,y:stack.y,storey:topFloor(stack)};invalidateLinks(state);
          exitTool();stage.signature='';save.markDirty();ui.haptic();refreshUI();break;
        }
        if(moving.length) {
          const error=relocate(state,moving,delta.x,delta.y,true);
          if(error) ui.toast(error,'warn');
          else {music.sound('place');exitTool();stage.signature='';save.markDirty();refreshUI();}
          break;
        }
        if(sorting && anchor && end) {
          const r=installSorter(state,coord(anchor),coord(end),sorterFromStorey,sorterToStorey,sourceDock?.port,targetDock?.port);
          if(!r.ok) {ui.toast(r.reason!,'warn'); break;}
          music.sound('latch');
          stage.signature=''; save.markDirty(); clearPlan(); refreshUI(); break;
        }
        if(bridging && anchor) {
          const t=state.tiles[coord(anchor)];
          if(t?.type==='belt' && changeBridge(state,t,'add').ok) {
            music.sound('belt');
            stage.signature=''; save.markDirty(); exitTool(); refreshUI();
          }
          break;
        }
        const p = plan(); if (!p) break;
        const result = buildLine(state, p);
        if (result.reason) ui.toast(result.reason, 'warn');
        else {
          music.sound(buildMode==='belt'?'belt':'place');
          stage.signature='';
          for (const t of new Set([result.cells[0],result.cells.at(-1)!])) stage.placePulse(t.x,t.y,0x66f3ac);
          save.markDirty(); clearPlan(); ui.haptic();
        }
        refreshUI(); break;
      }
      case 'clear-plan': if(bridging||moving.length||stack) exitTool(); else clearPlan(); refreshUI(); break;
      case 'copy-recipe': {
        const base=inspected();
        const t=base&&floorAt(base,selected?.storey);
        if (t && 'recipe' in t && t.recipe) {
          copied = t.recipe; lastRecipe[t.type] = copied;
          ui.toast('已复制' + RECIPES[copied].name + '，新建同类机器也会沿用'); refreshUI();
        }
        break;
      }
      case 'cancel-build': exitTool(); refreshUI(); break;
      case 'dir-button':
        beltDir=Number(id);
        if(buildMode==='belt'&&targetDock){targetDock=undefined;toMachine=null;stopped='';}
        orient(path,buildMode==='belt'?path.length-1:focus,beltDir as Direction);
        refreshUI(); break;
      case 'research': await doResearch(id!); break;
      case 'swap-outputs': {
        const machine=inspected();
        if(machine?.type==='refinery'){
          machine.swapOutputs=!machine.swapOutputs;
          save.markDirty();refreshUI();
        }
        break;
      }
      case 'paste-recipe':
      case 'recipe': {
        if (action === 'paste-recipe') id = copied ?? undefined;
        if (!id) break;
        if (!selected) break;
        const t=floorAt(state.tiles[selected.x+','+selected.y],selected.storey);if(!t)break;
        if ('recipe' in t && t.recipe === id) break;
        const r = setRecipe(state, selected.x, selected.y, id as RecipeId,selected.storey);
        if (!r.ok) { ui.toast(r.reason || '不能生产该配方', 'warn'); break; }
        stage.signature = '';
        if (RECIPE_BY_BUILDING[t.type]) lastRecipe[t.type as BuildingId] = id as RecipeId;
        save.markDirty(); refreshUI();
        break;
      }
      case 'collect': if (selected) { const r = collectOutputs(state, selected.x, selected.y,selected.storey); if (r.ok) { ui.toast(r.collected ? '收取了 ' + r.collected + ' 件物品' : '没有可收取的物品'); save.markDirty(); refreshUI(); } } break;
      case 'load-sail': if (selected) { const r = loadEjector(state, selected.x, selected.y, 1); if (r.ok) { ui.toast('装填 1 枚太阳帆 → ' + ((state.tiles[selected.x + ',' + selected.y] as any)?.inbuf?.solar_sail ?? 0) + ' / 40', 'good'); save.markDirty(); refreshUI(); } else ui.toast(r.reason || '无法装填', 'warn'); } break;
      case 'load-sail-all': if (selected) { const r = loadEjector(state, selected.x, selected.y, 40); if (r.ok) { ui.toast('装填 ' + r.loaded + ' 枚太阳帆', 'good'); save.markDirty(); refreshUI(); } else ui.toast(r.reason || '无法装填', 'warn'); } break;
      case 'select-floor': {
        const target=inspected(),floor=Number(id);
        if(!selected||!stackable(target)||!Number.isInteger(floor)||floor<0||floor>topFloor(target))break;
        selected.storey=floor;
        ui.haptic();refreshUI();break;
      }
      case 'remove-building': {
        const target=inspected();
        if(!target) break;
        const floor=selected?.storey??0;
        const single=topFloor(target)>0;
        const r=single&&target.type==='lab'?removeLabFloor(state,target,floor):single&&target.type==='storage'?removeStorageLayer(state,target,floor):removeSelection(state,[target]);
        if(r.ok) {
          music.sound('recycle'); ui.toast(single?'已回收第 '+(floor+1)+' 层'+(target.type==='storage'?' · 箱内物品落地':''):'已回收设备');
          selected=null; stage.signature='';save.markDirty(); refreshUI();
        }
        else ui.toast(r.reason!,'warn');
        break;
      }
      case 'move-group':
      case 'move-building': {
        if(action==='move-group') beginMove(demolition.tiles[0],demolition.tiles.slice());
        else beginMove();
        break;
      }
      case 'store':
      case 'withdraw':
      case 'stack-storage': {
        const t=selected && tileAtPoint(selected.x,selected.y);
        if(!t||!stackable(t))break;
        if(action==='stack-storage') {
          if(topFloor(t)+1>=stackLimit(state,t)){ui.toast('已达到当前堆叠上限');break;}
          if(!state.kits?.[t.type]) {ui.openPanel('bag');ui.focusKit(t.type);break;}
          exitTool(); stack=t; selected=null;
          buildMode=t.type;anchor={x:t.x,y:t.y};refreshUI();break;
        }
        if(t.type!=='storage')break;
        const [item,layer,offset]=id!.split(':');
        const moved=transfer(state,t,item as ItemId,action==='store',layer?Number(layer):undefined,Number(_value),Number(offset));
        if(!moved) {ui.toast('空间不足或货物已移走','warn');break;}
        if(moved<Number(_value)) ui.toast('已转移 '+moved+' 件，剩余物品保留在原处');
        ui.haptic();
        save.markDirty();refreshUI();break;
      }
      case 'rotate-belt': {
        const t=inspected();
        if(t?.type!=='belt') break;
        if(t===state.tiles[coord(t)]) rotateBelt(state,t.x,t.y);
        else {t.dir=(t.dir+(t.elevated?2:1))%4 as Direction;invalidateLinks(state);}
        stage.signature=''; save.markDirty(); refreshUI(); break;
      }
      case 'bridge': {
        const t = selected && tileAtPoint(selected.x, selected.y);
        if (!t || t.type !== 'belt') break;
        if(id==='add') {
          exitTool(); bridging=true; buildMode='belt'; anchor={x:t.x,y:t.y}; beltDir=(t.dir+1)%4;
          selected=null; refreshUI(); break;
        }
        const r = changeBridge(state, t, id as 'add'|'remove'|'reverse');
        if (!r.ok) ui.toast(r.reason || '无法修改跨线桥', 'warn');
        else { stage.signature = ''; save.markDirty(); refreshUI(); }
        break;
      }
      case 'inspect-details':
        if(selected) {selected.details=!selected.details;refreshUI();}
        break;
      case 'close-inspector': selected = null; refreshUI(); break;
      case 'close-panel': ui.closePanel(); if (state.flags.tutorial) { state.flags.tutorial = false; firstRun = false; save.markDirty(); } refreshUI(); break;
      case 'check-update': ui.closePanel(); void updater.check(); break;
      case 'save-now': await save.saveNow(state, getView()); saveSlots=await save.listSlots(); ui.toast(save.lastError ? '保存失败：' + save.lastError : '已保存', save.lastError ? 'warn' : 'good'); refreshUI(); break;
      case 'select-save-slot': {
        const slot=Number(id);
        const target=saveSlots.find(s=>s.slot===slot);
        if(!target || slot===save.activeSlot) break;
        const previousSlot=save.activeSlot;
        const previousSuspended=save.suspended;
        if(save.suspended) { ui.toast('恢复进度尚未手动保存','warn'); break; }
        if(!await save.saveNow(state,getView())) { ui.toast('切换失败，当前存档未能保存','warn'); break; }
        if(target.exists) {
          const loaded=await save.load(slot);
          if(!loaded.state) {
            await save.load(previousSlot); save.suspended=previousSuspended;
            ui.toast(loaded.warning||'该存档无法载入','warn'); refreshUI(); break;
          }
          applyLoaded(loaded.state,loaded.view);
          save.suspended=!!loaded.suspended;
        } else {
          const reason=target.corrupt?'现有存档数据损坏，':'此存档位为空，';
          if(!window.confirm(`存档位 ${slot} ${reason}是否在此建立新世界？${target.corrupt?'此操作会清除此槽位的损坏数据。':''}`)) { refreshUI(); break; }
          const fresh = newGame();
          if (!await save.installEnvelope(makeEnvelope(fresh), undefined, undefined, slot)) { ui.toast('创建存档失败','warn'); break; }
          applyLoaded(fresh);
        }
        saveSlots=await save.listSlots(); ui.closePanel(); refreshUI(); break;
      }
      case 'start-export':
      case 'export-file': {
        const slot = action === 'start-export' ? Number(id) : save.activeSlot;
        const text = action === 'start-export' ? await save.exportSlot(slot) : await save.exportText(state, getView());
        if (!text) { ui.toast('此存档位没有可导出的进度','warn'); break; }
        const d = new Date(); const pad = (n: number) => String(n).padStart(2, '0');
        const name = 'starloom-' + slot + '-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.starloom.json';
        if (isNative()) {
          try {
            const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
            const { Share } = await import('@capacitor/share');
            const { uri } = await Filesystem.writeFile({ path:name, directory:Directory.Cache, data:text, encoding:Encoding.UTF8 });
            await Share.share({ title:'星茧存档', files:[uri], dialogTitle:'导出存档' });
          } catch { ui.toast('导出已取消或文件分享不可用', 'warn'); }
        } else { downloadFile(name, text); ui.toast('已导出：' + name, 'good'); }
        break;
      }
      case 'export-copy': {
        const text = await save.exportText(state, getView());
        try { await navigator.clipboard.writeText(text); ui.toast('存档文本已复制到剪贴板', 'good'); }
        catch { ui.toast('复制失败 · 可导出文件', 'warn'); }
        break;
      }
      case 'import-text': {
        const ta = document.getElementById('import-text') as HTMLTextAreaElement | null;
        await importText(ta?.value || '');
        break;
      }
      case 'start-continue': {
        ui.hideStartMenu();
        if (firstRun) ui.openPanel('help');
        break;
      }
      case 'start-load-slot': {
        const previousSlot=save.activeSlot;
        const loaded=await save.load(Number(id));
        if(!loaded.state) { await save.load(previousSlot); ui.toast(loaded.warning||'无法载入此存档','warn'); break; }
        save.suspended=!!loaded.suspended;
        applyLoaded(loaded.state,loaded.view);
        saveSlots=await save.listSlots(); ui.hideStartMenu();
        if(firstRun) ui.openPanel('help');
        break;
      }
      case 'start-new-confirm': {
        const slot=ui.getStartSlot();
        const existing=saveSlots.find(s=>s.slot===slot);
        const exists=!!existing?.exists || !!existing?.corrupt;
        if (exists && !window.confirm(`存档位 ${slot} 已有进度，开始新世界会覆盖该存档，确定继续？`)) break;
        const seed = ui.getStartSeed();
        const settings = ui.getStartSettings();
        const fresh = newGame(seed, settings);
        if (!await save.installEnvelope(makeEnvelope(fresh), undefined, undefined, slot)) { ui.toast('创建存档失败','warn'); break; }
        applyLoaded(fresh);
        saveSlots=await save.listSlots();
        ui.hideStartMenu();
        firstRun = true;
        save.markDirty();
        ui.toast('已生成新星系：种子 ' + seed, 'good');
        ui.openPanel('help');
        break;
      }
      case 'reset-game': {
        if (!window.confirm('重置进度？当前工厂与科技会被清空，且不能撤销。')) break;
        await save.resetAll();
        applyLoaded(newGame());
        saveSlots=await save.listSlots();
        ui.closePanel(); ui.toast('已重置，新世界已建立'); break;
      }
      case 'toggle-dyson': setDyson(stage.mode !== 'dyson'); break;
      case 'discard':
      case 'orbit-pick': {
        if(!id)break;
        const drop=action==='discard';
        const ok=drop?discard(state,id as CargoId,Number(_value),{x:stage.botFx,y:stage.botFy},stage.botAlt,stage.heading,stage.orbit):
          stage.orbit&&recoverParcel(state,stage.orbit,Number(id));
        if(ok){save.markDirty();ui.haptic();if(drop)ui.toast(stage.orbit?'已投放至同步轨道':'已丢出 · 靠近自动拾取');}
        else ui.toast(drop?'数量不足或轨道舱位已满':'超出回收距离或背包已满','warn');
        refreshUI();break;
      }
      case 'burst':
        if (!stage.botFlying) break;
        if (!stage.escaped) { ui.toast('加速至逃逸速度'); break; }
        if (!hasCell()) { ui.openPanel('fuel'); break; }
        stage.toggleBurst(hasCell());
        refreshUI();
        break;
      case 'fly': {
        const wasFlying = stage.botFlying;
        if(!wasFlying && !(state.charge??60) && !state.core?.mj && !state.chambers?.some(c=>c?.count)) {ui.openPanel('fuel'); break;}
        if (!stage.setFlying(!wasFlying)) { ui.toast('飞行系统暂不可用', 'warn'); break; }
        controls.reset();
        ui.haptic();
        stage.landDenied = false;
        refreshUI();
        break;
      }
      case 'handcraft': {
        const error=enqueue(state,id as ItemId);
        if(error) ui.toast(error,'warn'); else { save.markDirty(); ui.haptic(); }
        refreshUI();
        break;
      }
      case 'handcraft-cancel': if(id&&!cancelLatest(state,id)) {ui.toast('背包空间不足，无法退回材料','warn');break;} save.markDirty(); refreshUI(); break;
      case 'panel-refresh': refreshUI(); break;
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
        music.sound('research');
        syncFlightTier();
        const t = techById(ev.id);
        ui.toast('✅ 研究完成：' + (t?.name || ev.id) + (t ? '（' + t.desc.slice(0, 18) + '…）' : ''), 'good');
      } else if (ev.kind === 'craft') {
        music.sound('craft');
        const nm = (ITEMS as Record<string, { name: string }>)[ev.id]?.name || ev.id;
        ui.toast('背包合成完成：' + nm, 'good');
      } else if (ev.kind === 'rocket') {
        if(stage.mode!=='planet'||ui.panel==='atlas'||stage.botAlt>ATMOSPHERE_HEIGHT) continue;
        const {px,py,visible}=stage.projectDir(ev.x,ev.y,6);
        if(visible && px>=0 && px<=stage.width && py>=0 && py<=stage.height) music.sound('rocket');
      } else if (ev.kind === 'launch') {
        if (state.dyson.sails <= SAIL_GOAL) music.launch();
        stage.spawnLaunch(ev.x, ev.y);
        try { if (navigator.vibrate) navigator.vibrate(4); } catch { /* */ }
      } else if (ev.kind === 'power') {
        if (state.time - lastPowerToast > 12) { lastPowerToast = state.time; ui.toast('⚡ 区域缺电 · 接入电线杆或增设发电机', 'warn'); }
      } else if (ev.kind === 'victory') {
        music.victory();
        if (!victoryShown || state.project?.panels===goal.panels) { victoryShown = true; ui.openPanel('victory'); }
      }
    }
  }

  // ---------- loop ----------
  // Fixed timestep shared with throughput forecasts.
  let acc = 0, uiAcc = 0, autoAcc = 0, lastT = performance.now(), raf = 0;
  let lastSig = '';
  // panels that must freeze the world: destructive/save dialogs. Bag / tech / inventory keep the factory + handcraft running.
  const updater=createUpdater(async()=>{
    if(ui.startVisible) return;
    if(save.suspended || !await save.saveNow(state,getView())) throw new Error('存档进度未确认');
  },resourceCode,()=>ui.startVisible);
  function paused(): boolean { return ui.startVisible || updater.open || ui.panel === 'save' || ui.panel === 'help' || ui.panel === 'victory'; }
  let stellar: StellarScene | undefined;
  let nextMix = 0;
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    if (now >= nextMix) {
      nextMix = now + 200;
      music.update({
        title: ui.startVisible, atlas: ui.panel === 'atlas' || ui.startVisible && !!ui.previewGalaxy,
        orbit: stage.botAlt > ATMOSPHERE_HEIGHT, dyson: stage.mode === 'dyson',
        victory: ui.panel === 'victory', delivered: state.stats.delivered,
        rockets: state.rocketsInFlight?.length ?? 0,
      }, updater.open || ui.panel === 'save' || ui.panel === 'help' || ui.panel === 'tech');
      if (ui.panel === 'menu') ui.updateMusic();
    }
    const dtReal = Math.min(0.1, Math.max(0, (now - lastT) / 1000)); lastT = now;
    if (ui.panel || ui.startVisible || stage.mode!=='planet' || demolition.active || updater.open) {
      controls.reset();
      stage.bursting=false;
      music.gait();
      music.thrust();
    }
    gather.update(state,dtReal,!!(ui.panel||paused()||stage.mode!=='planet'||demolition.active||buildMode||sorting||joystick.value.active||selected));
    if (ui.startVisible) {
      stellar ??= new StellarScene();
      stellar.render(stage.renderer, ui.startScene, ui.previewGalaxy, now, SAIL_GOAL, ui.previewRotation, ui.previewZoom,undefined,
        0,ui.previewEcology,ui.mapTarget);
      return;
    }
    if (stellar && stage.mode === 'planet' && ui.panel!=='atlas') { stellar.dispose(); stellar = undefined; }
    if (!paused()) {
      acc += dtReal; let n = 0;
      if(acc>=STEP)setMechPosition(state,stage.botFx,stage.botFy,stage.botAlt);
      while (acc >= STEP && n < 5) { tick(state, STEP); acc -= STEP; n++; }
      if (acc > STEP * 4) acc = 0;
      if(state.time>=pickupAt&&(state.drops?.length||state.parcels?.length)){
        pickupAt=state.time+.2;
        const n=collect(state,{x:stage.botFx,y:stage.botFy},stage.botAlt,stage.orbit);
        if(n){save.markDirty();ui.toast('自动拾取 · '+n+' 件');}
      }
    }
    processEvents();
    clampSelection();

    // Third-person movement.
    if (stage.mode === 'planet' && ui.panel!=='atlas' && !paused() && !demolition.active) {
      const j = joystick.value;
      stage.setGround(state);
      if(!stage.botFlying&&stage.botAlt===0){
        const {x,y}=stage.botTile(),planet=state.galaxy?.systems[0]?.planets[0],system=state.galaxy?.systems[0];
        const efficiency=solarEfficiency(planet,state.time,x/MAP_W*Math.PI*2,(.5-y/(MAP_H-1))*Math.PI,system);
        solarRecharge(state,dtReal,efficiency);
      }
      const pilot = !ui.panel && !buildMode && !sorting;
      const boost = pilot && (controls.boosting || joystick.boostHeld);
      const steer = j.active && !ui.panel;
      const wasFree = stage.escaped;
      const airborne = stage.isAirborne();
      stage.updateBot(dtReal, steer ? j.x : 0, steer ? j.y : 0, boost, pilot ? controls.lift : 0, hasCell());
      if (!ui.panel) {
        music.thrust(stage.thrust);
        if(airborne && !stage.isAirborne()) music.sound('land');
        if (stage.isAirborne()) music.gait();
        else music.gait(stage.botWalkPhase, stage.botWalkRate);
      }
      if (stage.escaped && !wasFree) { ui.haptic(); refreshUI(); }
      if (stage.isAirborne() && stage.flightPower>0 && !burn(state,dtReal,stage.flightPower,stage.bursting)) {
        if(stage.botFlying){stage.setFlying(false);ui.toast('能源耗尽 · 自动降落','warn');}
      }
      if (stage.bursting && !state.boostLeft) stage.bursting=false;
      if (stage.landDenied) { stage.landDenied = false; controls.reset(); ui.toast('下方有建筑 · 无法降落', 'warn'); }
      if (!stage.botFlying || !pilot) controls.reset();

    }

    // the tile grid is only an aid while placing buildings
    if(strokeDirty) refreshUI();
    const showGhost = (buildMode !== null || sorting) && stage.mode==='planet';
    stage.setGridVisible(showGhost,buildMode==='belt'&&!!state.kits);
    const ghost = showGhost ? anchor ?? hoverTile : null;
    const okGhost = !!ghost && (sorting ? !sortReason() : bridging ? !bridgeReason() :
      planned ? !planned.reason && stopped!=='无法接通目标口' : !!buildMode && canPlace(state,buildMode,ghost.x,ghost.y,beltDir as Direction).ok);
    // The opaque management sheets only need a frozen backdrop. Keep the
    // fixed-step simulation and their live values running independently.
    if(ui.panel==='atlas') {
      // Keep the fixed-step factory simulation and autosaves running behind the map.
      stellar ??=new StellarScene();
      stellar.render(stage.renderer,ui.startScene,ui.previewGalaxy,now,SAIL_GOAL,ui.previewRotation,ui.previewZoom,
        undefined,state.time,state.world?.ecology,ui.mapTarget);
    } else if (stage.mode === 'dyson') {
      stellar ??= new StellarScene();
      stellar.render(stage.renderer, canvas, undefined, now, state.dyson.sails,undefined,1,state.project);
    } else if(ui.panel!=='station'&&ui.panel!=='industry') stage.render(state, dtReal, { stacking:!!stack,edit:stack?[stack]:moving.length?moving:selected&&!selected.sorter&&!selected.details?[inspected()!].filter(Boolean):[],delta:moving.length?delta:{x:0,y:0},valid:!moving.length||!ui.info?.reason, links:[],removing:demolition.tiles,removingSorters:demolition.sorters,selectedSorter:selected?.sorter,focus,facing:beltDir as Direction, sorting, end,sourceDock,targetDock,startStorey:sorterFromStorey,endStorey:sorterToStorey, bridging, line: planned?.cells, hoverTile: ghost, ghostOk: okGhost, showGhost: !stack && !moving.length && !!(showGhost && ghost), selected: selected?.sorter?null:selected, ghostType: buildMode, bot: { x: stage.botFx, y: stage.botFy, moving: stage.botMoving } });

    uiAcc += dtReal;
    if (uiAcc >= 0.2) { uiAcc = 0; refreshUI(); }
    autoAcc += dtReal;
    if (autoAcc >= 0.5) {
      autoAcc = 0;
      const sig = Math.floor(state.time * 2) + ':' + state.stats.placed + ':' + state.stats.removed + ':' + state.stats.delivered + ':' + state.stats.launched + ':' + state.done.length;
      if (sig !== lastSig) { lastSig = sig; save.markDirty(); }
      if (!ui.startVisible && !changingSave) void save.maybeAutosave(state, getView());
      if (save.saveCount && save.lastSavedISO !== ui.info?.lastSavedISO) refreshUI();
    }
  }

  // ---------- persistence hooks ----------
  const persistNow = () => { if(!ui.startVisible && !changingSave && !save.suspended) void save.saveNow(state, getView()); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') persistNow(); else { lastT = performance.now(); acc = 0; } });
  window.addEventListener('pagehide', persistNow);
  window.addEventListener('blur', () => { /* keep running */ });
  window.addEventListener('beforeunload', persistNow);
  try {
    const { App } = await import('@capacitor/app');
    App.addListener('appStateChange', ({ isActive }) => {
      music.setAppActive(isActive);
      if (!isActive) persistNow(); else { lastT = performance.now(); acc = 0; }
    });
    App.addListener('backButton', () => {
      if(updater.open) {updater.close();return;}
      if(demolition.active) { demolition.close(); return; }
      if (ui.panel) { ui.closePanel(); return; }
      if (buildMode || sorting) { void onAction(anchor ? 'clear-plan' : 'cancel-build'); return; }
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
    if (ui.startVisible) return;
    try { const so: any = screen.orientation; if (so && typeof so.lock === 'function') { so.lock('landscape').catch(() => {}); } } catch { /* unsupported */ }
    window.removeEventListener('pointerdown', tryLockLandscape);
  };
  window.addEventListener('pointerdown', tryLockLandscape);

  // mark native app so CSS can pad the HUD away from display cutouts even when env(safe-area-inset-*) is unavailable
  if (isNative()) document.documentElement.classList.add('native-app');

  // ---------- first-run messaging ----------
  refreshUI();
  ui.showStartMenu(outcome.state?.seed);
  if (outcome.warning) ui.toast(outcome.warning, 'warn');
  if (outcome.source === 'backup') ui.toast('已从备份恢复', 'good');

  void updater.check(true);

  // expose for debugging / e2e
  (window as any).__starloom = { get state() { return state; }, stage, ui, save, get buildMode() { return buildMode; }, get selected() { return selected; }, select: (x: number, y: number) => { selected = { x, y, details:true }; refreshUI(); }, setBuildMode: (b: BuildingId | null) => { buildMode = b; refreshUI(); }, applyLoaded, onTap, getView, setDyson, refreshUI, joystick, get bot() { return { x: stage.botFx, y: stage.botFy }; }, get boosting() { return controls.boosting; }, flightTierNow, syncFlightTier };

  requestAnimationFrame((t) => { lastT = t; frame(t); });
}

boot().catch((e) => {
  console.error(e);
  const root = document.getElementById('ui');
  if (root) root.innerHTML = '<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#04070f;color:#ffd27d;font-size:14px;line-height:1.7;text-align:center;z-index:99">星茧启动失败：<br>' + String((e && (e as Error).message) || e) + '<br>刷新重试</div>';
});
