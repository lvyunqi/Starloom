import catalog from '../../resources/catalog.json';
export const materials = {
  lodestone:['天然磁石','#c287fb'],prism_ore:['辉光晶矿','#8aebff'],
  titanium_ore:['钛矿','#c6b8fd'], oil:['原油','#ab88de'], water:['水','#65d6fa'],
  hydrogen:['氢','#a1e5ec'], deuterium:['氘','#80acff'],
} as const;

export const stages = {
  chemistry: ['流体化工','建造化工厂，将轻质油加工成树脂和燃料芯。炼油厂可加氢精制消耗余氢。'],
  precision: ['精密工业','合成钛合金、运算芯片与光学元件，组装深空探测设备。'],
  fusion: ['聚变动力','解锁氘分离，为聚变燃料提供原料。'],
  curvature: ['曲率航行','解锁干涉仪、奇异凝聚体和星载总线。跨星系往返需另造曲率芯。'],
  orbital: ['恒星工程','制造桁架与反射薄膜，开启外壳建设。'],
} as const;
type Stage=keyof typeof stages;
// Derive the industrial product list from the shipped recipes. Alternate
// routes are recipe IDs only, not inventory items.
type Catalog=typeof catalog.recipes;
export type Product={[K in keyof Catalog]:Catalog[K] extends {stage:string}?K:never}[keyof Catalog];
export type ExtraItem=Extract<Product,keyof typeof catalog.items>|keyof typeof materials;
export const processes=Object.fromEntries(Object.entries(catalog.recipes)
  .flatMap(([id,r])=>'stage' in r?[[id,{stage:r.stage as Stage}]]:[])) as Record<Product,{stage:Stage}>;
export type IndustryStage=Stage;
export const tones={chemistry:'#81d6cc',precision:'#7ab6ff',fusion:'#ffaa70',curvature:'#bda2ff',orbital:'#ffda91'};
