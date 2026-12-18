// One batch produces one unit. Input IDs are checked against ItemId by data.ts.
export const materials = {
  titanium_ore:['钛矿','#c6b8fd'], oil:['原油','#ab88de'], water:['水','#65d6fa'],
  hydrogen:['氢','#a1e5ec'], deuterium:['氘','#80acff'],
} as const;

export const stages = {
  chemistry: ['流体化工','硅晶与能量矩阵开启油水分离、金属提纯与燃料加工。'],
  precision: ['精密工业','合成钛合金、运算芯片与光学元件，组装深空探测设备。'],
  fusion: ['聚变动力','解锁氘分离，为聚变燃料提供原料。'],
  curvature: ['曲率航行','解锁干涉仪、奇异凝聚体和星载总线。跨星系往返需另造曲率芯。'],
  orbital: ['恒星工程','制造桁架与反射薄膜，开启外壳建设。'],
} as const;
type Stage=keyof typeof stages;
function batch(stage:Stage,name:string,time:number,input:Record<string,number>,building:'assembler'|'smelter'|'lab'='assembler'){
  return {stage,name,time,in:input,building};
}
export const processes={
  nanotube:batch('precision','碳纳米管',4,{"carbon":2,"titanium":1}),
  radiator:batch('precision','散热翼',4,{"ceramic":1,"copper_ingot":2,"carbon":1}),
  resonator:batch('fusion','谐振腔',6,{"optics":1,"supercoil":1,"ceramic":1}),
  bus:batch('curvature','星载总线',5,{"processor":1,"fiber":2,"capacitor":1}),
  cell:batch('orbital','光电薄片',4,{"wafer":1,"fiber":1,"glass":2}),
  fairing:batch('orbital','整流罩',7,{"nanotube":2,"alloy":1,"radiator":1}),
  titanium:batch('chemistry','钛锭',3,{titanium_ore:2},'smelter'),
  naphtha:batch('chemistry','轻质油',3,{oil:2},'smelter'),
  carbon:batch('chemistry','碳纤维',4,{graphite:2,naphtha:1}),
  polymer:batch('chemistry','工程树脂',3,{naphtha:1,coal:1}),
  fuel:batch('chemistry','燃料芯',4,{naphtha:2,graphite:1}),
  battery_pack:batch('chemistry','蓄电池（空）',4,{iron_ingot:2,copper_ingot:1,graphite:1}),
  // Charging is deliberately a recipe so it can run in an assembler and be
  // balanced by the same tier and power model as every other production line.
  battery_charge:batch('chemistry','蓄电池（满）',1,{battery_pack:1},'assembler'),
  hydrogen:batch('chemistry','氢',2,{water:2},'smelter'),
  acid:batch('chemistry','蚀刻液',3,{water:1,stone:2,naphtha:1}),
  diamond:batch('chemistry','金刚石',5,{graphite:2},'smelter'),
  motor:batch('chemistry','电机',3,{gear:2,coil:1,iron_ingot:1}),
  alloy:batch('precision','钛合金',4,{titanium:2,steel:1,acid:1},'smelter'),
  ceramic:batch('precision','隔热陶瓷',3,{stone:3,carbon:1},'smelter'),
  wafer:batch('precision','精制晶片',3,{silicon:2,acid:1}),
  chip:batch('precision','逻辑芯片',4,{wafer:1,circuit:2,copper_ingot:1}),
  processor:batch('precision','并行处理器',5,{chip:2,polymer:1}),
  fiber:batch('precision','光纤',2,{glass:2,polymer:1}),
  optics:batch('precision','准直镜',4,{glass:2,diamond:1}),
  turbine:batch('precision','涡轮',4,{motor:2,steel:1}),
  capacitor:batch('precision','高压电容',3,{graphite:1,copper_ingot:2,polymer:1}),
  thruster:batch('precision','矢量喷口',5,{turbine:1,titanium:2,ceramic:1}),
  deuterium:batch('fusion','氘',4,{hydrogen:3},'smelter'),
  supercoil:batch('fusion','超导线圈',5,{coil:2,titanium:1,carbon:1}),
  containment:batch('fusion','磁约束环',6,{supercoil:2,capacitor:1}),
  rod:batch('fusion','聚变棒',6,{deuterium:2,alloy:1,containment:1}),
  plasma:batch('fusion','等离子芯',4,{hydrogen:2,capacitor:1}),
  drive:batch('fusion','聚变引擎',8,{"thruster":1,"plasma":2,"containment":1,"radiator":1}),
  interferometer:batch('curvature','干涉仪',5,{fiber:2,optics:1,processor:1}),
  exotic:batch('curvature','奇异凝聚体',6,{plasma:2,diamond:1,supercoil:1},'lab'),
  lens:batch('curvature','引力透镜',8,{"exotic":1,"resonator":1,"containment":1}),
  warp:batch('curvature','曲率芯',10,{"lens":1,"phase":1,"processor":1}),
  phase:batch('curvature','相位阵列',6,{interferometer:1,chip:2}),
  green_matrix:batch('curvature','时空矩阵',8,{lens:1,phase:1},'lab'),
  truss:batch('orbital','碳钛桁架',4,{"nanotube":2,"alloy":1}),
  anchor:batch('orbital','轨道锚',5,{truss:2,containment:1}),
  node:batch('orbital','控制节点',6,{"anchor":1,"phase":1,"bus":1}),
  membrane:batch('orbital','反射薄膜',3,{solar_sail:2,fiber:1}),
  panel:batch('orbital','集光板',6,{"membrane":1,"truss":1,"cell":2}),
  rocket:batch('orbital','运载火箭',10,{"node":1,"drive":1,"rod":2,"fairing":1}),
};
export type Product=keyof typeof processes;
export type ExtraItem=Product|keyof typeof materials;
export type IndustryStage=Stage;
export const tones={chemistry:'#81d6cc',precision:'#7ab6ff',fusion:'#ffaa70',curvature:'#bda2ff',orbital:'#ffda91'};
