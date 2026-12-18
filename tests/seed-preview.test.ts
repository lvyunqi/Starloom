import {describe,it,expect} from 'vitest';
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
