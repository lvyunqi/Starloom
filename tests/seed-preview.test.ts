import {describe,it,expect} from 'vitest';
import {atlasLayout} from '../src/render3d/orbits';
import {generateGalaxy} from '../src/game/galaxy';
import {getMap,newGame} from '../src/game/sim';
describe('seed preview home system',()=>{
  it('keeps four authored planets while seed changes their generated details',()=>{
    const a=generateGalaxy(11),b=generateGalaxy(12);
    expect(a.systems[0].planets.map(p=>p.type)).toEqual(['starter','lava','gas_giant','ice']);
    expect(a.systems[0].planets).toHaveLength(4);
    expect(a.systems[0].planets.map(p=>p.orbitAU)).not.toEqual(b.systems[0].planets.map(p=>p.orbitAU));
    expect(a.systems[0].planets.map(p=>p.resources)).not.toEqual(b.systems[0].planets.map(p=>p.resources));
    expect(a.systems[0].starMass).not.toEqual(b.systems[0].starMass);
    expect(a.systems[0].planets.map(p=>p.radius)).not.toEqual(b.systems[0].planets.map(p=>p.radius));
    expect(a.systems[0].planets.map(p=>p.phase)).not.toEqual(b.systems[0].planets.map(p=>p.phase));
  });

  it('shows seed-specific orbital spacing in the atlas preview',()=>{
    const a=generateGalaxy(31415),b=generateGalaxy(92653);
    const layoutA=atlasLayout(a.systems[0]),layoutB=atlasLayout(b.systems[0]);
    expect(layoutA.bodies.map(body=>body.orbit)).not.toEqual(layoutB.bodies.map(body=>body.orbit));
  });

  it('reserves a readable star disc and non-overlapping orbit lanes without changing AU or planet order',()=>{
    for(let seed=1;seed<=24;seed++){
      for(const system of generateGalaxy(seed).systems){
        const original=JSON.stringify(system);
        const {starRadius,bodies}=atlasLayout(system);
        expect(JSON.stringify(system)).toBe(original);
        const sorted=bodies.map((b,i)=>({...b,au:system.planets[i].orbitAU!})).sort((a,b)=>a.au-b.au);
        let outer=starRadius;
        for(const b of sorted){
          expect(starRadius).toBeGreaterThan(1.9*b.radius);
          expect(b.orbit-b.radius).toBeGreaterThan(outer+.01);
          outer=b.orbit+b.radius;
        }
      }
    }
  });

  it('upgrades a three-planet save without discarding its state',()=>{
    const s=newGame(101);
    const home=s.galaxy!.systems[0];
    home.planets.pop();
    home.planets[0].name='保留的殖民地';
    s._map=undefined;
    getMap(s);
    expect(home.planets.map(p=>p.type)).toEqual(['starter','lava','gas_giant','ice']);
    expect(home.planets[0].name).toBe('保留的殖民地');
  });
});
