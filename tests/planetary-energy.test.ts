import {describe,expect,it} from 'vitest';
import {generateGalaxy,newGame,upgradeGalaxy} from '../src/game';
import {rotationHours,solarEfficiency,sunDirection,windEfficiency} from '../src/game/astronomy';
import {MAP_H,MAP_W} from '../src/game/data';
import {planetWindPercent,renewableOutputKW} from '../src/game/sim';

describe('planetary renewable generation',()=>{
  it('keeps the starter wind fixed at 70 percent and bounds seeded planets at 200 percent',()=>{
    for(const seed of [1,42,20261216,2147483647]){
      const galaxy=generateGalaxy(seed,{galaxySize:'vast'});
      const home=galaxy.systems.find(s=>s.id===galaxy.homeSystemId)!;
      expect(home.planets[0].windPercent).toBe(70);
      const worlds=galaxy.systems.flatMap(s=>s.planets);
      expect(worlds.every(p=>p.windPercent!>=20&&p.windPercent!<=200)).toBe(true);
      expect(worlds.filter(p=>p.type==='barren'||p.type==='ice').every(p=>p.windPercent!>=105)).toBe(true);
      expect(worlds.filter(p=>p.type==='barren'||p.type==='ice').some(p=>p.windPercent!>=150)).toBe(true);
    }
  });

  it('assigns every remote planet a deterministic wind value and migrates older saves',()=>{
    const generated=generateGalaxy(808,{galaxySize:'vast'});
    const old=structuredClone(generated);
    for(const system of old.systems)for(const planet of system.planets)delete planet.windPercent;
    const upgraded=upgradeGalaxy(old,generated);
    expect(upgraded.systems.flatMap(s=>s.planets).map(p=>p.windPercent))
      .toEqual(generated.systems.flatMap(s=>s.planets).map(p=>p.windPercent));
  });

  it('scales wind-turbine power by the current planet and its generated wind value',()=>{
    const s=newGame(50);
    const tile=s.tiles['12,50']={type:'wind',x:12,y:50};
    expect(planetWindPercent(s)).toBe(70);
    expect(renewableOutputKW(s,tile)).toBe(210);
    s.galaxy!.systems.find(x=>x.id==='home')!.planets[0].windPercent=180;
    expect(windEfficiency(s.galaxy!.systems[0].planets[0])).toBe(1.8);
    expect(renewableOutputKW(s,tile)).toBe(540);
  });

  it('makes night photovoltaic output a small fraction of full daytime output',()=>{
    const s=newGame(71),p=s.galaxy!.systems[0].planets[0],system=s.galaxy!.systems[0];
    const sun=sunDirection(p,0,system);
    const longitude=Math.atan2(sun[2],sun[0]),latitude=Math.asin(sun[1]);
    const day=solarEfficiency(p,0,longitude,latitude,system);
    const night=solarEfficiency(p,0,longitude+Math.PI,-latitude,system);
    expect(day).toBeGreaterThan(.98);
    expect(night).toBeCloseTo(.04,5);
    const cellFor=(lon:number,lat:number)=>({
      x:((Math.round(MAP_W-.5-lon/(Math.PI*2)*MAP_W)%MAP_W)+MAP_W)%MAP_W,
      y:Math.max(0,Math.min(MAP_H-1,Math.round((.5-lat/Math.PI)*MAP_H-.5))),
    });
    const dayCell=cellFor(longitude,latitude),nightCell=cellFor(longitude+Math.PI,-latitude);
    const dayPanel={type:'solar' as const,...dayCell},nightPanel={type:'solar' as const,...nightCell};
    expect(renewableOutputKW(s,dayPanel)).toBeGreaterThan(590);
    expect(renewableOutputKW(s,nightPanel)).toBeLessThan(30);
    expect(renewableOutputKW(s,nightPanel)).toBeGreaterThanOrEqual(24);
  });

  it('keeps the sunlight boundary fixed on the tidally locked lava world',()=>{
    const system=generateGalaxy(21).systems.find(x=>x.id==='home')!;
    const lava=system.planets.find(p=>p.type==='lava')!;
    const first=sunDirection(lava,0,system),later=sunDirection(lava,86400,system);
    expect(Math.hypot(first[0]-later[0],first[1]-later[1],first[2]-later[2])).toBeLessThan(1e-8);
    const longitude=Math.atan2(first[2],first[0]),latitude=Math.asin(first[1]);
    expect(solarEfficiency(lava,0,longitude,latitude,system)).toBeGreaterThan(.99);
    expect(solarEfficiency(lava,0,longitude+Math.PI,-latitude,system)).toBeCloseTo(.04,5);
  });

  it('moves the starter planet daylight across the surface over one rotation',()=>{
    const s=newGame(91),p=s.galaxy!.systems[0].planets[0],system=s.galaxy!.systems[0];
    const sun=sunDirection(p,0,system),longitude=Math.atan2(sun[2],sun[0]),latitude=Math.asin(sun[1]);
    const x=((Math.round(MAP_W-.5-longitude/(Math.PI*2)*MAP_W)%MAP_W)+MAP_W)%MAP_W;
    const y=Math.max(0,Math.min(MAP_H-1,Math.round((.5-latitude/Math.PI)*MAP_H-.5)));
    const panel={type:'solar' as const,x,y};
    const noon=renewableOutputKW(s,panel);
    s.time=rotationHours(p,system)*25/2;
    const night=renewableOutputKW(s,panel);
    expect(noon).toBeGreaterThan(590);
    expect(night).toBeLessThan(60);
  });
});
