import type { GameState } from './types';

/** Portable cells are binary inventory items so they can use belts, sorters and storage boxes. */
import {capacityMJ,chargingKW,chargeEfficiency} from './rates';
export const BATTERY_CAPACITY_MJ = capacityMJ;
export const BATTERY_CHARGE_RATE_KW = chargingKW;
export const BATTERY_DISCHARGE_RATE_KW = chargingKW;
export const BATTERY_EMPTY = 'battery_pack' as const;
export const BATTERY_FULL = 'battery_charge' as const;

export interface BatteryTransfer {
  charged: number;
  discharged: number;
  energyMJ: number;
}

/** Charge complete empty cells from a dedicated charger or spare grid power. */
export function chargeBatteries(state: GameState, seconds: number, availableKW: number): BatteryTransfer {
  const empty = Math.max(0, Math.floor(state.inv[BATTERY_EMPTY] ?? 0));
  const units = Math.min(empty, Math.floor(Math.max(0, seconds)*Math.min(BATTERY_CHARGE_RATE_KW,Math.max(0,availableKW))*chargeEfficiency/(1000*BATTERY_CAPACITY_MJ)));
  if (units) {
    state.inv[BATTERY_EMPTY] = empty - units;
    state.inv[BATTERY_FULL] = (state.inv[BATTERY_FULL] ?? 0) + units;
  }
  return { charged: units, discharged: 0, energyMJ: units * BATTERY_CAPACITY_MJ };
}

/** Convert full cells back into a portable grid source. One call represents a discharge job. */
export function dischargeBatteries(state: GameState, maxUnits = Number.MAX_SAFE_INTEGER): BatteryTransfer {
  const full = Math.max(0, Math.floor(state.inv[BATTERY_FULL] ?? 0));
  const units = Math.min(full, Math.max(0, Math.floor(maxUnits)));
  if (units) {
    state.inv[BATTERY_FULL] = full - units;
    state.inv[BATTERY_EMPTY] = (state.inv[BATTERY_EMPTY] ?? 0) + units;
  }
  return { charged: 0, discharged: units, energyMJ: units * BATTERY_CAPACITY_MJ };
}

