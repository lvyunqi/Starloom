import type { ItemId } from './types';

/** Fluids share a tank interface and never need an ore pedestal on the terrain. */
export const LIQUID_ITEMS: readonly ItemId[] = ['water', 'oil', 'hydrogen', 'deuterium', 'naphtha', 'acid', 'fuel', 'plasma'];
export const LIQUID_TANK_CAPACITY = 2400;

export interface LiquidTank {
  capacity: number;
  fluid: ItemId | null;
  amount: number;
}

export function isLiquid(id: ItemId): boolean { return LIQUID_ITEMS.includes(id); }

export function makeLiquidTank(capacity = LIQUID_TANK_CAPACITY): LiquidTank {
  return { capacity: Math.max(1, Math.floor(capacity)), fluid: null, amount: 0 };
}

export function transferLiquid(tank: LiquidTank, id: ItemId, amount: number): number {
  if (!isLiquid(id) || amount <= 0 || (tank.fluid !== null && tank.fluid !== id)) return 0;
  const moved = Math.min(Math.floor(amount), Math.max(0, tank.capacity - tank.amount));
  if (!moved) return 0;
  tank.fluid = id;
  tank.amount += moved;
  return moved;
}

export function drainLiquid(tank: LiquidTank, amount: number): number {
  const moved = Math.min(Math.floor(amount), tank.amount);
  tank.amount -= moved;
  if (!tank.amount) tank.fluid = null;
  return moved;
}

