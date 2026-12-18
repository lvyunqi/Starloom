import { SPHERE_RADIUS } from '../geo/sphere';
import { escapeSpeed, gravity } from './orbit';
import { FLIGHT_TIERS } from './data';

export const ATMOSPHERE_HEIGHT = 54;
export const TAKEOFF_HEIGHT = 12;
export const BURST_FACTOR = 3;
export const CRUISE_MW = .06;
export type Velocity = { east: number; north: number; up: number };
export const stopped = (): Velocity => ({ east: 0, north: 0, up: 0 });

/** Local tangent frame, metres and seconds. All three axes share one speed budget. */
export function flightStep(v: Velocity, input: Velocity, tier: number, dt: number, fast: boolean, burst: boolean, alt = 0, coast = false) {
  const profile = FLIGHT_TIERS[tier];
  const speed = Math.hypot(v.east,v.north,v.up);
  const limit = burst ? profile.speed * BURST_FACTOR : fast ? profile.speed :
    coast ? Math.min(profile.speed,speed) : profile.cruise;
  const magnitude = Math.hypot(input.east, input.north, input.up);
  const scale = limit / (coast && magnitude > .001 ? magnitude : Math.max(1,magnitude));
  const dx = input.east * scale - v.east;
  const dy = input.north * scale - v.north;
  const dz = input.up * scale - v.up;
  const error = Math.hypot(dx, dy, dz);
  const braking = speed > magnitude*scale + .001;
  const thrust = profile.speed * (burst ? 2.4 : fast ? 1.5 : 1);
  // Ease out near target speed. Brakes arrest drift quickly when the stick returns to centre.
  const response = braking ? 12 : 4;
  const fraction = error < .001 ? 1 : Math.min(1 - Math.exp(-response * dt), (braking ? profile.speed * 4 : thrust) * dt / error);
  // Gravity and engine thrust act in opposite directions. The controller
  // offsets local gravity at steady speed, within the vertical thrust limit.
  const g = gravity(alt);
  const impulse = Math.min((braking ? profile.speed*4 : thrust)*dt, dz*fraction + g*dt);
  const velocity = { east: v.east + dx * fraction, north: v.north + dy * fraction, up: v.up + impulse - g*dt };
  // Interpolation between two headings shortens the vector. In cruise
  // the stick steers only, so remove that artificial loss on each step.
  if (coast && !fast && !burst && speed <= limit) {
    const next = Math.hypot(velocity.east,velocity.north,velocity.up);
    if (next > .001) {
      velocity.east *= speed/next;
      velocity.north *= speed/next;
      velocity.up *= speed/next;
    }
  }
  const acceleration = dt > 0 ? Math.hypot(velocity.east-v.east,velocity.north-v.north,velocity.up-v.up) / dt : 0;
  const load = Math.min(1, acceleration / (profile.speed * 1.5));
  // Braking dissipates kinetic energy. Sustained thrust only offsets drag at constant speed.
  const power = CRUISE_MW + (profile.peak - CRUISE_MW) * load ** 2 * (braking ? .15 : 1);
  return { velocity, power };
}

/** Only an intentional outward or tangential burn above the atmosphere
 * can release the drive interlock. Hover, ascent alone and falling cannot. */
export function clearsGravity(alt:number,speed:number,up:number,boost:boolean) {
  return boost && alt >= ATMOSPHERE_HEIGHT && up >= -1e-5 && speed >= escapeSpeed(alt);
}

/** Preserve the inertial heading as the tangent frame curves away. */
export function coastDirection(v:Velocity,alt:number,dt:number):Velocity {
  const horizontal = Math.hypot(v.east,v.north);
  const speed = Math.hypot(horizontal,v.up);
  if (speed < .001) return stopped();
  const pitch = Math.min(Math.PI/2,Math.atan2(v.up,horizontal)+horizontal*dt/(SPHERE_RADIUS+alt));
  const scale = horizontal > 0 ? Math.cos(pitch)/horizontal : 0;
  return { east:v.east*scale, north:v.north*scale, up:Math.sin(pitch) };
}

/** Deorbit burn followed by a gravity-assisted fall and flare before touchdown. */
export function descentSpeed(alt:number, up:number, cap:number, dt:number, depleted=false) {
  // A depleted mech falls ballistically near the surface. Outside the
  // atmosphere a return assist prevents stranding in the weak field.
  const assist = depleted && alt <= ATMOSPHERE_HEIGHT ? 0 : 14;
  const approach = gravity(alt) < .05 ? cap * BURST_FACTOR : cap;
  return Math.max(-approach, -Math.sqrt(60 * alt), Math.min(0, up) - (gravity(alt) + assist)*dt);
}
