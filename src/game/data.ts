import {processes,stages,type IndustryStage,type Product} from './industry';
import catalog from '../../resources/catalog.json';
// Starloom · game data & tuning. Pure data, importable from Node tests and the browser.
import type { BuildingDef, BuildingId, ItemDef, ItemId, Recipe, RecipeId, Tech, TechId } from './types.js';

export const GAME_NAME = '星茧';
export const GAME_TITLE = '星茧 Starloom';
export const MAP_W = 320;
export const MAP_H = 160;
export const SAIL_GOAL = 100;
export const DIRS: Readonly<[readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export const DIR_NAMES: readonly string[] = ['↑', '→', '↓', '←'];
export const BELT_SPEED = 1.5;       // tiles / second
export const BELT_GAP = 0.28;        // min spacing between items on one tile
export const MACHINE_IN_CAP = 24;
export const MACHINE_OUT_CAP = 16;
export const EJECTOR_CAP = 40;
export const SAVE_KEY = 'starloom.save.v1';

const batches=Object.entries(processes) as [Product,typeof processes[Product]][];
// The shipped catalog is also the offline fallback and compatibility contract.
export const {items:ITEMS,recipes:RECIPES}=JSON.parse(JSON.stringify(catalog)) as {
  items:Record<ItemId,ItemDef>;recipes:Record<RecipeId,Recipe>
};

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  depot: {
    name: '物流货栈', short: '货栈', cost: { iron_ingot: 8, circuit: 3 }, power: 0, category: 'log',
    desc: '送入的物品立刻进入你的随身库存。它也是产线的终点站。',
    hint: '用分拣器把产物送进货栈。',
  },
  belt: {
    name: '传送带', short: '传送带', cost: { iron_ingot: 1, gear: 1 }, power: 0, category: 'log',
    desc: '按住并拖动，一次铺一条线；物品会沿箭头方向移动，在拐角自动转弯。',
    hint: '从机器旁边开始拖，箭头方向就是物品的流向。每分钟约 300 件。',
  },
  miner: {
    name: '采矿机', short: '采矿机', cost: { iron_ingot: 8, gear: 4, circuit: 2 }, power: 120, category: 'prod',
    desc: '覆盖矿点或油井，每点每 0.9 秒采集 1 份，需要 120 kW 电力。',
    hint: '扇区朝向矿脉，出口向外。',
  },
  pump: {
    name:'岸边抽水机',short:'抽水机',cost:{iron_ingot:6,gear:3,circuit:2},power:90,category:'prod',
    desc:'从天然水域持续取水，基础产量每分钟 60 份，耗电 90 kW。',
    hint:'机身在岸上，背面吸水管朝水面，正面接传送带。',
  },
  smelter: {
    name: '电弧熔炉', short: '熔炉', cost: { iron_ingot: 10, gear: 4 }, power: 180, category: 'prod',
    desc: '把矿石或锭熔炼成新的材料。放入后在下方选择配方。',
    hint: '用 180 kW 电力，按配方时长把进料变成产物。',
  },
  assembler: {
    name: '装配机', short: '装配机', cost: { iron_ingot: 12, gear: 6, circuit: 6 }, power: 150, category: 'prod',
    desc: '把零件组装成齿轮、磁线圈、电路板，甚至太阳帆。',
    hint: '通过分拣器进料、出料。',
  },
  lab: {
    name: '矩阵研究站', short: '研究站', cost: { iron_ingot: 12, coil: 4, circuit: 4 }, power: 240, category: 'prod',
    desc: '合成五种科技矩阵与奇异凝聚体；矩阵入库后即可在「研究」里解锁新科技。',
    hint: '把生产出来的矩阵送进货栈，再去研究科技。',
  },
  wind: {
    name: '风力涡轮机', short: '风机', cost: { iron_ingot: 12, gear: 4, coil: 2 }, power: -300, category: 'power',
    desc: '提供 300 kW 的清洁电力，全天候稳定输出。',
    hint: '电力不够时全场机器按比例减速。',
  },
  solar: {
    name: '太阳能板', short: '光伏', cost: { copper_ingot: 8, circuit: 4, glass: 2 }, power: -600, category: 'power',
    desc: '提供 600 kW 的平均电力，占地小、输出高。',
    hint: '用铜、电路板与玻璃制造。',
  },
  storage: {
    name: '小型储存箱', short: '储存箱', cost: { iron_ingot: 6, gear: 2 }, power: 0, category: 'log',
    desc: '四面都有物流接口，可向上堆叠。每箱提供 24 个储存格。',
    hint: '传送带或分拣器可从四面接入，满箱后向上转移。',
  },
  ejector: {
    name: '电磁弹射器', short: '弹射器', cost: { steel: 12, circuit: 10, gear: 12, glass: 4 }, power: 400, category: 'dyson',
    desc: '接收太阳帆并射入恒星轨道，每发射一枚就推进一格戴森球进度。',
    hint: '用分拣器送入太阳帆。共需弹射 ' + SAIL_GOAL + ' 枚完成戴森球。',
  },
};

export const BUILD_ORDER: BuildingId[] = ['belt', 'miner', 'pump', 'smelter', 'assembler', 'lab', 'wind', 'solar', 'depot', 'storage', 'ejector'];

export const START_BUILDINGS: BuildingId[] = ['depot', 'belt', 'miner', 'pump', 'smelter', 'wind', 'storage'];
export const START_RECIPES: RecipeId[] = ['smelt_iron', 'smelt_copper', 'smelt_magnet', 'smelt_steel'];

export const START_INV: Partial<Record<ItemId, number>> = {
  iron_ingot: 96, copper_ingot: 52, gear: 54, magnet: 12, circuit: 34, coil: 18, steel: 12, glass: 6,
};

const costs:Record<IndustryStage,Tech['cost']>={
  chemistry:{blue_matrix:12,red_matrix:8}, precision:{yellow_matrix:16,polymer:6,titanium:6},
  fusion:{purple_matrix:20,processor:4,thruster:2}, curvature:{rod:4,processor:10,purple_matrix:24},
  orbital:{green_matrix:10,solar_sail:20,alloy:20},
};
export const TECHS: Tech[] = [
  { id: 'assembly', name: '自动装配', tag: '制造', time: 12, cost: { iron_ingot: 18, copper_ingot: 10 },
    desc: '解锁装配机，以及齿轮、磁线圈、电路板三种基础零件配方。',
    unlocks: { buildings: ['assembler'], recipes: ['gear', 'coil', 'circuit'] } },
  { id: 'matrix_lab', name: '矩阵研究站', tag: '研究', time: 15, cost: { coil: 4, circuit: 4, gear: 4 },
    desc: '解锁矩阵研究站与电磁矩阵配方——一切科技的起点。',
    unlocks: { buildings: ['lab'], recipes: ['blue_matrix'] } },
  { id: 'energy_matrix', name: '能量矩阵', tag: '研究', time: 24, cost: { blue_matrix: 10 },
    desc: '解锁石墨冶炼与能量矩阵配方。能量矩阵需要石墨和磁铁。',
    unlocks: { recipes: ['smelt_graphite', 'red_matrix'] } },
  { id: 'structure_matrix', name: '结构矩阵', tag: '研究', time: 28, cost: { blue_matrix: 10, red_matrix: 10 },
    desc: '解锁玻璃冶炼、太阳能板与结构矩阵配方。',
    unlocks: { buildings: ['solar'], recipes: ['smelt_glass', 'yellow_matrix'] } },
  { id: 'silicon', name: '晶格硅', tag: '研究', time: 24, cost: { red_matrix: 10 },
    desc: '解锁晶格硅冶炼。硅来自石矿。', unlocks: { recipes: ['smelt_silicon'] } },
  { id: 'info_matrix', name: '信息矩阵', tag: '研究', time: 32, cost: { yellow_matrix: 12 },
    desc: '解锁信息矩阵配方：电路板 + 晶格硅。',
    unlocks: { recipes: ['purple_matrix'] } },
  { id: 'dyson_theory', name: '戴森球理论', tag: '星茧', time: 38, cost: { purple_matrix: 14, yellow_matrix: 8 },
    desc: '解锁电磁弹射器与太阳帆配方。把太阳帆射入轨道，开始编织属于你的恒星。',
    unlocks: { buildings: ['ejector'], recipes: ['sail'] } },
  { id: 'sail_boost', name: '光子推进', tag: '星茧', time: 28, cost: { purple_matrix: 12, solar_sail: 12 },
    desc: '优化弹射轨道：所有电磁弹射器的弹射速度翻倍。', unlocks: { effect: 'ejector_speed' } },
  // ---- flight progression: base hover is available immediately; research adds boost and capacity ----
  { id: 'jetpack', name: '矢量加速', tag: '机动', time: 14, cost: { iron_ingot: 24, gear: 8, circuit: 8, coil: 6 },
    desc: '为初始悬浮系统接入矢量喷口，解锁速率飞行与加速控制。',
    unlocks: { effect: 'flight_boost' } },
  { id: 'ion_drive', name: '离子推进', tag: '机动', time: 24, cost: { blue_matrix: 10, gear: 12, steel: 8 },
    desc: '离子环流加速起飞响应，速度上限提升到 Lv.2（56 m/s），能量舱扩大至 200 MJ。',
    unlocks: { effect: 'flight_2' } },
  { id: 'solar_wing', name: '光帆翼', tag: '机动', time: 32, cost: { yellow_matrix: 12, purple_matrix: 10, solar_sail: 8 },
    desc: '将星帆的光压化作升力：速度上限提升到 Lv.3（84 m/s），能量舱扩大至 280 MJ。',
    unlocks: { effect: 'flight_3' } },
  ...(Object.keys(stages) as IndustryStage[]).map((id,i)=>({
    id,name:stages[id][0],tag:'深空',time:30+i*10,cost:costs[id],desc:stages[id][1],
    unlocks:{recipes:( {
      chemistry:['titanium','naphtha','hydrogen','acid','diamond'],
      precision:['motor','alloy','ceramic','nanotube','radiator'],
      fusion:['deuterium'],
      curvature:['interferometer','exotic','bus'],
      orbital:['truss','membrane'],
    } as Record<IndustryStage,Product[]>)[id]}
  })),
];
TECHS.push(
  { id:'industrial_2',name:'高效工艺',tag:'工业',time:34,cost:{yellow_matrix:16,steel:24,circuit:18,coil:12},
    desc:'解锁 II 级基础设备。设备产能提升 50%，采矿与加工耗电增加；升级消耗钢材、电路板和磁线圈。',unlocks:{effect:'industry_2'} },
  { id:'industrial_3',name:'奇点制造',tag:'工业',time:48,cost:{purple_matrix:24,processor:12,alloy:16,diamond:12},
    desc:'解锁 III 级基础设备。设备产能提升至 I 级的 2.25 倍，耗电同步增加；升级需要高阶合金、处理器和金刚石。',unlocks:{effect:'industry_3'} },
);

const specialtyTechs:Tech[]=[
  {id:'exoskeleton',name:'伺服外骨骼',tag:'工程师',time:18,cost:{iron_ingot:18,gear:8,circuit:6},desc:'为机甲关节增加力矩补偿，步行速度提高到 21 m/s。',unlocks:{effect:'mobility_1'}},
  {id:'mobility_2',name:'惯性补偿',tag:'工程师',time:28,cost:{blue_matrix:12,steel:10,coil:8},desc:'升级机甲姿态控制与转向响应，步行速度提高到 24 m/s。',unlocks:{effect:'mobility_2'}},
  {id:'mobility_3',name:'矢量步态',tag:'工程师',time:38,cost:{yellow_matrix:16,alloy:8,processor:4},desc:'用并行预测控制步态，步行速度提高到 28 m/s。',unlocks:{effect:'mobility_3'}},
  {id:'battery_engineering',name:'便携储能',tag:'能源',time:26,cost:{red_matrix:12,steel:8,circuit:8},desc:'解锁 300 MJ 空电池、充电配方和可输送的满电电池。',unlocks:{recipes:['battery_pack','battery_charge']}},
  {id:'carbon_materials',name:'碳基复材',tag:'材料',time:26,cost:{red_matrix:12,graphite:10,naphtha:6},desc:'解锁碳纤维、工程树脂与燃料芯，为精密设备和推进器提供轻质材料。',unlocks:{recipes:['carbon','polymer','fuel']}},
  {id:'electronics',name:'半导体制程',tag:'电子',time:30,cost:{yellow_matrix:12,silicon:10,circuit:12},desc:'解锁精制晶片与逻辑芯片生产，建立处理器产业链的前置工序。',unlocks:{recipes:['wafer','chip']}},
  {id:'processor_design',name:'并行计算',tag:'电子',time:38,cost:{yellow_matrix:16,wafer:8,circuit:16},desc:'解锁并行处理器和高压电容，支撑机甲、传送和聚变控制系统。',unlocks:{recipes:['processor','capacitor']}},
  {id:'photonics',name:'光子学',tag:'光学',time:32,cost:{yellow_matrix:14,glass:16,polymer:8},desc:'解锁光纤与准直镜，建立深空测量和曲率导航所需的光学链。',unlocks:{recipes:['fiber','optics']}},
  {id:'propulsion',name:'高效电机与喷口',tag:'机动',time:34,cost:{yellow_matrix:16,motor:10,ceramic:8},desc:'解锁涡轮与矢量喷口，提升个人飞行和星际推进的基础组件。',unlocks:{recipes:['turbine', 'thruster']}},
  {id:'fusion_reactor',name:'聚变燃料循环',tag:'能源',time:38,cost:{purple_matrix:16,titanium:12,hydrogen:12},desc:'解锁超导线圈、谐振腔和等离子芯，打通聚变能源的燃料与磁体工艺。',unlocks:{recipes:['supercoil','plasma','resonator']}},
  {id:'magnetic_confinement',name:'磁约束工程',tag:'能源',time:44,cost:{purple_matrix:20,supercoil:8,capacitor:6},desc:'解锁磁约束环。高能等离子必须被超导磁场稳定约束，才能进一步制造聚变燃料棒。',unlocks:{recipes:['containment']}},
  {id:'fusion_propulsion',name:'聚变推进总成',tag:'机动',time:48,cost:{purple_matrix:24,containment:4,thruster:8,alloy:12},desc:'解锁聚变棒与聚变引擎，形成星际航行与深空探测的推进闭环。',unlocks:{recipes:['rod','drive']}},
  {id:'gravity_optics',name:'引力光学',tag:'深空',time:44,cost:{purple_matrix:18,interferometer:6,processor:8},desc:'将奇异凝聚体、谐振腔和磁约束环装配成引力透镜。',unlocks:{recipes:['lens']}},
  {id:'phase_navigation',name:'相位导航',tag:'深空',time:48,cost:{purple_matrix:20,lens:4,interferometer:6},desc:'解锁相位阵列，测量星际航路中的时空偏移。',unlocks:{recipes:['phase']}},
  {id:'warp_engineering',name:'曲率引擎',tag:'深空',time:54,cost:{purple_matrix:24,phase:6,lens:6,processor:10},desc:'解锁曲率芯制造。引力透镜、相位阵列和处理器共同稳定曲率泡。',unlocks:{recipes:['warp']}},
  {id:'spacetime_matrix',name:'时空矩阵',tag:'深空',time:58,cost:{purple_matrix:28,lens:8,phase:8},desc:'解锁时空矩阵，为恒星级结构控制提供更高阶研究数据。',unlocks:{recipes:['green_matrix']}},
  {id:'orbital_frame',name:'轨道结构工程',tag:'恒星工程',time:46,cost:{green_matrix:12,alloy:18,carbon:16},desc:'解锁轨道锚和光电薄片，将轻质复材和钛合金转化为可承载的恒星结构。',unlocks:{recipes:['anchor','cell']}},
  {id:'orbital_nodes',name:'恒星控制网',tag:'恒星工程',time:52,cost:{green_matrix:16,anchor:8,containment:8},desc:'解锁控制节点，为分布式轨道结构提供定位与同步。',unlocks:{recipes:['node']}},
  {id:'solar_collection',name:'集光阵列',tag:'能源',time:48,cost:{green_matrix:16,solar_sail:12,fiber:10},desc:'解锁集光板装配，用反射薄膜、桁架和光电薄片构建高效恒星采能单元。',unlocks:{recipes:['panel']}},
  {id:'launch_vehicle',name:'行星际运载器',tag:'恒星工程',time:64,cost:{green_matrix:24,drive:8,rod:12,node:6},desc:'解锁运载火箭。将整流罩、控制节点、聚变引擎和聚变燃料组合为恒星工程载具。',unlocks:{recipes:['fairing','rocket']}},
  {id:'logistics_2',name:'高速物流',tag:'建造',time:38,cost:{yellow_matrix:18,steel:20,circuit:16,gear:16},desc:'解锁 II 级传送带与分拣器升级，提升运输速度。',unlocks:{effect:'logistics_2'}},
  {id:'logistics_3',name:'相位物流',tag:'建造',time:56,cost:{purple_matrix:24,alloy:20,processor:14,warp:4},desc:'解锁 III 级传送带与分拣器升级，以高阶控制和曲率材料降低物流延迟。',unlocks:{effect:'logistics_3'}},
];
TECHS.push(...specialtyTechs);

export const TECH_REQUIRES: Record<TechId, TechId[]> = {
  chemistry:['industrial_2'],precision:['chemistry','structure_matrix','carbon_materials'],fusion:['industrial_3','ion_drive'],
  curvature:['fusion_propulsion','dyson_theory'],orbital:['spacetime_matrix','dyson_theory'],
  assembly: [], matrix_lab: ['assembly'], energy_matrix: ['matrix_lab'],
  structure_matrix: ['energy_matrix'], silicon: ['energy_matrix'],
  info_matrix: ['structure_matrix', 'silicon'], dyson_theory: ['info_matrix'], sail_boost: ['dyson_theory'],
  jetpack: ['assembly','mobility_2'], ion_drive: ['jetpack', 'matrix_lab','propulsion'], solar_wing: ['ion_drive', 'dyson_theory','mobility_3'],
  industrial_2:['structure_matrix','info_matrix'],industrial_3:['processor_design'],
  exoskeleton:['assembly'],mobility_2:['exoskeleton','energy_matrix'],mobility_3:['mobility_2','precision','processor_design'],
  battery_engineering:['chemistry'],carbon_materials:['chemistry'],
  electronics:['precision'],processor_design:['electronics'],photonics:['precision','carbon_materials'],propulsion:['processor_design','photonics'],
  fusion_reactor:['fusion'],magnetic_confinement:['fusion_reactor','processor_design'],fusion_propulsion:['magnetic_confinement','propulsion'],
  gravity_optics:['curvature'],phase_navigation:['gravity_optics'],warp_engineering:['phase_navigation'],spacetime_matrix:['warp_engineering'],
  orbital_frame:['orbital'],orbital_nodes:['orbital_frame'],solar_collection:['orbital_frame','dyson_theory'],
  launch_vehicle:['orbital_nodes','solar_collection','fusion_propulsion'],
  logistics_2:['structure_matrix','industrial_2'],logistics_3:['logistics_2','orbital'],
};

// Stable topological order keeps prerequisite costs manufacturable before each
// research node is presented, including cross-branch unlocks.
for(let i=0;i<TECHS.length;i++){
  const ready=TECHS.findIndex((t,index)=>index>=i&&TECH_REQUIRES[t.id].every(id=>TECHS.slice(0,i).some(done=>done.id===id)));
  if(ready<0) throw new Error('Tech dependency cycle or missing prerequisite');
  if(ready!==i) TECHS.splice(i,0,...TECHS.splice(ready,1));
}

/** Basic machine and logistics upgrade costs per step. Base formulas remain unchanged. */
export const INDUSTRY_UPGRADE_COST: Record<2|3, Partial<Record<ItemId,number>>> = {
  2:{steel:2,circuit:2,coil:1},
  3:{alloy:2,processor:1,diamond:2},
};
export const INDUSTRY_RATE: Record<1|2|3,number> = {1:1,2:1.5,3:2.25};
export const INDUSTRY_POWER: Record<1|2|3,number> = {1:1,2:2.1,3:4};
export const INDUSTRY_RECIPE_TIER: Partial<Record<RecipeId,2|3>> = Object.fromEntries([
  ...batches.filter(([,r])=>['chemistry','precision'].includes(r.stage)).map(([id])=>[id,2]),
  ...batches.filter(([,r])=>['fusion','curvature','orbital'].includes(r.stage)).map(([id])=>[id,3]),
]) as Partial<Record<RecipeId,2|3>>;

export const FLIGHT_TIERS = [
  {speed:22, cruise:22, capacity:120, peak:1, label:'基础巡航', tech:null},
  {speed:34, cruise:24, capacity:150, peak:3, label:'矢量加速', tech:'jetpack'},
  {speed:56, cruise:32, capacity:200, peak:4, label:'离子推进', tech:'ion_drive'},
  {speed:84, cruise:46, capacity:280, peak:5, label:'光帆翼', tech:'solar_wing'},
] as const;
export function flightTier(done:readonly string[]) {
  return done.includes('solar_wing')?3:done.includes('ion_drive')?2:done.includes('jetpack')?1:0;
}
export function upgradeTech(logistics:boolean,next:number):TechId {
  return logistics ? (next===2?'logistics_2':'logistics_3') : (next===2?'industrial_2':'industrial_3');
}
export const WALK_SPEED = 19;
export function walkSpeed(done:readonly string[]) {
  return done.includes('mobility_3')?28:done.includes('mobility_2')?24:done.includes('exoskeleton')?21:WALK_SPEED;
}

/** Backpack handcrafting: turn raw ore into parts anytime, anywhere. (id = result item id) */
export interface HandRecipe { id: ItemId; name: string; time: number; in: Partial<Record<ItemId, number>>; out: number; need?: TechId[] }
export const HAND_RECIPES: HandRecipe[] = [
  { id: 'iron_ingot',   name: '铁锭',   time: 1.2, in: { iron_ore: 1 }, out: 1 },
  { id: 'copper_ingot', name: '铜锭',   time: 1.2, in: { copper_ore: 1 }, out: 1 },
  { id: 'magnet',       name: '磁铁',   time: 1.6, in: { iron_ore: 2 }, out: 1 },
  { id: 'steel',        name: '钢材',   time: 2.0, in: { iron_ingot: 3 }, out: 1 },
  { id: 'graphite',     name: '石墨',   time: 1.6, in: { coal: 2 }, out: 1, need: ['energy_matrix'] },
  { id: 'glass',        name: '玻璃',   time: 1.6, in: { stone: 2 }, out: 1, need: ['structure_matrix'] },
  { id: 'silicon',      name: '晶格硅', time: 2.0, in: { stone: 2 }, out: 1, need: ['silicon'] },
  { id: 'gear',         name: '齿轮',   time: 1.0, in: { iron_ingot: 1 }, out: 1, need: ['assembly'] },
  { id: 'coil',         name: '磁线圈', time: 1.6, in: { magnet: 2, copper_ingot: 2 }, out: 1, need: ['assembly'] },
  { id: 'circuit',      name: '电路板', time: 1.6, in: { iron_ingot: 2, copper_ingot: 1 }, out: 1, need: ['assembly'] },
  { id: 'blue_matrix',  name: '电磁矩阵', time: 2.4, in: { coil: 1, circuit: 1 }, out: 1, need: ['matrix_lab'] },
  { id: 'red_matrix',   name: '能量矩阵', time: 2.8, in: { graphite: 2, magnet: 1 }, out: 1, need: ['energy_matrix'] },
  { id: 'yellow_matrix', name: '结构矩阵', time: 3.0, in: { gear: 2, steel: 1 }, out: 1, need: ['structure_matrix'] },
  { id: 'purple_matrix', name: '信息矩阵', time: 3.2, in: { circuit: 2, silicon: 1 }, out: 1, need: ['info_matrix'] },
  { id: 'solar_sail',   name: '太阳帆', time: 3.2, in: { circuit: 1, steel: 1, glass: 1 }, out: 1, need: ['dyson_theory'] },
  // Keep old queue entries refundable. New industrial jobs require a machine.
  ...batches.map(([id,r])=>({id,name:r.name,time:r.time,in:r.in,out:1,need:[TECHS.find(t=>t.unlocks.recipes?.includes(id))!.id]})),
];

export const RECIPE_BY_BUILDING: Partial<Record<'smelter' | 'assembler' | 'lab', RecipeId[]>> = {
  smelter: ['smelt_iron', 'smelt_copper', 'smelt_magnet', 'smelt_steel', 'smelt_graphite', 'smelt_silicon', 'smelt_glass'],
  assembler: ['gear', 'coil', 'circuit', 'sail'],
  lab: ['blue_matrix', 'red_matrix', 'yellow_matrix', 'purple_matrix'],
};

for(const [id,r] of batches) RECIPE_BY_BUILDING[r.building]!.push(id);
