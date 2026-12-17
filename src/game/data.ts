import {materials,processes,stages,tones,type IndustryStage,type Product,type ExtraItem} from './industry';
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
const extras=Object.fromEntries([
  ...Object.entries(materials).map(([id,[name,color]])=>[id,{name,color,kind:'ore',desc:'行星资源'}]),
  ...batches.map(([id,r])=>[id,{name:r.name,color:tones[r.stage],kind:id==='battery_pack'||id==='battery_charge'?'battery':id==='green_matrix'?'matrix':r.building==='smelter'?'ingot':'part',desc:stages[r.stage][0]}])
]) as Record<ExtraItem,ItemDef>;

export const ITEMS: Record<ItemId, ItemDef> = {
  ...extras,
  iron_ore:     { name: '铁矿',     color: '#9db1c5', kind: 'ore',    desc: '灰蓝色的金属矿，冶炼成铁锭。' },
  copper_ore:   { name: '铜矿',     color: '#dd8a4f', kind: 'ore',    desc: '温润的橙色金属矿，熔炼成铜锭。' },
  coal:         { name: '煤',       color: '#6e7a8f', kind: 'ore',    desc: '黑色的沉积矿，烧成石墨。' },
  stone:        { name: '石矿',     color: '#b1a894', kind: 'ore',    desc: '硅酸盐岩石，可冶炼玻璃与晶格硅。' },
  iron_ingot:   { name: '铁锭',     color: '#cdd9e5', kind: 'ingot',  desc: '最基础的工业原料。' },
  copper_ingot: { name: '铜锭',     color: '#f4a05c', kind: 'ingot',  desc: '导电性很好的金属锭。' },
  magnet:       { name: '磁铁',     color: '#ec6b6b', kind: 'ingot',  desc: '用铁矿烧出的磁性材料。' },
  steel:        { name: '钢材',     color: '#8ba1b8', kind: 'ingot',  desc: '坚固的结构材料。' },
  graphite:     { name: '石墨',     color: '#99a2b2', kind: 'ingot',  desc: '高纯度的碳，用来制造能量矩阵。' },
  silicon:      { name: '晶格硅',   color: '#63d4e7', kind: 'ingot',  desc: '半导体与信息矩阵的原料。' },
  glass:        { name: '玻璃',     color: '#c4ebf4', kind: 'part',   desc: '透明材料，太阳帆与太阳能板都用得上。' },
  gear:         { name: '齿轮',     color: '#e7c36d', kind: 'part',   desc: '机械传动的核心零件。' },
  coil:         { name: '磁线圈',   color: '#ffb95c', kind: 'part',   desc: '电磁矩阵的基础零件。' },
  circuit:      { name: '电路板',   color: '#5ad092', kind: 'part',   desc: '几乎所有设备都离不开它。' },
  solar_sail:   { name: '太阳帆',   color: '#ffedac', kind: 'sail',   desc: '薄如蝉翼的镜面帆，会被弹射到轨道上吸收星光。' },
  blue_matrix:  { name: '电磁矩阵', color: '#4ea8ff', kind: 'matrix', desc: '蓝色的科技矩阵。' },
  red_matrix:   { name: '能量矩阵', color: '#ff6077', kind: 'matrix', desc: '红色的科技矩阵。' },
  yellow_matrix:{ name: '结构矩阵', color: '#ffd34d', kind: 'matrix', desc: '黄色的科技矩阵。' },
  purple_matrix:{ name: '信息矩阵', color: '#c68bff', kind: 'matrix', desc: '紫色的科技矩阵。' },
};

export const RECIPES: Record<RecipeId, Recipe> = {
  smelt_iron:    { name: '铁锭', building: 'smelter', time: 2.0, in: { iron_ore: 1 }, out: { iron_ingot: 1 } },
  smelt_copper:  { name: '铜锭', building: 'smelter', time: 2.0, in: { copper_ore: 1 }, out: { copper_ingot: 1 } },
  smelt_magnet:  { name: '磁铁', building: 'smelter', time: 2.4, in: { iron_ore: 2 }, out: { magnet: 1 } },
  smelt_steel:   { name: '钢材', building: 'smelter', time: 3.0, in: { iron_ingot: 3 }, out: { steel: 1 } },
  smelt_graphite:{ name: '石墨', building: 'smelter', time: 2.4, in: { coal: 2 }, out: { graphite: 1 } },
  smelt_silicon: { name: '晶格硅', building: 'smelter', time: 3.0, in: { stone: 2 }, out: { silicon: 1 } },
  smelt_glass:   { name: '玻璃', building: 'smelter', time: 2.6, in: { stone: 2 }, out: { glass: 1 } },
  gear:          { name: '齿轮', building: 'assembler', time: 1.5, in: { iron_ingot: 1 }, out: { gear: 1 } },
  coil:          { name: '磁线圈', building: 'assembler', time: 2.0, in: { magnet: 2, copper_ingot: 2 }, out: { coil: 1 } },
  circuit:       { name: '电路板', building: 'assembler', time: 2.0, in: { iron_ingot: 2, copper_ingot: 1 }, out: { circuit: 1 } },
  sail:          { name: '太阳帆', building: 'assembler', time: 3.2, in: { circuit: 1, steel: 1, glass: 1 }, out: { solar_sail: 1 } },
  blue_matrix:   { name: '电磁矩阵', building: 'lab', time: 2.4, in: { coil: 1, circuit: 1 }, out: { blue_matrix: 1 } },
  red_matrix:    { name: '能量矩阵', building: 'lab', time: 2.8, in: { graphite: 2, magnet: 1 }, out: { red_matrix: 1 } },
  yellow_matrix: { name: '结构矩阵', building: 'lab', time: 3.0, in: { gear: 2, steel: 1 }, out: { yellow_matrix: 1 } },
  purple_matrix: { name: '信息矩阵', building: 'lab', time: 3.2, in: { circuit: 2, silicon: 1 }, out: { purple_matrix: 1 } },
  ...batches.reduce((out,[id,r])=>{out[id]={...r,out:{[id]:1}};return out;},{} as Record<Product,Recipe>),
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
    desc: '覆盖矿点或流体井，每点每 0.9 秒采集 1 份，需要 120 kW 电力。',
    hint: '扇区朝向矿脉，出口向外。',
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

export const BUILD_ORDER: BuildingId[] = ['belt', 'miner', 'smelter', 'assembler', 'lab', 'wind', 'solar', 'depot', 'storage', 'ejector'];

export const START_BUILDINGS: BuildingId[] = ['depot', 'belt', 'miner', 'smelter', 'wind', 'storage'];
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
  // ---- flight progression: speed cap grows with each tier ----
  { id: 'jetpack', name: '喷气背包', tag: '机动', time: 14, cost: { iron_ingot: 24, gear: 8, circuit: 8, coil: 6 },
    desc: '背包装上矢量喷口：点「飞行」升空越过矿脉与建筑。飞行速度上限 Lv.1（34 m/s）。',
    unlocks: { effect: 'flight_1' } },
  { id: 'ion_drive', name: '离子推进', tag: '机动', time: 24, cost: { blue_matrix: 10, gear: 12, steel: 8 },
    desc: '离子环流加速起飞响应，飞行速度上限提升到 Lv.2（56 m/s）。',
    unlocks: { effect: 'flight_2' } },
  { id: 'solar_wing', name: '光帆翼', tag: '机动', time: 32, cost: { yellow_matrix: 12, purple_matrix: 10, solar_sail: 8 },
    desc: '将星帆的光压化作升力：飞行速度上限提升到 Lv.3（84 m/s）。',
    unlocks: { effect: 'flight_3' } },
  ...(Object.keys(stages) as IndustryStage[]).map((id,i)=>({
    id,name:stages[id][0],tag:'深空',time:30+i*10,cost:costs[id],desc:stages[id][1],
    unlocks:{recipes:batches.filter(([,r])=>r.stage===id).map(([k])=>k)}
  })),
];
TECHS.push(
  { id:'industrial_2',name:'高效工艺',tag:'工业',time:34,cost:{yellow_matrix:16,steel:24,circuit:18,coil:12},
    desc:'解锁 II 级基础设备。设备产能提升 50%，采矿与加工耗电增加；升级消耗钢材、电路板和磁线圈。',unlocks:{effect:'industry_2'} },
  { id:'industrial_3',name:'奇点制造',tag:'工业',time:48,cost:{purple_matrix:24,processor:12,alloy:16,diamond:12},
    desc:'解锁 III 级基础设备。设备产能提升至 I 级的 2.25 倍，耗电同步增加；升级需要高阶合金、处理器和金刚石。',unlocks:{effect:'industry_3'} },
);

export const TECH_REQUIRES: Record<TechId, TechId[]> = {
  chemistry:['silicon'],precision:['chemistry','structure_matrix'],fusion:['precision','info_matrix','ion_drive'],
  curvature:['fusion'],orbital:['curvature','dyson_theory'],
  assembly: [], matrix_lab: ['assembly'], energy_matrix: ['matrix_lab'],
  structure_matrix: ['energy_matrix'], silicon: ['energy_matrix'],
  info_matrix: ['structure_matrix', 'silicon'], dyson_theory: ['info_matrix'], sail_boost: ['dyson_theory'],
  jetpack: ['assembly'], ion_drive: ['jetpack', 'matrix_lab'], solar_wing: ['ion_drive', 'structure_matrix'],
  industrial_2:['structure_matrix','info_matrix'],industrial_3:['industrial_2','fusion'],
};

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

/** Flight speed tiers unlocked by the three mobility techs (world units/s). Tier 0 = on foot only. */
export const FLIGHT_TIERS: { speed: number; label: string; tech: TechId }[] = [
  { speed: 0, label: '步行', tech: 'jetpack' },
  { speed: 34, label: 'Lv.1 喷气背包', tech: 'jetpack' },
  { speed: 56, label: 'Lv.2 离子推进', tech: 'ion_drive' },
  { speed: 84, label: 'Lv.3 光帆翼', tech: 'solar_wing' },
];
export const WALK_SPEED = 19;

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
  ...batches.map(([id,r])=>({id,name:r.name,time:r.time,in:r.in,out:1,need:[r.stage]})),
];

export const RECIPE_BY_BUILDING: Partial<Record<'smelter' | 'assembler' | 'lab', RecipeId[]>> = {
  smelter: ['smelt_iron', 'smelt_copper', 'smelt_magnet', 'smelt_steel', 'smelt_graphite', 'smelt_silicon', 'smelt_glass'],
  assembler: ['gear', 'coil', 'circuit', 'sail'],
  lab: ['blue_matrix', 'red_matrix', 'yellow_matrix', 'purple_matrix'],
};

for(const [id,r] of batches) RECIPE_BY_BUILDING[r.building]!.push(id);
