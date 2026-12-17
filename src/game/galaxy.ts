import { initialStock } from './deposits';
import type { ItemId } from './types.js';

export type StarType = 'yellow' | 'red' | 'blue_giant' | 'radio' | 'black_hole';
export type PlanetType = 'starter' | 'lava' | 'gas_giant' | 'ocean' | 'desert' | 'forest' | 'ice' | 'barren';
export type GalaxySize = 'compact' | 'standard' | 'vast';
export type EcologyMode = 'varied' | 'frontier' | 'abundant';

export interface WorldSettings {
  galaxySize: GalaxySize;
  resourceMultiplier: number;
  ecology: EcologyMode;
}

export interface PlanetSeed {
  id: string;
  name: string;
  type: PlanetType;
  orbit: number;
  radius: number;
  hasLife: boolean;
  water: number;
  ecology: string;
  resources: Partial<Record<ItemId | 'water', number>>;
}

export interface StarSystem {
  id: string;
  name: string;
  starType: StarType;
  position: { x: number; y: number; z: number };
  planets: PlanetSeed[];
}

export interface Galaxy {
  seed: number;
  systems: StarSystem[];
  blackHoleId: string;
  homeSystemId: string;
}

const SIZE_COUNT: Record<GalaxySize, number> = { compact: 5, standard: 8, vast: 12 };
const STAR_NAMES = ['曙光', '天琴', '远潮', '澄海', '苍穹', '织女', '长夜', '静默', '鲸落', '北冕', '辰砂', '回声'];
const ECOLOGIES: Record<EcologyMode, string[]> = {
  varied: ['温带森林', '荧光菌原', '风蚀草海', '冰下海洋', '赤道湿地'],
  frontier: ['稀薄苔原', '盐碱荒漠', '冷杉台地', '碎石冻土', '浅海岸线'],
  abundant: ['巨木雨林', '浮藻海湾', '温暖草甸', '珊瑚浅海', '高原湖群'],
};

function hash(seed: number, index: number): number {
  let x = (Math.imul(seed | 0, 0x45d9f3b) + Math.imul(index + 1, 0x27d4eb2d)) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

function pick<T>(list: readonly T[], seed: number, index: number): T { return list[Math.floor(hash(seed, index) * list.length) % list.length]; }
function num(seed: number, index: number, min: number, max: number): number { return min + hash(seed, index) * (max - min); }

function resources(seed: number, index: number, settings: WorldSettings, type: PlanetType): Partial<Record<ItemId | 'water', number>> {
  const factor = settings.resourceMultiplier;
  if(type==='starter') return initialStock(seed,factor);
  const profile:Record<Exclude<PlanetType,'starter'>,PlanetSeed['resources']>={
    ocean:{water:10000,coal:4200}, gas_giant:{hydrogen:90000,deuterium:16000},
    lava:{titanium_ore:48000,iron_ore:72000,stone:18000,copper_ore:35000},
    barren:{stone:75000,titanium_ore:33000,iron_ore:16000},
    ice:{water:55000,deuterium:5000,stone:9000},
    forest:{oil:38000,water:34000,coal:22000,copper_ore:18000,iron_ore:12000},
    desert:{stone:30000,copper_ore:56000,titanium_ore:12000,oil:18000},
  };
  return Object.fromEntries(Object.entries(profile[type]).map(([id,n],i)=>
    [id,Math.round(n*factor*(type==='ocean'&&id==='water'?1:num(seed,index+200+i,.72,1.28)))]));
}

function planet(seed: number, systemIndex: number, planetIndex: number, type: PlanetType, settings: WorldSettings, name: string): PlanetSeed {
  const index = systemIndex * 31 + planetIndex * 7 + 3;
  const life = type === 'starter' || type === 'forest' || (type === 'ocean' && hash(seed, index) > 0.35);
  const ecology = type==='ocean' ? (life?'浮藻深海':'无生物海洋') :
    type==='starter'?pick({varied:['温带森林','风蚀草海','赤道湿地'],abundant:['巨木雨林','高原湖群'],frontier:['冷杉台地','稀薄苔原']}[settings.ecology],seed,index+5):
    type==='forest'?pick(ECOLOGIES[settings.ecology],seed,index+5):
    ({lava:'玄武岩熔流',gas_giant:'氢氦风暴',ice:'冰封裂谷',desert:'风蚀沙丘',barren:'陨坑岩原'})[type];
  return {
    id: `s${systemIndex}-p${planetIndex}`,
    name,
    type,
    orbit: planetIndex + 1,
    radius: Math.round(num(seed, index, 0.72, 1.28) * 100) / 100,
    hasLife: life,
    water: type==='ocean'?1:type==='starter'?({varied:.32,abundant:.46,frontier:.17})[settings.ecology]:type==='forest'?.56:0,
    ecology,
    resources: resources(seed, index, settings, type),
  };
}

// Equal-area directions around home. Choose a well-separated direction from
// seeded candidates so small worlds also have depth, without a preferred axis.
function systemPosition(seed: number, index: number, radius: number, systems: StarSystem[]) {
  let best = { x: 0, y: 0, z: 0 }, clearance = -1;
  for (let attempt = 0; attempt < 24; attempt++) {
    const key = 1000 + index * 64 + attempt * 2;
    const y = num(seed, key, -1, 1);
    const azimuth = hash(seed, key + 1) * 2 * Math.PI;
    const horizontal = Math.sqrt(1 - y * y);
    const x = horizontal * Math.cos(azimuth), z = horizontal * Math.sin(azimuth);
    let nearest = 2;
    for (const { position: p } of systems) {
      const length = Math.hypot(p.x, p.y, p.z);
      if (!length) continue;
      nearest = Math.min(nearest, 1 - (x*p.x + y*p.y + z*p.z) / length);
    }
    if (nearest > clearance) {
      clearance = nearest;
      best = { x: Math.round(x * radius), y: Math.round(y * radius), z: Math.round(z * radius) };
    }
  }
  return best;
}

/** Generate the galaxy map without touching the simulation or browser state. */
export function generateGalaxy(seed = 20261216, settings: Partial<WorldSettings> = {}): Galaxy {
  const world: WorldSettings = {
    galaxySize: settings.galaxySize ?? 'standard',
    resourceMultiplier: Number.isFinite(settings.resourceMultiplier) ? Math.max(0.5, Math.min(3, settings.resourceMultiplier!)) : 1,
    ecology: settings.ecology ?? 'varied',
  };
  const count = SIZE_COUNT[world.galaxySize];
  const systems: StarSystem[] = [];
  const home: StarSystem = {
    id: 'home', name: '启明星系', starType: 'yellow', position: { x: 0, y: 0, z: 0 }, planets: [
      planet(seed, 0, 0, 'starter', world, '启明'),
      planet(seed, 0, 1, 'lava', world, '烬海'),
      planet(seed, 0, 2, 'gas_giant', world, '穹气'),
    ],
  };
  systems.push(home);
  for (let i = 1; i < count - 1; i++) {
    const type = pick<StarType>(['yellow', 'red', 'blue_giant', 'radio'], seed, i * 13);
    const planetTypes: PlanetType[] = ['forest', 'desert', 'ice', 'barren', 'ocean'];
    const n = 2 + Math.floor(hash(seed, i * 17) * 4);
    const planets = Array.from({ length: n }, (_, p) => {
      const pt = i===1 && p===0 ? 'forest' : pick(planetTypes, seed, i * 37 + p);
      return planet(seed, i, p, pt, world, `${STAR_NAMES[i % STAR_NAMES.length]}-${p + 1}`);
    });
    systems.push({
      id: `system-${i}`, name: `${STAR_NAMES[i % STAR_NAMES.length]}星系`, starType: type,
      position: systemPosition(seed, i, num(seed, 800 + i, 680, 1520), systems),
      planets,
    });
  }
  const far = 1800 + Math.floor(hash(seed, 901) * 650);
  systems.push({ id: 'black-hole', name: '深渊边界', starType: 'black_hole', position: systemPosition(seed, count - 1, far, systems), planets: [] });
  return { seed, systems, blackHoleId: 'black-hole', homeSystemId: 'home' };
}

