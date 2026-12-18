import {describe,expect,it} from 'vitest';
import {newGame} from '../src/game/sim';
import {burn,fuelMJ,flightProfile,loadFuelChamber,solarRecharge,unloadFuelChamber} from '../src/game/expedition';

describe('shared mech fuel chambers and solar recharge',()=>{
  it('loads up to six single-fuel compartments with a 99-item cap',()=>{
    const s=newGame();s.inv.coal=140;
    expect(loadFuelChamber(s,'coal',99)).toMatchObject({ok:true,loaded:99});
    expect(s.chambers![0]).toEqual({id:'coal',count:99});
    expect(loadFuelChamber(s,'coal',20)).toMatchObject({ok:false,loaded:0});
    expect(s.inv.coal).toBe(41);
    expect(unloadFuelChamber(s,0,10)).toEqual({ok:true,unloaded:10});
    expect(s.chambers![0]).toEqual({id:'coal',count:89});
  });

  it('burns catalog fuel energy from the mech core before becoming stranded',()=>{
    const s=newGame();s.charge=0;s.chambers![0]={id:'rod',count:1};
    expect(fuelMJ.rod).toBe(1440);
    expect(burn(s,2,false)).toBe(true);
    expect(s.core).toEqual({id:'rod',mj:1438});
    expect(s.chambers![0]).toBeNull();
  });

  it('recharges only within the tier capacity and scales with surface light',()=>{
    const s=newGame();s.charge=0;
    expect(solarRecharge(s,10,1)).toBeCloseTo(3.5);
    expect(solarRecharge(s,10,0)).toBe(0);
    s.charge=flightProfile(s).capacity-.1;
    expect(solarRecharge(s,10,1)).toBeCloseTo(.1);
    expect(s.charge).toBe(flightProfile(s).capacity);
  });
});
