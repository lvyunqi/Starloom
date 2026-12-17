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
  if (type === 'ocean') return { coal: Math.round(num(seed, index + 1, 500, 1500) * factor), water: 10000 };
  if (type === 'gas_giant') return { water: 0 };
  const base: ItemId[] = ['iron_ore', 'copper_ore', 'coal', 'stone'];
  const out: Partial<Record<ItemId | 'water', number>> = {};
  for (let i = 0; i < base.length; i++) out[base[i]] = Math.round(num(seed, index + 10 + i, 180, 820) * factor);
  if (type === 'starter' || type === 'forest') out.water = Math.round(num(seed, index + 30, 1200, 5200));
  return out;
}

function planet(seed: number, systemIndex: number, planetIndex: number, type: PlanetType, settings: WorldSettings, name: string): PlanetSeed {
  const index = systemIndex * 31 + planetIndex * 7 + 3;
  const life = type === 'starter' || type === 'forest' || (type === 'ocean' && hash(seed, index) > 0.35);
  const ecology = life ? pick(ECOLOGIES[settings.ecology], seed, index + 5) : '无生态记录';
  return {
    id: `s${systemIndex}-p${planetIndex}`,
    name,
    type,
    orbit: planetIndex + 1,
    radius: Math.round(num(seed, index, 0.72, 1.28) * 100) / 100,
    hasLife: life,
    water: type === 'ocean' ? 1 : Math.round(num(seed, index + 1, 0.05, life ? 0.92 : 0.22) * 100) / 100,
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
      const pt = pick(planetTypes, seed, i * 37 + p);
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

