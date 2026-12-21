import {processes,stages,type IndustryStage,type Product} from './industry';
import catalog from '../../resources/catalog.json';
// Starloom · game data & tuning. Pure data, importable from Node tests and the browser.
import type { BuildingDef, BuildingId, ItemDef, ItemId, Recipe, RecipeId, Tech, TechId } from './types.js';

export const GAME_NAME = '星茧';
export const GAME_TITLE = '星茧 Starloom';
export const START_X = 24, START_Y = 18;
export const MAP_W = 384;
export const MAP_H = 192;
export const SAIL_GOAL = 100;
export const DIRS: Readonly<[readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
export const DIR_NAMES: readonly string[] = ['↑', '→', '↓', '←'];
export const BELT_SPEED = 1.5;       // tiles / second
export const BELT_GAP = 0.28;        // min spacing between items on one tile
export const MACHINE_IN_CAP = 24;
export const MACHINE_OUT_CAP = 16;
export const EJECTOR_CAP = 40;
export const WIND_FIELD_DIAMETER = 5; // surface grid cells
export const SAVE_KEY = 'starloom.save.v1';

const batches=Object.entries(processes) as [Product,typeof processes[Product]][];
// The shipped catalog is also the offline fallback and compatibility contract.
export const {items:ITEMS,recipes:RECIPES}=JSON.parse(JSON.stringify(catalog)) as {
  items:Record<ItemId,ItemDef>;recipes:Record<RecipeId,Recipe>
};

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  thermal:{name:'火力发电机',short:'火电',cost:{steel:6,gear:6,coil:4,circuit:3},power:-2400,category:'power',desc:'火力发电 · 额定 2.4 MW',hint:'前后各三口，支持传送带和分拣器串联。'},
  nuclear:{name:'核能发电机',short:'核电',cost:{alloy:8,turbine:2,processor:4,ceramic:6},power:-12000,category:'power',desc:'裂变燃料盒供能，额定 12 MW。',hint:'前后各三口，低负载时减少燃料消耗。'},
  fusionPlant:{name:'恒星聚变发电机',short:'聚变',cost:{containment:4,supercoil:6,alloy:12,radiator:4,processor:6},power:-36000,category:'power',desc:'聚变棒供能，额定 36 MW。',hint:'前后各三口，可通过分拣器串联。'},
  tank:{name:'液体储存箱',short:'液罐',cost:{steel:6,glass:4,circuit:2},power:0,category:'log',desc:'单种流体，最多存储 10,000 份。',hint:'四面直连传送带，支持分拣器串联。'},
  tower:{
    name:'星系物流塔',short:'星系塔',cost:{steel:12,titanium:8,processor:3,motor:4,capacitor:4},power:3000,category:'log',
    desc:'星系内物流 · 3 仓 ×3000 · 运输机 25 · 火箭 6 · 储能 300 MJ',
    hint:'分拣器接驳 · 分仓收发 · 余电充能',
  },
  relay:{
    name:'星际物流塔',short:'星际塔',cost:{alloy:18,hold:2,processor:6,supercoil:4,phase:2},power:12000,category:'log',
    desc:'跨星系物流 · 5 仓 ×10000 · 运输机 50 · 火箭 12 · 储能 1200 MJ',
    hint:'分仓收发 · 跨星系运输消耗曲率芯',
  },
  belt: {
    name: '传送带', short: '传送带', cost: { iron_ingot: 1, gear: 1 }, power: 0, category: 'log',
    desc: '沿箭头方向输送 · 自动转弯',
    hint: '拖动铺设 · 箭头指向下游',
  },
  miner: {
    name: '采矿机', short: '采矿机', cost: { iron_ingot: 8, gear: 4, circuit: 2 }, power: 120, category: 'prod',
    desc: '覆盖固体矿点，每点每 0.9 秒采集 1 份，需要 120 kW 电力。',
    hint: '扇区朝向矿脉，出口向外。',
  },
  well: {
    name:'采油井',short:'油井',cost:{steel:4,gear:4,circuit:4,coil:2},power:180,category:'prod',
    desc:'在一处原油点钻采，满电每分钟 60 份。油藏耗尽后需搬迁。',
    hint:'放在原油点上，正面唯一出口直连地面带。',
  },
  refinery: {
    name:'炼油厂',short:'炼油厂',cost:{steel:8,gear:6,circuit:6,coil:4},power:480,category:'prod',
    desc:'精炼原油联产轻质油与氢。裂解消耗余油，加氢精制消耗余氢。',
    hint:'用分拣器进出料。按配方顺序接两条出料带，任一产物积满都会停机。',
  },
  chemical: {
    name:'化工厂',short:'化工厂',cost:{steel:6,gear:4,circuit:5,coil:3},power:360,category:'prod',
    desc:'生产工程树脂、燃料芯，升级后加工硫酸、碳纤维、石墨烯与碳纳米管。',
    hint:'用分拣器接入油品、水和固体原料，出料经分拣器送上带。',
  },
  separator: {
    name:'气体分离站',short:'分离站',cost:{steel:6,glass:6,coil:6,circuit:6},power:600,category:'prod',
    desc:'电解水补氢，聚变阶段用 III 级分离站富集氘。',
    hint:'用分拣器输送水或氢。电解耗电高，优先消纳炼油副产氢。',
  },
  pump: {
    name:'岸边抽水机',short:'抽水机',cost:{iron_ingot:6,gear:3,circuit:2},power:90,category:'prod',
    desc:'从天然水域持续取水，基础产量每分钟 60 份，耗电 90 kW。',
    hint:'机身在岸上，背面吸水管朝水面，正面接传送带。',
  },
  smelter: {
    name: '电弧熔炉', short: '熔炉', cost: { iron_ingot: 10, gear: 4 }, power: 180, category: 'prod',
    desc: '矿石冶炼 · 锭材加工',
    hint: '额定负载 180 kW · 分拣器进出料',
  },
  assembler: {
    name: '装配机', short: '装配机', cost: { iron_ingot: 12, gear: 6, circuit: 6 }, power: 150, category: 'prod',
    desc: '零件装配 · 电子元件与轨道组件',
    hint: '通过分拣器进料、出料。',
  },
  lab: {
    name: '矩阵研究站', short: '研究站', cost: { iron_ingot: 12, coil: 4, circuit: 4 }, power: 240, category: 'prod',
    desc: '科技矩阵合成 · 奇异凝聚体合成',
    hint: '四面各三口 · 分层合成 · 进料向上溢流',
  },
  pole: {
    name:'电线杆',short:'电线杆',cost:{iron_ingot:2,coil:1},power:0,category:'power',
    desc:'供电直径 6 格 · 连线 15 格',hint:'无源中继 · 不耗电',
  },
  pylon: {
    name:'电磁力杆',short:'电磁杆',cost:{steel:4,coil:6,circuit:2},power:0,category:'power',
    desc:'供电直径 6 格 · 连线 30 格',hint:'远距离无源中继 · 不耗电',
  },
  spaceRelay: {
    name:'空间电磁中继器',short:'空间中继',cost:{steel:10,supercoil:4,processor:3,capacitor:4},power:90,category:'power',
    desc:'供电直径 30 格 · 连线 15 格',hint:'占地 2×2 · 持续耗电 90 kW',
  },
  wind: {
    name: '风力涡轮机', short: '风机', cost: { iron_ingot: 12, gear: 4, coil: 2 }, power: -300, category: 'power',
    desc: `供电直径 ${WIND_FIELD_DIAMETER} 格 · 额定 300 kW`,
    hint: '实际输出 = 额定功率 × 行星风力',
  },
  solar: {
    name: '太阳能板', short: '光伏', cost: { copper_ingot: 8, circuit: 4, glass: 2 }, power: -600, category: 'power',
    desc: '额定 600 kW，发电量随地表受光角度变化。夜间仅保留 4% 漫射光输出。',
    hint: '日照角度影响输出 · 夜间效率 4%',
  },
  storage: {
    name: '小型储存箱', short: '储存箱', cost: { iron_ingot: 6, gear: 2 }, power: 0, category: 'log',
    desc: '每面三个传送带接口，可独立进出料。每层 24 格，可堆叠。',
    hint: '四面三通道 · 下层满仓后向上储存',
  },
  launchpad:{
    name:'轨道发射台',short:'发射台',cost:{alloy:12,processor:4,truss:4,thruster:2},power:1200,category:'dyson',
    desc:'每枚火箭携带 6 块集光板。装填后升空，飞抵恒星轨道才计入工程。',
    hint:'用分拣器送入火箭和集光板，或在图谱从背包装填。',
  },
  exchange:{
    name:'蓄电池交换站',short:'交换站',cost:{steel:6,coil:6,circuit:4,graphite:4},power:1500,category:'power',
    desc:'选择充电或放电。充电效率 90%，放电补足电网缺口，空电池可循环使用。',
    hint:'分拣器进出料 · 放电时模式锁定',
  },
  ejector: {
    name: '电磁弹射器', short: '弹射器', cost: { steel: 12, circuit: 10, gear: 12, glass: 4 }, power: 400, category: 'dyson',
    desc: '太阳帆入轨 · 首层星茧施工',
    hint: '用分拣器送入太阳帆。共需弹射 ' + SAIL_GOAL + ' 枚完成首层。',
  },
};

export const BUILD_ORDER: BuildingId[] = ['belt','miner','pump','well','smelter','assembler','refinery','chemical','separator','lab','wind','pole','pylon','spaceRelay','solar','thermal','nuclear','fusionPlant','tower','relay','tank','storage','exchange','ejector','launchpad'];

export const START_BUILDINGS: BuildingId[] = ['belt', 'miner', 'pump', 'smelter', 'wind', 'pole', 'storage'];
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
  {id:'petroleum',name:'油气精炼',tag:'化工',time:18,cost:{blue_matrix:8,steel:4},
    desc:'从油点采油，每 4 秒将 2 原油炼成 2 轻质油和 1 氢气。余油可在另一台炼油厂裂解成氢和石墨。',
    unlocks:{buildings:['well','refinery'],recipes:['naphtha','cracking']}},
  {id:'sulfur_process',name:'硫回收与酸洗',tag:'化工',time:28,cost:{red_matrix:12,polymer:6},
    desc:'从含硫油品回收硫磺，制成工业硫酸，再配制电子蚀刻液。',unlocks:{recipes:['sulfur','sulfuric','acid']}},
  {id:'separation',name:'电解与分离',tag:'化工',time:24,cost:{red_matrix:10,glass:8},
    desc:'建造气体分离站，电解水补氢。升级后可研究氘富集。',unlocks:{buildings:['separator'],recipes:['hydrogen']}},
  { id: 'energy_matrix', name: '能量矩阵', tag: '研究', time: 24, cost: { blue_matrix: 10 },
    desc: '解锁石墨冶炼与能量矩阵配方。每枚红矩阵需要 2 石墨和 2 氢气。',
    unlocks: { recipes: ['smelt_graphite', 'red_matrix'] } },
  { id: 'structure_matrix', name: '结构矩阵', tag: '研究', time: 28, cost: { blue_matrix: 10, red_matrix: 10 },
    desc: '将钢材和工程树脂合成黄矩阵，解锁玻璃与太阳能板。',
    unlocks: { buildings: ['solar'], recipes: ['smelt_glass', 'yellow_matrix'] } },
  { id: 'silicon', name: '晶格硅', tag: '研究', time: 24, cost: { red_matrix: 10 },
    desc: '解锁晶格硅冶炼。硅来自石矿。', unlocks: { recipes: ['smelt_silicon'] } },
  { id: 'info_matrix', name: '信息矩阵', tag: '研究', time: 32, cost: { yellow_matrix: 12 },
    desc: '解锁信息矩阵配方：逻辑芯片 + 晶格硅。',
    unlocks: { recipes: ['purple_matrix'] } },
  { id: 'dyson_theory', name: '戴森球理论', tag: '星茧', time: 38, cost: { purple_matrix: 14, yellow_matrix: 8 },
    desc: '电磁弹射器 · 太阳帆入轨',
    unlocks: { buildings: ['ejector'], recipes: ['sail'] } },
  { id: 'sail_boost', name: '光子推进', tag: '星茧', time: 28, cost: { purple_matrix: 12, solar_sail: 12 },
    desc: '优化弹射轨道：所有电磁弹射器的弹射速度翻倍。', unlocks: { effect: 'ejector_speed' } },
  // ---- flight progression: free flight from launch; each energy bay upgrade raises the shared speed limit ----
  { id: 'jetpack', name: '矢量加速', tag: '机动', time: 14, cost: { iron_ingot: 24, gear: 8, circuit: 8, coil: 6 },
    desc: '能量舱扩容至 150 MJ，矢量喷口将飞行上限提升至 34 m/s。',
    unlocks: { effect: 'flight_boost' } },
  { id: 'ion_drive', name: '离子推进', tag: '机动', time: 24, cost: { blue_matrix: 10, gear: 12, steel: 8 },
    desc: '离子环流加速起飞响应，速度上限提升到 Lv.2（56 m/s），能量舱扩大至 200 MJ。',
    unlocks: { effect: 'flight_2' } },
  { id: 'solar_wing', name: '光帆翼', tag: '机动', time: 32, cost: { yellow_matrix: 12, purple_matrix: 10, solar_sail: 8 },
    desc: '将星帆的光压化作升力：速度上限提升到 Lv.3（84 m/s），能量舱扩大至 280 MJ。',
    unlocks: { effect: 'flight_3' } },
  ...(Object.keys(stages) as IndustryStage[]).map((id,i):Tech=>({
    id,name:stages[id][0],tag:'深空',time:30+i*10,cost:costs[id],desc:stages[id][1],
    unlocks:{buildings:id==='chemistry'?['chemical']:[],recipes:( {
      chemistry:['polymer','fuel','hydrotreat'],
      precision:['motor','alloy','ceramic','nanotube','radiator'],
      fusion:['deuterium'],
      curvature:['interferometer','exotic','bus'],
      orbital:['truss','membrane'],
    } as Record<IndustryStage,Product[]>)[id]}
  })),
];
TECHS.push(
  { id:'industrial_2',name:'高效工艺',tag:'工业',time:34,cost:{yellow_matrix:16,steel:24,circuit:18,coil:12},
    desc:'解锁 II 级基础设备。设备产能提升 50%，采矿与加工耗电增加；熔炉与装配机需另行解锁对应成品。',unlocks:{effect:'industry_2',recipes:['titanium','diamond']} },
  { id:'industrial_3',name:'奇点制造',tag:'工业',time:48,cost:{purple_matrix:24,processor:12,alloy:16,diamond:12},
    desc:'解锁 III 级基础设备。设备产能提升至 I 级的 2.25 倍，耗电同步增加；熔炉与装配机可用 III 级成品直接替换。',unlocks:{effect:'industry_3'} },
);

const specialtyTechs:Tech[]=[
  {id:'combustion',name:'热能转换',tag:'能源',time:18,cost:{blue_matrix:6,gear:6},desc:'火力发电 · 空炉优先点火，余料顺次转运',unlocks:{buildings:['thermal']}},
  {id:'fluid_storage',name:'密封储液',tag:'物流',time:22,cost:{red_matrix:6,glass:8},desc:'建造液体储存箱，储存石油、氢气和化工流体。',unlocks:{buildings:['tank']}},
  {id:'fission',name:'可控裂变',tag:'能源',time:42,cost:{yellow_matrix:12,processor:4,titanium:8},desc:'提取重核晶粒并封装裂变燃料盒，解锁核能发电。',unlocks:{buildings:['nuclear'],recipes:['isotope','fission_cell','boost_cell']}},
  {id:'stellar_power',name:'恒星聚变发电',tag:'能源',time:56,cost:{purple_matrix:18,containment:4,supercoil:4},desc:'消耗聚变棒驱动大型发电机，额定输出 36 MW。',unlocks:{buildings:['fusionPlant']}},
  {id:'exoskeleton',name:'伺服外骨骼',tag:'工程师',time:18,cost:{iron_ingot:18,gear:8,circuit:6},desc:'为机甲关节增加力矩补偿，步行速度提高到 21 m/s。',unlocks:{effect:'mobility_1'}},
  {id:'mobility_2',name:'惯性补偿',tag:'工程师',time:28,cost:{blue_matrix:12,steel:10,coil:8},desc:'升级机甲姿态控制与转向响应，步行速度提高到 24 m/s。',unlocks:{effect:'mobility_2'}},
  {id:'mobility_3',name:'矢量步态',tag:'工程师',time:38,cost:{yellow_matrix:16,alloy:8,processor:4},desc:'用并行预测控制步态，步行速度提高到 28 m/s。',unlocks:{effect:'mobility_3'}},
  {id:'battery_engineering',name:'便携储能',tag:'能源',time:26,cost:{red_matrix:12,steel:8,circuit:8},desc:'解锁电磁力杆、300 MJ 空电池、充电配方和可输送的满电电池。',unlocks:{buildings:['exchange','pylon'],recipes:['battery_pack','battery_charge','discharge']}},
  {id:'carbon_materials',name:'碳基复材',tag:'材料',time:26,cost:{red_matrix:12,graphite:10,naphtha:6},desc:'解锁碳纤维与石墨烯，为光帆和聚变线圈提供轻质导电材料。',unlocks:{recipes:['carbon','graphene']}},
  {id:'electronics',name:'半导体制程',tag:'电子',time:30,cost:{yellow_matrix:12,silicon:10,circuit:12},desc:'解锁精制晶片与逻辑芯片生产，建立处理器产业链的前置工序。',unlocks:{recipes:['wafer','chip']}},
  {id:'processor_design',name:'并行计算',tag:'电子',time:38,cost:{yellow_matrix:16,wafer:8,circuit:16},desc:'解锁并行处理器和高压电容，支撑机甲、传送和聚变控制系统。',unlocks:{recipes:['processor','capacitor']}},
  {id:'photonics',name:'光子学',tag:'光学',time:32,cost:{yellow_matrix:14,glass:16,polymer:8},desc:'解锁光纤与准直镜，建立深空测量和曲率导航所需的光学链。',unlocks:{recipes:['fiber','optics']}},
  {id:'propulsion',name:'高效电机与喷口',tag:'机动',time:34,cost:{yellow_matrix:16,motor:10,ceramic:8},desc:'解锁涡轮与矢量喷口，制造星系物流塔与行星运输机。',unlocks:{buildings:['tower'],recipes:['turbine','thruster','airframe','drone']}},
  {id:'fusion_reactor',name:'聚变燃料循环',tag:'能源',time:38,cost:{purple_matrix:16,titanium:12,hydrogen:12},desc:'解锁超导线圈、谐振腔和等离子芯，打通聚变能源的燃料与磁体工艺。',unlocks:{recipes:['supercoil','plasma','resonator']}},
  {id:'magnetic_confinement',name:'磁约束工程',tag:'能源',time:44,cost:{purple_matrix:20,supercoil:8,capacitor:6},desc:'解锁磁约束环与空间电磁中继器。高能等离子必须被超导磁场稳定约束，才能进一步制造聚变燃料棒。',unlocks:{buildings:['spaceRelay'],recipes:['containment']}},
  {id:'fusion_propulsion',name:'聚变推进总成',tag:'机动',time:48,cost:{purple_matrix:24,containment:4,thruster:8,alloy:12},desc:'解锁聚变棒与聚变引擎，可组装密封货舱和可复用货运火箭。',unlocks:{recipes:['rod','drive','hold','freighter']}},
  {id:'gravity_optics',name:'引力光学',tag:'深空',time:44,cost:{purple_matrix:18,interferometer:6,processor:8},desc:'将奇异凝聚体、谐振腔和磁约束环装配成引力透镜。',unlocks:{recipes:['lens']}},
  {id:'phase_navigation',name:'相位导航',tag:'深空',time:48,cost:{purple_matrix:20,lens:4,interferometer:6},desc:'解锁相位阵列，测量星际航路中的时空偏移。',unlocks:{recipes:['phase']}},
  {id:'warp_engineering',name:'曲率引擎',tag:'深空',time:54,cost:{purple_matrix:24,phase:6,lens:6,processor:10},desc:'解锁星际物流塔与曲率芯。塔内装入货运火箭、2 枚曲率芯与 1 根聚变棒，在星图勘探系外矿物。',unlocks:{buildings:['relay'],recipes:['warp']}},
  {id:'spacetime_matrix',name:'时空矩阵',tag:'深空',time:58,cost:{purple_matrix:28,lens:8,phase:8},desc:'解锁时空矩阵，为恒星级结构控制提供更高阶研究数据。',unlocks:{recipes:['green_matrix']}},
  {id:'rare_materials',name:'系外材料工程',tag:'恒星工程',time:60,cost:{green_matrix:6,lodestone:12,prism_ore:12},
    desc:'向射电脉冲星的贫瘠岩星寻找天然磁石，向蓝巨星的熔岩或荒漠行星寻找辉光晶矿。两者均需跨星系采运。',unlocks:{recipes:['flux_core','spectral']}},
  {id:'orbital_frame',name:'轨道结构工程',tag:'恒星工程',time:46,cost:{green_matrix:12,alloy:18,carbon:16},desc:'解锁轨道锚和光电薄片，将轻质复材和钛合金转化为可承载的恒星结构。',unlocks:{recipes:['anchor','cell']}},
  {id:'orbital_nodes',name:'恒星控制网',tag:'恒星工程',time:52,cost:{green_matrix:16,anchor:8,containment:8},desc:'解锁控制节点，为分布式轨道结构提供定位与同步。',unlocks:{recipes:['node']}},
  {id:'solar_collection',name:'集光阵列',tag:'能源',time:48,cost:{green_matrix:16,solar_sail:12,fiber:10},desc:'解锁集光板装配，用反射薄膜、桁架和光电薄片构建高效恒星采能单元。',unlocks:{recipes:['panel']}},
  {id:'launch_vehicle',name:'行星际运载器',tag:'恒星工程',time:64,cost:{green_matrix:24,drive:8,rod:12,node:6},desc:'解锁运载火箭。将整流罩、控制节点、聚变引擎和聚变燃料组合为恒星工程载具。',unlocks:{buildings:['launchpad'],recipes:['fairing','rocket']}},
  {id:'logistics_2',name:'高速物流',tag:'建造',time:38,cost:{yellow_matrix:18,steel:20,circuit:16,gear:16},desc:'解锁 II 级传送带与分拣器升级，提升运输速度。',unlocks:{effect:'logistics_2',recipes:['belt_2','sorter_2']}},
  {id:'logistics_3',name:'相位物流',tag:'建造',time:56,cost:{purple_matrix:24,alloy:20,processor:14,warp:4},desc:'解锁 III 级传送带与分拣器升级，以高阶控制和曲率材料降低物流延迟。',unlocks:{effect:'logistics_3',recipes:['belt_3','sorter_3']}},
];
TECHS.push(...specialtyTechs);

TECHS.push(
  {id:'lab_stack',name:'垂直实验室',tag:'研究',time:20,cost:{blue_matrix:8,steel:6},desc:'研究站可叠至四层，原料由下向上补给，各层独立合成。',unlocks:{effect:'lab_stack'}},
  {id:'lab_array',name:'矩阵阵列',tag:'研究',time:38,cost:{yellow_matrix:12,red_matrix:16},desc:'研究站堆叠上限提升至八层。',unlocks:{effect:'lab_array'}},
  {id:'forge_2',name:'感应熔炼',tag:'工业',time:24,cost:{yellow_matrix:6,steel:8},desc:'装配机 I 可制造二级熔炉，熔炼速度提升至 150%。',unlocks:{recipes:['smelter_2']}},
  {id:'forge_3',name:'等离子熔炼',tag:'工业',time:42,cost:{purple_matrix:12,alloy:6},desc:'装配机 II 可制造三级熔炉，熔炼速度提升至 225%。',unlocks:{recipes:['smelter_3']}},
  {id:'automation_2',name:'伺服装配',tag:'工业',time:26,cost:{yellow_matrix:8,circuit:12},desc:'装配机 I 可制造二级装配机，开放精密配方。',unlocks:{recipes:['assembler_2']}},
  {id:'automation_3',name:'并行装配',tag:'工业',time:44,cost:{purple_matrix:14,processor:6},desc:'装配机 II 可制造三级装配机，开放恒星工程配方。',unlocks:{recipes:['assembler_3']}},
);
export const TECH_REQUIRES: Record<TechId, TechId[]> = {
  lab_stack:['matrix_lab'],lab_array:['lab_stack','structure_matrix'],
  forge_2:['industrial_2'],forge_3:['forge_2','industrial_3','automation_2'],
  automation_2:['industrial_2'],automation_3:['automation_2','industrial_3'],
  combustion:['matrix_lab'],fluid_storage:['structure_matrix'],fission:['propulsion','combustion','separation'],stellar_power:['fission','fusion_propulsion'],
  petroleum:['matrix_lab'],sulfur_process:['industrial_2'],separation:['structure_matrix'],
  chemistry:['energy_matrix'],precision:['carbon_materials'],fusion:['industrial_3','ion_drive','separation'],
  curvature:['fusion_propulsion','dyson_theory'],orbital:['spacetime_matrix','dyson_theory'],
  assembly: [], matrix_lab: ['assembly'], energy_matrix: ['petroleum'],
  structure_matrix: ['chemistry'], silicon: ['energy_matrix'],
  info_matrix: ['electronics'], dyson_theory: ['info_matrix'], sail_boost: ['dyson_theory'],
  jetpack: ['assembly','mobility_2'], ion_drive: ['jetpack', 'matrix_lab','propulsion'], solar_wing: ['ion_drive', 'dyson_theory','mobility_3'],
  industrial_2:['structure_matrix'],industrial_3:['processor_design','info_matrix','automation_2','forge_2'],
  exoskeleton:['assembly'],mobility_2:['exoskeleton','energy_matrix'],mobility_3:['mobility_2','precision','processor_design'],
  battery_engineering:['industrial_2'],carbon_materials:['sulfur_process'],
  electronics:['precision','silicon'],processor_design:['electronics'],photonics:['precision','carbon_materials'],propulsion:['processor_design','photonics'],
  fusion_reactor:['fusion'],magnetic_confinement:['fusion_reactor','processor_design'],fusion_propulsion:['magnetic_confinement','propulsion'],
  gravity_optics:['curvature'],phase_navigation:['gravity_optics'],warp_engineering:['phase_navigation'],spacetime_matrix:['warp_engineering'],
  rare_materials:['spacetime_matrix'],orbital_frame:['orbital','rare_materials'],orbital_nodes:['orbital_frame'],solar_collection:['orbital_frame','dyson_theory'],
  launch_vehicle:['orbital_nodes','solar_collection','fusion_propulsion'],
  logistics_2:['structure_matrix','industrial_2'],logistics_3:['logistics_2','orbital','automation_2'],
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
  ...batches.filter(([id,r])=>['chemistry','precision'].includes(r.stage)&&!['naphtha','cracking','hydrotreat','hydrogen','polymer','fuel','battery_charge','discharge'].includes(id)).map(([id])=>[id,2]),
  ...batches.filter(([,r])=>['fusion','curvature','orbital'].includes(r.stage)).map(([id])=>[id,3]),
]) as Partial<Record<RecipeId,2|3>>;

export const FLIGHT_TIERS = [
  {speed:28, cruise:22, capacity:120, peak:1, label:'基础巡航', tech:null},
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

  { id: 'solar_sail', name: '太阳帆', time: 3.2, in: RECIPES.sail.in, out: 1, need: ['dyson_theory'] },
];

import {registerEquipment} from './fabrication';
registerEquipment(BUILDINGS,ITEMS,RECIPES,TECHS,INDUSTRY_RECIPE_TIER);
export const RECIPE_BY_BUILDING: Partial<Record<BuildingId,RecipeId[]>> = {};
for(const id of Object.keys(RECIPES) as RecipeId[]){
  (RECIPE_BY_BUILDING[RECIPES[id].building]??=[]).push(id);
}
