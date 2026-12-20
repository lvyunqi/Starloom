import type {ExtraItem,Product,IndustryStage} from './industry';
export type Series = 'belt'|'sorter'|'smelter'|'assembler';
export type Fabricated = `kit_${Kit}` | `${Series}_${2|3}`;
export type ItemId = Fabricated | ExtraItem | 'wood'
  | 'iron_ore' | 'copper_ore' | 'coal' | 'stone'
  | 'iron_ingot' | 'copper_ingot' | 'magnet' | 'steel' | 'graphite' | 'silicon'
  | 'glass' | 'gear' | 'coil' | 'circuit' | 'solar_sail'
  | 'blue_matrix' | 'red_matrix' | 'yellow_matrix' | 'purple_matrix';

export type RecipeId = Fabricated | Product
  | 'smelt_iron' | 'smelt_copper' | 'smelt_magnet' | 'smelt_steel'
  | 'smelt_graphite' | 'smelt_silicon' | 'smelt_glass'
  | 'gear' | 'coil' | 'circuit' | 'sail'
  | 'blue_matrix' | 'red_matrix' | 'yellow_matrix' | 'purple_matrix';

export type Generator = 'thermal'|'nuclear'|'fusionPlant';
export type Pole = 'pole'|'pylon'|'spaceRelay';
export type BuildingId = Pole | Generator | 'tank'
  | 'tower' | 'relay' | 'storage' | 'belt' | 'miner' | 'pump' | 'well' | 'launchpad' | 'exchange' | 'refinery' | 'chemical' | 'separator' | 'smelter' | 'assembler' | 'lab'
  | 'wind' | 'solar' | 'ejector';

export type MachineType = 'miner' | 'pump' | 'well' | 'launchpad' | 'exchange' | 'refinery' | 'chemical' | 'separator' | 'smelter' | 'assembler' | 'lab' | 'ejector';
export type TechId = 'lab_stack'|'lab_array'|'forge_2'|'forge_3'|'automation_2'|'automation_3'| IndustryStage | 'combustion' | 'fluid_storage' | 'fission' | 'stellar_power'
  | 'rare_materials' | 'petroleum' | 'sulfur_process' | 'separation' | 'assembly' | 'matrix_lab' | 'energy_matrix' | 'structure_matrix'
  | 'silicon' | 'info_matrix' | 'dyson_theory' | 'sail_boost'
  | 'jetpack' | 'ion_drive' | 'solar_wing' | 'industrial_2' | 'industrial_3'
  | 'exoskeleton' | 'mobility_2' | 'mobility_3'
  | 'battery_engineering' | 'carbon_materials'
  | 'electronics' | 'processor_design' | 'photonics' | 'propulsion'
  | 'fusion_reactor' | 'magnetic_confinement' | 'fusion_propulsion'
  | 'gravity_optics' | 'phase_navigation' | 'warp_engineering' | 'spacetime_matrix'
  | 'orbital_frame' | 'orbital_nodes' | 'solar_collection' | 'launch_vehicle'
  | 'logistics_2' | 'logistics_3';
export type Direction = 0 | 1 | 2 | 3;
import type { Galaxy, WorldSettings } from './galaxy.js';

export type Inventory = Partial<Record<ItemId, number>>;

export interface ItemDef {
  fuel?:{mj:number;plant:Generator;powerFactor?:number};
  boost?:{duration:number};
  name: string;
  color: string;
  kind: 'ore' | 'ingot' | 'part' | 'sail' | 'matrix' | 'battery' | 'fluid';
  desc: string;
}

export interface Recipe {
  name: string;
  building: 'exchange' | 'smelter' | 'assembler' | 'lab' | 'refinery' | 'chemical' | 'separator';
  time: number;
  in: Partial<Record<ItemId, number>>;
  out: Partial<Record<ItemId, number>>;
}

export type RecipeDef = Recipe;

export interface ResearchUnlocks {
  buildings?: BuildingId[];
  recipes?: RecipeId[];
  effect?: string;
}

export interface Tech {
  id: TechId;
  name: string;
  tag: string;
  time: number;
  cost: Partial<Record<ItemId, number>>;
  desc: string;
  unlocks: ResearchUnlocks;
}

export interface BuildingDef {
  name: string;
  short: string;
  cost: Partial<Record<ItemId, number>>;
  power: number;
  category: 'log' | 'prod' | 'power' | 'dyson';
  desc: string;
  hint: string;
}

export interface BeltItem {
  id: ItemId;
  p: number;
  from?: Direction; // side of entry, including side feeds at junctions
}

interface TileBase {
  pitch?: number;
  wide?: boolean;
  size?: number;
  facing?: Direction;
  x: number;
  y: number;
}

export interface BeltTile extends TileBase {
  fine?:boolean;
  type: 'belt';
  tier?: 1 | 2 | 3;
  bridge?: BeltTile;
  feed?:Direction;
  level?:number;
  rise?:number;
  decks?:BeltTile[];
  elevated?: boolean;
  dir: Direction;
  items: BeltItem[];
}

export interface MachineTile extends TileBase {
  floors?: MachineTile[];
  swapOutputs?: boolean;
  type: MachineType;
  tier?: 1 | 2 | 3;
  recipe: RecipeId | null;
  inbuf: Inventory;
  outbuf: Inventory;
  progress: number;
  working: boolean;
}

export type Range='local'|'system'|'inter';
export type Policy='store'|'supply'|'demand';
export interface Bay {
  id: ItemId;
  cap: number;
  stock: number;
  incoming:number;
  local: Policy;
  system: Policy;
  inter: Policy;
  mine?:boolean;
  minimum?:number;
}
export interface TowerTile extends TileBase {
  type: 'tower'|'relay';
  bays:Bay[];
  energy:number;
  dock:Inventory;
}
export interface Freight {
  from:string;
  to:string;
  owner:string;
  id:ItemId;
  amount:number;
  left:number;
  total:number;
  range:Range;
}
export interface StorageTile extends TileBase {
  type: 'storage';
  slots: Inventory;
  capacity: number;
  stacked?: number;
  upper?: Inventory[];
  pulse: number;
}

export interface PowerTile extends TileBase {
  type: 'wind' | 'solar';
  outputKW?:number;
}

export interface Fire { id:ItemId; mj:number }
export interface BufferTile extends TileBase {
  type:Generator|'tank';
  stock:Inventory;
  inbuf:Inventory;
  outbuf:Inventory;
  fire?:Fire;
  outputKW?:number;
}
export type GeneratorTile=BufferTile & {type:Generator};
export type Tile = (TileBase & {type:Pole}) | BufferTile | BeltTile | MachineTile | TowerTile | StorageTile | PowerTile;

export interface MapPatch {
  type: ItemId;
  x: number;
  y: number;
  rx: number;
  ry: number;
  name: string;
}

export interface GeneratedMap {
  ecology?: WorldSettings['ecology'];
  W: number;
  H: number;
  res: Array<ItemId | null>;
  rings?: import('./rings').Rings;
  sourceSites?: Record<number,number>;
  amounts?: Record<number,number>;
  depleted?: number;
  /** Seeded totals used by the map inspector and depletion summary. */
  resourceTotals?: Partial<Record<ItemId, number>>;
  deco: number[];
  patches: MapPatch[];
  seed: number;
}

export type GameEvent =
  | { kind: 'tech'; id: TechId }
  | { kind: 'power' }
  | { kind: 'launch'; x: number; y: number }
  | { kind: 'rocket'; x: number; y: number }
  | { kind: 'victory' }
  | { kind: 'craft'; id: string };

export interface ResearchState {
  id: TechId;
  legacyBundle?: boolean;
  remaining: number;
  total: number;
}

export interface HandcraftState {
  recipe: ItemId;
  remaining: number;
  total: number;
  /** additional units queued (ingredients already paid) */
  queue: number;
}

export type Kit=BuildingId|'sorter';
export interface CraftJob {
  id: Kit | ItemId;
  left: number;
  duration: number;
  /** Remaining units in an automatic step. An unmarked job ends the order. */
  parts?: number;
}
export interface GameState {
  kits?:Partial<Record<Kit,number>>;
  /** Legacy 1.47 save only. Each remaining piece becomes one small belt. */
  beltQuarters?:number;
  jobs?: CraftJob[];
  geology?: { spent: Record<number,number>; retained?: Record<number,ItemId>; veins?: boolean; legacySurvey?: boolean; surveyCut?: number; rings?: import('./rings').Rings };
  charge?: number;
  chambers?:(null|{id:ItemId;count:number})[];
  core?:Fire;
  warpStock?:number;
  boostLeft?:number;
  burstCell?:ItemId;
  burstCount?:number;
  drops?:import('./drops').Drop[];
  _treeRevision?:number;
  felled?:Record<number,true>;
  parcels?:import('./orbit').Parcel[];
  visitedSystems?: string[];
  scouting?: {owner:string;system:string;left:number;total:number};
  outposts?:Record<string,TowerTile>;
  freight?:Freight[];
  deploying?:{owner:string;destination:string;kit:'tower'|'relay';left:number;total:number};
  dispatchIn?:number;
  rocketsInFlight?:number[];
  project?: { rockets:number; panels:number };
  gridWidth?: number;
  expandedAt?: number;
  version: 1;
  seed: number;
  galaxy?: Galaxy;
  world?: WorldSettings;
  time: number;
  inv: Inventory;
  tiles: Record<string, Tile>;
  researchVersion?: number;
  done: TechId[];
  active: ResearchState | null;
  dyson: { sails: number };
  flags: { victory: boolean; victoryAt: number | null; tutorial: boolean };
  stats: { placed: number; removed: number; delivered: number; launched: number };
  sorters?: Sorter[];
  milestones?: { iron?: boolean; circuit?: boolean; ironStored?: boolean; circuitStored?: boolean };
  events: GameEvent[];
  hand?: HandcraftState | null;
  _map?: GeneratedMap;
}

export interface PortRef { side:number; slot:number }
export interface Dock { t:Tile; storey:number; port:PortRef }
export interface Sorter {
  fromPort?:PortRef;
  toPort?:PortRef;
  // Storey is a zero-based bin on storage, or the transport level on a belt.
  filter?:ItemId;
  outlet?:0|1;
  from:string;
  to:string;
  fromStorey?:number;
  toStorey?:number;
  tier?: 1 | 2 | 3;
  cargo?: {id:ItemId; progress:number; pickup?:number; from?:Direction};
}

export interface OperationResult {
  ok: boolean;
  reason?: string;
}
