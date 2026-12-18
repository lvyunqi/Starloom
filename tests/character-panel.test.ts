import {describe,expect,it} from 'vitest';
import {newGame} from '../src/game/sim';
import {fuelPanel,chamberPicker} from '../src/character';
import {loadBoostChamber,loadFuelChamber,unloadBoostChamber,unloadFuelChamber} from '../src/game/expedition';

describe('engineer panel',()=>{
  it('uses researched movement and only lists backpack items in the active picker',()=>{
    const s=newGame();
    s.done.push('jetpack','exoskeleton');
    s.inv={coal:4,boost_cell:2};
    const html=fuelPanel(s);
    expect(html).toContain('矢量加速');
    expect(html).toContain('21 m/s');
    expect(html.match(/class="mech-slot empty"/g)).toHaveLength(7);
    expect(html).not.toContain('fuel-load-to');
    expect(chamberPicker(s,5)).toContain('data-id="coal" data-value="5"');
    expect(chamberPicker(s,6)).toContain('data-id="boost_cell"');
    expect(chamberPicker(s,6)).not.toContain('coal');
  });
  it('honors explicit indices and rejects incompatible or missing slots',()=>{
    const s=newGame();s.inv={coal:7,graphite:3};
    loadFuelChamber(s,'coal',2,0);
    loadFuelChamber(s,'coal',3,5);
    expect(s.chambers![5]?.count).toBe(3);
    expect(loadFuelChamber(s,'graphite',3,5).ok).toBe(false);
    expect(loadFuelChamber(s,'coal',2,6).ok).toBe(false);
    expect(s.inv.coal).toBe(2);
  });
  it('keeps both slots intact if the backpack is full',()=>{
    const s=newGame();s.inv={coal:1,boost_cell:1};
    loadFuelChamber(s,'coal');loadBoostChamber(s,'boost_cell');
    s.inv.iron_ore=4000;
    expect(unloadFuelChamber(s,0).ok).toBe(false);
    expect(unloadBoostChamber(s).ok).toBe(false);
    expect(s.chambers![0]?.count).toBe(1);
    expect(s.burstCount).toBe(1);
  });
});
