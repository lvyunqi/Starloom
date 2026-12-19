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
  /** Seeded semi-major orbit in AU. `orbit` remains the display/order index. */
  orbitAU?: number;
  radius: number;
  hasLife: boolean;
  water: number;
  ecology: string;
  resources: Partial<Record<ItemId | 'water', number>>;
  /** Seeded presentation and rotation details. Older saves may omit these. */
  phase?: number;
  axialTilt?: number;
  rotationHours?: number;
  /** Planet-wide rated surface wind as a percentage, capped at 200. */
  windPercent?:number;
}

export interface StarSystem {
  id: string;
  name: string;
  starType: StarType;
  position: { x: number; y: number; z: number };
  /** Persisted three-dimensional position in astronomical units. */
  positionAU?: { x: number; y: number; z: number };
  /** Stellar properties used for scale-aware planet generation and map UI. */
  starMass?: number;
  starRadius?: number;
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

const STAR_PROFILE: Record<StarType, { mass: [number, number]; radius: [number, number] }> = {
  yellow: { mass: [0.82, 1.18], radius: [0.82, 1.22] },
  red: { mass: [0.12, 0.62], radius: [0.16, 0.72] },
  blue_giant: { mass: [7, 24], radius: [3.5, 9] },
  radio: { mass: [1.2, 2.1], radius: [11/696340, 14/696340] },
  black_hole: { mass: [8, 32], radius: [0.01, 0.08] },
};

export function hasWater(p:PlanetSeed) {
  return ['starter','forest','ocean','ice'].includes(p.type);
}

function resources(seed: number, index: number, settings: WorldSettings, type: PlanetType): Partial<Record<ItemId | 'water', number>> {
  const factor = settings.resourceMultiplier;
  if(type==='starter') return initialStock(seed,factor);
  const profile:Record<Exclude<PlanetType,'starter'>,PlanetSeed['resources']>={
    ocean:{coal:4200}, gas_giant:{hydrogen:90000,deuterium:16000},
    lava:{titanium_ore:48000,iron_ore:72000,stone:18000,copper_ore:35000},
    barren:{stone:75000,titanium_ore:33000,iron_ore:16000},
    ice:{deuterium:5000,stone:9000},
    forest:{oil:38000,coal:22000,copper_ore:18000,iron_ore:12000},
    desert:{stone:30000,copper_ore:56000,titanium_ore:12000,oil:18000},
  };
  return Object.fromEntries(Object.entries(profile[type]).map(([id,n],i)=>
    [id,Math.round(n*factor*num(seed,index+200+i,.72,1.28))]));
}

function planet(seed: number, systemIndex: number, planetIndex: number, type: PlanetType, settings: WorldSettings, name: string): PlanetSeed {
  const index = systemIndex * 31 + planetIndex * 7 + 3;
  const life = type === 'starter' || type === 'forest' || (type === 'ocean' && hash(seed, index) > 0.35);
  const ecology = type==='ocean' ? (life?'浮藻深海':'无生物海洋') :
    type==='starter'?pick({varied:['温带森林','风蚀草海','赤道湿地'],abundant:['巨木雨林','高原湖群'],frontier:['冷杉台地','稀薄苔原']}[settings.ecology],seed,index+5):
    type==='forest'?pick(ECOLOGIES[settings.ecology],seed,index+5):
    ({lava:'玄武岩熔流',gas_giant:'氢氦风暴',ice:'冰封裂谷',desert:'风蚀沙丘',barren:'陨坑岩原'})[type];
  const radiusRange: Record<PlanetType, [number, number]> = {
    // The home system is authored below, while remote systems use these
    // seeded ranges to keep gas worlds visibly larger than rocky worlds.
    starter: [1.25, 1.70], lava: [.72, 1.14], gas_giant: [4.2, 8.6], ocean: [.9, 1.45],
    desert: [.72, 1.28], forest: [.92, 1.5], ice: [.68, 1.2], barren: [.55, 1.1],
  };
  const [rMin,rMax]=radiusRange[type];
  const radius=Math.round(num(seed,index,rMin,rMax)*100)/100;
  const [windMin,windMax]=type==='starter'?[70,70]:
    type==='barren'||type==='ice'?[105,190]:
    type==='desert'?[80,155]:
    type==='lava'?[70,145]:
    type==='gas_giant'?[55,130]:[35,115];
  const windPercent=Math.round(Math.min(200,Math.max(20,num(seed,index+151,windMin,windMax))));
  const tidal = type==='lava';
  return {
    id: `s${systemIndex}-p${planetIndex}`,
    name,
    type,
    orbit: planetIndex + 1,
    orbitAU: type==='gas_giant' ? Math.round(num(seed,index+91,5.2,14.5)*100)/100 : Math.round(num(seed,index+91,.45,3.8)*100)/100,
    radius,
    phase: Math.round(num(seed,index+121,-Math.PI,Math.PI)*1000)/1000,
    axialTilt: tidal ? 0 : Math.round(num(seed,index+131,.05,.42)*1000)/1000,
    rotationHours: tidal ? undefined : Math.round(num(seed,index+141,type==='gas_giant'?8:18,type==='gas_giant'?15:type==='starter'?29:42)*100)/100,
    windPercent,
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
    resourceMultiplier: Number.isFinite(settings.resourceMultiplier) ? Math.max(0.25, Math.min(3, settings.resourceMultiplier!)) : 1,
    ecology: settings.ecology ?? 'varied',
  };
  const count = SIZE_COUNT[world.galaxySize];
  const systems: StarSystem[] = [];
  const home: StarSystem = {
    id: 'home', name: '启明星系', starType: 'yellow', position: { x: 0, y: 0, z: 0 },
    positionAU: { x: 0, y: 0, z: 0 },
    starMass: Math.round(num(seed, 501, .86, 1.16)*100)/100,
    starRadius: Math.round(num(seed, 502, .86, 1.2)*100)/100, planets: [
      planet(seed, 0, 0, 'starter', world, '启明'),
      planet(seed, 0, 1, 'lava', world, '烬海'),
      planet(seed, 0, 2, 'gas_giant', world, '穹气'),
      planet(seed, 0, 3, 'ice', world, '霜冥'),
    ],
  };
  // The home topology is stable. Each seed gets a distinct, still plausible
  // orbital architecture rather than imperceptible jitter around fixed radii.
  const homeOrbits=[1,.42,5.2,12.8];
  home.planets.forEach((p,i)=>{p.orbitAU=Math.round(homeOrbits[i]*num(seed,520+i,.82,1.18)*100)/100;});
  systems.push(home);
  const auScale=100;
  // Reserve two different destinations, even in a five-system galaxy.
  // Keep the first neighbouring system hospitable for water and fuel runs.
  const targets=Array.from({length:count-3},(_,i)=>i+2).sort((a,b)=>hash(seed,a+8200)-hash(seed,b+8200));
  for (let i = 1; i < count - 1; i++) {
    const type:StarType=i===targets[0]?'radio':i===targets[1]?'blue_giant':
      pick<StarType>(['yellow','red'],seed,i*13);
    const planetTypes: PlanetType[] = ['forest', 'desert', 'ice', 'barren', 'ocean'];
    const n = 2 + Math.floor(hash(seed, i * 17) * 4);
    const planets = Array.from({ length: n }, (_, p) => {
      const pt:PlanetType=type==='radio'?(p===0?'barren':pick<PlanetType>(['barren','ice'],seed,i*37+p)):
        type==='blue_giant'?(p===0?'lava':pick<PlanetType>(['desert','barren'],seed,i*37+p)):
        i===1&&p===0?'forest':i===1&&p===1?'ocean':pick(planetTypes,seed,i*37+p);
      return planet(seed, i, p, pt, world, `${STAR_NAMES[i % STAR_NAMES.length]}-${p + 1}`);
    });
    // Iron-rich, exposed crust near a pulsar and hot silicates near a blue giant.
    // Only solid planets may host these fictional high-field / optical deposits.
    if(type==='radio'||type==='blue_giant'){
      const ore=type==='radio'?'lodestone':'prism_ore';
      const sites=planets.filter(p=>type==='radio'?p.type==='barren':p.type==='lava'||p.type==='desert');
      const site=pick(sites,seed,5400+i);
      site.resources[ore]=Math.round(num(seed,5600+i,7200,14400)*world.resourceMultiplier);
    }
    const mass=Math.round(num(seed,1200+i,STAR_PROFILE[type].mass[0],STAR_PROFILE[type].mass[1])*100)/100;
    const spacing=num(seed,2000+i,.88,1.12);
    planets.forEach((p,j)=>{p.orbitAU=Math.round(.28*Math.pow(mass,.7)*Math.pow(1.95,j)*spacing*num(seed,2100+i*11+j,.88,1.12)*100)/100;});
    const position=systemPosition(seed, i, num(seed, 800 + i, 620, 1780), systems);
    const profile=STAR_PROFILE[type];
    systems.push({
      id: `system-${i}`, name: `${STAR_NAMES[i % STAR_NAMES.length]}星系`, starType: type,
      position,
      positionAU: { x: position.x*auScale, y: position.y*auScale, z: position.z*auScale },
      starMass: Math.round(num(seed, 1200+i, profile.mass[0], profile.mass[1])*100)/100,
      starRadius:type==='radio'?num(seed,1400+i,...profile.radius):Math.round(num(seed,1400+i,...profile.radius)*100)/100,
      planets,
    });
  }
  const far = 1800 + Math.floor(hash(seed, 901) * 650);
  const holePosition=systemPosition(seed, count - 1, far, systems);
  systems.push({ id: 'black-hole', name: '深渊边界', starType: 'black_hole', position: holePosition,
    positionAU: { x: holePosition.x*auScale, y: holePosition.y*auScale, z: holePosition.z*auScale },
    starMass: Math.round(num(seed, 1700, 8, 32)*100)/100, starRadius: .04, planets: [] });
  return { seed, systems, blackHoleId: 'black-hole', homeSystemId: 'home' };
}

/** Bring a pre-1.20 save up to the current seeded home-system topology.
 * Existing depletion and visited state stay untouched. */
export function upgradeGalaxy(existing: Galaxy, generated: Galaxy): Galaxy {
  const home = existing.systems.find(s => s.id === generated.homeSystemId) ?? existing.systems[0];
  const generatedHome = generated.systems.find(s => s.id === generated.homeSystemId)!;
  if (!home) return generated;
  if (!existing.systems.includes(home)) existing.systems.unshift(home);
  for (let i = 0; i < generatedHome.planets.length; i++) {
    const source = generatedHome.planets[i];
    const current = home.planets[i];
    if (!current) {
      home.planets.push(structuredClone(source));
      continue;
    }
    // Optional seeded fields were introduced after the first save format.
    if(current.type==='starter') current.radius=source.radius;
    if (current.phase === undefined) current.phase = source.phase;
    if (current.windPercent === undefined) current.windPercent = source.windPercent;
    if (current.axialTilt === undefined) current.axialTilt = source.axialTilt;
    if (current.rotationHours === undefined) current.rotationHours = source.rotationHours;
  }
  for(const currentSystem of existing.systems){
    const sourceSystem=generated.systems.find(system=>system.id===currentSystem.id);
    if(!sourceSystem)continue;
    currentSystem.planets.forEach((current,index)=>{
      const source=sourceSystem.planets[index];
      if(source&&current.windPercent===undefined)current.windPercent=source.windPercent;
    });
  }
  if (home.starMass === undefined) home.starMass = generatedHome.starMass;
  if (home.starRadius === undefined) home.starRadius = generatedHome.starRadius;
  return existing;
}

