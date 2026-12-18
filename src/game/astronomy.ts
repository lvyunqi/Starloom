import type {PlanetSeed,StarSystem} from './galaxy';
export const TAU=2*Math.PI;
/** One displayed orbital year takes one hour. Surface rotation uses 25 s per real hour. */
export const ORBIT_YEAR_SECONDS=3600;
export function orbitAU(p:PlanetSeed){return p.orbitAU??p.orbit;}
export function orbitalPeriod(p:PlanetSeed,system?:StarSystem){
  return 365.25*Math.sqrt(orbitAU(p)**3/(system?.starMass??1));
}
export function orbitPhase(p:PlanetSeed,seconds:number,system?:StarSystem){
  return (p.phase??(2.45*(p.orbit-1)+Math.PI))+TAU*seconds/(orbitalPeriod(p,system)/365.25*ORBIT_YEAR_SECONDS);
}
/** Coplanar orbits within each system. The atlas compresses radii only after this calculation. */
export function orbitPosition(p:PlanetSeed,seconds:number,system?:StarSystem){
  const a=orbitPhase(p,seconds,system),r=orbitAU(p);
  return [r*Math.cos(a),0,r*Math.sin(a)] as const;
}
export function planetDistanceAU(home:StarSystem,target:StarSystem,j:number,time:number){
  const a=orbitPosition(home.planets[0],time,home);
  const b=orbitPosition(target.planets[j],time,target);
  const start=home.positionAU??home.position,end=target.positionAU??target.position;
  return Math.hypot(end.x-start.x+b[0]-a[0],end.y-start.y,end.z-start.z+b[2]-a[2]);
}
export function isTidallyLocked(p:PlanetSeed,system?:StarSystem){
  return p.type==='lava'||(system?.starType==='red'&&orbitAU(p)<.65);
}
export function rotationHours(p:PlanetSeed,system?:StarSystem){
  if(isTidallyLocked(p,system))return orbitalPeriod(p,system)*24;
  return p.rotationHours??(p.type==='gas_giant'?10:p.type==='starter'?24:18+p.orbit*2.3);
}
export function spinAngle(p:PlanetSeed,seconds:number,system?:StarSystem){
  return isTidallyLocked(p,system)?-orbitPhase(p,seconds,system):-TAU*seconds/(rotationHours(p,system)*25);
}
export function axialTilt(p:PlanetSeed,system?:StarSystem){
  return isTidallyLocked(p,system)?0:(p.axialTilt??(p.type==='gas_giant'?.08:.31));
}
/** Inverse of Ry(spin) followed by Rz(tilt). Works for directions and AU offsets. */
export function toPlanetFrame(p:PlanetSeed,seconds:number,v:readonly number[],system?:StarSystem):[number,number,number] {
  const tilt=-axialTilt(p,system),spin=-spinAngle(p,seconds,system);
  const x=Math.cos(tilt)*v[0]-Math.sin(tilt)*v[1],y=Math.sin(tilt)*v[0]+Math.cos(tilt)*v[1],z=v[2];
  return [Math.cos(spin)*x+Math.sin(spin)*z,y,-Math.sin(spin)*x+Math.cos(spin)*z];
}
export function sunDirection(p:PlanetSeed,seconds:number,system?:StarSystem){
  const a=orbitPhase(p,seconds,system);
  return toPlanetFrame(p,seconds,[-Math.cos(a),0,-Math.sin(a)],system);
}
