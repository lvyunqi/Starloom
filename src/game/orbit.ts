import { SPHERE_RADIUS as R } from '../geo/sphere';
import { rotationHours, TAU } from './astronomy';
import { ITEMS } from './data';
import { isKit, take, stow, type CargoId } from './inventory';
import type { GameState } from './types';

export interface Orbit { epoch:number; lon:number; lat:number; offset:number }
export type Parcel = Orbit & { id:CargoId;count?:number };
export const MAX_PARCELS = 12;

// Compressed home-world units. Keep seed-dependent synchronous orbit heights
// below 600 m so the starter mech can reach orbit without an excessive climb.
const SYNC_OMEGA = TAU / 600;
const SYNC_REFERENCE_ALTITUDE = 400;
const SYNC_RADIUS = R + SYNC_REFERENCE_ALTITUDE;
const MU = SYNC_OMEGA ** 2 * SYNC_RADIUS ** 3;
export const gravity = (alt:number) => MU / (R + alt) ** 2;
export const escapeSpeed = (alt:number) => Math.sqrt(2 * MU / (R + alt));
export function orbitalProfile(s?:GameState) {
  const system = s?.galaxy?.systems[0], planet = system?.planets[0];
  const hours = planet ? rotationHours(planet,system) : 24;
  const period = 25 * (Number.isFinite(hours) && hours >= 18 && hours <= 29 ? hours : 24);
  const omega = TAU / period;
  const radius = Math.cbrt(MU / omega ** 2);
  return { omega, period, radius, altitude:radius-R, speed:radius*omega };
}

/** A prograde circle through the insertion latitude. Rotate back into the
 * terrain frame. Only the equatorial case is stationary above one tile. */
export function orbitPoint(track:Orbit, time:number, profile:ReturnType<typeof orbitalProfile>) {
  const spin = (time-track.epoch)*profile.omega;
  const angle = spin + track.offset/profile.radius;
  const lon = track.lon-spin;
  const x = Math.cos(track.lat)*Math.cos(angle), z = Math.sin(angle);
  return [
    (x*Math.cos(lon)-z*Math.sin(lon))*profile.radius,
    Math.sin(track.lat)*Math.cos(angle)*profile.radius,
    (x*Math.sin(lon)+z*Math.cos(lon))*profile.radius,
  ] as const;
}

export function validOrbit(value:unknown):value is Orbit {
  const o=value as Orbit;
  return !!o && Number.isFinite(o.epoch) && o.epoch>=0 && Number.isFinite(o.lat) && Math.abs(o.lat)<=Math.PI/2 &&
    Number.isFinite(o.lon) && Math.abs(o.lon)<=TAU && Number.isFinite(o.offset) && Math.abs(o.offset)<=100;
}
export function validParcels(value:unknown):value is Parcel[] {
  return Array.isArray(value) && value.length<=MAX_PARCELS &&
    value.every((p:Parcel)=>validOrbit(p) && typeof p.id==='string' && (Object.hasOwn(ITEMS,p.id)||isKit(p.id)) &&
      (p.count===undefined||Number.isSafeInteger(p.count)&&p.count>0&&p.count<=100));
}
export function releaseParcel(s:GameState, track:Orbit, id:CargoId,count=1) {
  const parcels=s.parcels??=[];
  if((!Object.hasOwn(ITEMS,id)&&!isKit(id)) || count>100 || parcels.length>=MAX_PARCELS || !take(s,id,count)) return false;
  const used = new Set(parcels.map(p=>p.offset));
  let offset=0;
  for(let i=0;i<MAX_PARCELS;i++){
    offset=(i%2===0?1:-1)*(18+Math.floor(i/2)*9);
    if(!used.has(offset))break;
  }
  parcels.push({...track,offset,id,count});
  return true;
}

export function parcelDistance(s:GameState, track:Orbit, parcel:Parcel) {
  const profile=orbitalProfile(s);
  const a=orbitPoint(track,s.time,profile), b=orbitPoint(parcel,s.time,profile);
  return Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
}
export function recoverParcel(s:GameState, track:Orbit, index:number) {
  const parcel=s.parcels?.[index];
  if(!parcel || parcelDistance(s,track,parcel)>80)return false;
  return stowParcel(s,index)>0;
}
export function stowParcel(s:GameState,index:number) {
  const parcel=s.parcels?.[index];
  if(!parcel)return 0;
  const count=parcel.count??1,n=stow(s,parcel.id,count);
  if(!n)return 0;
  if(n===count)s.parcels!.splice(index,1);
  else parcel.count=count-n;
  return n;
}
