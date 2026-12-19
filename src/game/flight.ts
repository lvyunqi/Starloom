import { SPHERE_RADIUS } from '../geo/sphere';
import { escapeSpeed, gravity } from './orbit';
import { FLIGHT_TIERS } from './data';

export const ATMOSPHERE_HEIGHT = 54;
export const TAKEOFF_HEIGHT = 12;
export const BURST_FACTOR = 3;
export const IDLE_MW = .024;
export const CRUISE_MW = .072;
export type Velocity = { east: number; north: number; up: number };
export const stopped = (): Velocity => ({ east: 0, north: 0, up: 0 });

const magnitude = (v: Velocity) => Math.hypot(v.east, v.north, v.up);

/** Base power scales with speed. In a gravity well the stabilizers also draw
 * a small idle load, even while the pilot is falling after releasing thrust.
 * A truly stationary mech in deep space is the sole zero-power flight state. */
export function baseFlightPower(speed:number,tier:number,gravityBound:boolean) {
  if (!gravityBound && speed === 0) return 0;
  return IDLE_MW + (CRUISE_MW - IDLE_MW) * speed / FLIGHT_TIERS[tier].cruise;
}

export function flightPower(previous:number,current:number,dt:number,tier:number,bound:boolean) {
  const base = baseFlightPower(current,tier,bound);
  const drive = FLIGHT_TIERS[tier];
  const acceleration = dt > 0 ? Math.max(0,(current-previous)/dt) : 0;
  return base + (drive.peak-base)*Math.min(1,acceleration/(drive.speed*.9));
}

/** A stable circular orbit is ballistic. Only an explicit orbit burn uses propulsion. */
export function orbitalFlightPower(boosting:boolean,previous:number,current:number,dt:number,tier:number) {
  return boosting ? flightPower(previous,current,dt,tier,true) : 0;
}

/** Flight velocities are relative to the local tangent frame. Outside the well
 * steering preserves speed until boost or a drive change commands a new one. */
export function flightStep(v:Velocity, input:Velocity, tier:number, dt:number, fast:boolean, burst:boolean, alt=0, escaped=false) {
  const drive = FLIGHT_TIERS[tier];
  const speed = magnitude(v);
  const command = magnitude(input);
  const cap = drive.speed * (burst ? BURST_FACTOR : 1);
  const limit = fast || burst ? cap : escaped ? Math.min(speed,cap) : drive.cruise;
  if (dt<=0) return {velocity:{...v},power:baseFlightPower(speed,tier,!escaped)};

  if (escaped && !fast && !burst && speed<=cap) {
    const power=baseFlightPower(speed,tier,false);
    if (!speed || command<.001) return {velocity:{...v},power};
    // Turn along a great circle, including a deterministic arc for a 180° turn.
    const x=v.east/speed, y=v.north/speed, z=v.up/speed;
    const dot=Math.max(-1,Math.min(1,(x*input.east+y*input.north+z*input.up)/command));
    const angle=Math.acos(dot);
    const turn=drive.speed*.85*dt/speed;
    if (angle<=turn) {
      const k=speed/command;
      return {velocity:{east:input.east*k,north:input.north*k,up:input.up*k},power};
    }
    let a=input.east/command-dot*x, b=input.north/command-dot*y, c=input.up/command-dot*z;
    if (Math.hypot(a,b,c)<1e-8) {
      [a,b,c]=Math.abs(z)<.9 ? [-y,x,0] : [0,-z,y];
    }
    const along=speed*Math.cos(turn), side=speed*Math.sin(turn)/Math.hypot(a,b,c);
    return {velocity:{east:along*x+side*a,north:along*y+side*b,up:along*z+side*c},power};
  }

  // The ground-relative autopilot damps residual climb and lateral drift on
  // release. It never cancels the inward acceleration of an idle pilot.
  const free = {...v};
  if (!escaped) {
    if (command < .001) {
      const damping = Math.exp(-4*dt);
      free.east *= damping;
      free.north *= damping;
      free.up = Math.min(0,v.up) + Math.max(0,v.up)*damping;
    }
    const radial = (free.east**2 + free.north**2)/(SPHERE_RADIUS+alt) - gravity(alt);
    free.up += radial*dt;
  }

  let velocity = free;
  if (command >= .001) {
    const scale = limit / (escaped ? command : Math.max(1,command));
    const dx=input.east*scale-free.east, dy=input.north*scale-free.north, dz=input.up*scale-free.up;
    const delta = Math.hypot(dx,dy,dz);
    const braking = command*scale < magnitude(free)-.001;
    const thrust = drive.speed * (braking ? .85 : burst ? .9 : fast ? .56 : .34);
    const k = delta > 0 ? Math.min(1,thrust*dt/delta) : 0;
    velocity = {east:free.east+dx*k,north:free.north+dy*k,up:free.up+dz*k};
  }
  const next = magnitude(velocity);
  // Bleed off excess speed after a drive change instead of snapping to cruise.
  const ceiling = Math.max(limit, speed-drive.speed*.85*dt);
  if (next>ceiling) {
    const k = ceiling/next;
    velocity = {east:velocity.east*k,north:velocity.north*k,up:velocity.up*k};
  }
  const current = magnitude(velocity);
  // Falling under gravity alone is not an engine burn.
  const power = command<.001 ? baseFlightPower(current,tier,!escaped) : flightPower(speed,current,dt,tier,!escaped);
  return {velocity,power};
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
  const assist = depleted && alt <= ATMOSPHERE_HEIGHT ? 0 : 34;
  const approach = gravity(alt) < .05 ? cap * BURST_FACTOR : cap * 1.65;
  return Math.max(-approach, -Math.sqrt(60 * alt + 58 * Math.max(0,alt-1)), Math.min(0, up) - (gravity(alt) + assist)*dt);
}

/** A damped hover a little above the surf, with enough braking distance on return. */
export const SKIM_HEIGHT = 5;
export function skimVelocity(alt:number,up:number,dt:number) {
  const error=SKIM_HEIGHT-alt;
  const target=Math.max(-10,Math.min(10,error*4));
  return up+Math.max(-34*dt,Math.min(34*dt,target-up));
}
