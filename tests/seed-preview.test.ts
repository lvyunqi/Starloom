import {describe,it,expect} from 'vitest';
import {generateGalaxy} from '../src/game/galaxy';
describe('seed preview home system',()=>{
  it('keeps four authored planets while seed changes their generated details',()=>{
    const a=generateGalaxy(11),b=generateGalaxy(12);
    expect(a.systems[0].planets.map(p=>p.type)).toEqual(['starter','lava','gas_giant','ice']);
    expect(a.systems[0].planets).toHaveLength(4);
    expect(a.systems[0].planets.map(p=>p.orbitAU)).not.toEqual(b.systems[0].planets.map(p=>p.orbitAU));
    expect(a.systems[0].planets.map(p=>p.resources)).not.toEqual(b.systems[0].planets.map(p=>p.resources));
  });
});
