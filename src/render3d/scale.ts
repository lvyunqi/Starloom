import { radius } from '../game/layout';
import type { BuildingId } from '../game/types';

/** Native building scale shared by the planet stage and the asset showcase. */
export const assemblerScale = 2;

/** Visual scale of a building relative to its procedural kit geometry. */
export const machineScale = (type: string): number =>
  type === 'assembler' ? assemblerScale : type === 'miner' ? 1.15 : radius(type as BuildingId) ? 2 : 1;
