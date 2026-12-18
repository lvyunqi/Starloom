import {describe,expect,it} from 'vitest';
import {newGame} from '../src/game/sim';
import {burn} from '../src/game/expedition';
import {FLIGHT_TIERS} from '../src/game/data';
import {ATMOSPHERE_HEIGHT, BURST_FACTOR, clearsGravity, coastDirection, CRUISE_MW, descentSpeed, flightStep, stopped} from '../src/game/flight';
import {escapeSpeed, gravity, MAX_PARCELS, orbitalProfile, orbitPoint, parcelDistance, recoverParcel, releaseParcel} from '../src/game/orbit';
import {makeEnvelope,parseEnvelope,validateEnvelope} from '../src/save/envelope';

const climb={east:0,north:0,up:1};
const orbit={epoch:0,lat:0,lon:1,offset:0};
const view={yaw:0,pitch:.46,dist:170};
describe('powered flight',()=>{
  it('shares a single speed limit across all axes at every upgrade level',()=>{
    FLIGHT_TIERS.forEach((profile,tier)=>{
      for(const mode of ['cruise','fast','burst']) {
        let velocity=stopped();
        for(let i=0;i<100;i++){
          const step=flightStep(velocity,{east:1,north:-1,up:1},tier,.05,mode==='fast',mode==='burst',800);
          velocity=step.velocity;
          expect(step.power).toBeLessThanOrEqual(profile.peak);
        }
        const cap=mode==='cruise'?profile.cruise:mode==='fast'?profile.speed:profile.speed*BURST_FACTOR;
        expect(Math.hypot(...Object.values(velocity))).toBeCloseTo(cap,4);
      }
    });
  });

  it('can exit the gravity well on the starter charge and eases off at cruise',()=>{
    const s=newGame();
    let v=stopped(),alt=0;
    const power:number[]=[];
    for(let i=0;i<600;i++){
      const step=flightStep(v,climb,0,.05,true,false,alt);
      v=step.velocity;
      alt+=v.up*.05;
      expect(burn(s,.05,step.power)).toBe(true);
      power.push(step.power);
    }
    expect(clearsGravity(alt,v.up,v.up,true)).toBe(true);
    expect(s.charge).toBeGreaterThan(55);
    expect(power[0]).toBeGreaterThan(power[14]);
    expect(power[14]).toBeGreaterThan(power[40]);
    expect(power.at(-1)).toBeCloseTo(CRUISE_MW,6);
  });

  it('requires intentional acceleration through escape speed and rejects falling and altitude alone',()=>{
    const alt=orbitalProfile().altitude,v=escapeSpeed(alt);
    expect(v).toBeCloseTo(orbitalProfile().speed*Math.SQRT2);
    expect(clearsGravity(alt,v,0,true)).toBe(true);
    expect(clearsGravity(alt,v-.01,0,true)).toBe(false);
    expect(clearsGravity(alt,v,0,false)).toBe(false);
    expect(clearsGravity(alt,v,-1,true)).toBe(false);
    expect(clearsGravity(ATMOSPHERE_HEIGHT-1,28,28,true)).toBe(false);
    expect(clearsGravity(1000,0,0,true)).toBe(false);
  });

  it('keeps speed after release and restores outward flight from save',()=>{
    let v={east:24,north:0,up:0},alt=260;
    for(let i=0;i<200;i++){
      v=flightStep(v,coastDirection(v,alt,.05),0,.05,false,false,alt,true).velocity;
      alt+=v.up*.05;
    }
    expect(alt).toBeGreaterThan(260);
    expect(Math.hypot(v.east,v.north,v.up)).toBeCloseTo(24,3);
    const env=makeEnvelope(newGame(),{...view,alt,flying:true,drift:v});
    expect(validateEnvelope(env).ok).toBe(true);
    env.view!.drift!.east=999;
    expect(validateEnvelope(env).ok).toBe(false);
  });

  it('uses only active drive time, preserving a partly spent cell',()=>{
    const s=newGame();
    s.burstCell='boost_cell';s.burstCount=2;
    burn(s,3,1);
    expect(s.burstCount).toBe(2);
    burn(s,4,1,true);
    burn(s,10,CRUISE_MW);
    expect(s.boostLeft).toBe(11);
    burn(s,11,1,true);
    expect([s.boostLeft,s.burstCount]).toEqual([0,1]);
  });

  it('clears an exhausted fuel core so the flight save stays valid',()=>{
    const s=newGame();s.charge=0;s.core={id:'coal',mj:.05};
    expect(burn(s,.05,1)).toBe(false);
    expect(s.core).toBeUndefined();
    expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
  });

  it('decreases gravity with squared radius and slows down before landing',()=>{
    expect(gravity(640)).toBeCloseTo(gravity(0)/4,10);
    expect(escapeSpeed(640)).toBeCloseTo(escapeSpeed(0)/Math.SQRT2,10);
    expect(descentSpeed(10,0,28,.1)).toBeLessThan(descentSpeed(600,0,28,.1));
    expect(descentSpeed(10,0,28,.1,true)).toBeCloseTo(-gravity(10)*.1,9);
    expect(descentSpeed(.5,-25,28,.1)).toBeGreaterThan(-6);
  });
});

describe('synchronous flight',()=>{
  it('balances gravity and centripetal acceleration for different seeds',()=>{
    const a=newGame(47),b=newGame(111);
    expect(orbitalProfile(a).period).not.toBe(orbitalProfile(b).period);
    for(const s of [a,b]){
      const profile=orbitalProfile(s);
      expect(profile.period).toBeCloseTo(25*s.galaxy!.systems[0].planets[0].rotationHours!);
      expect(profile.speed**2/profile.radius).toBeCloseTo(gravity(profile.altitude),9);
      const at=(t:number)=>orbitPoint(orbit,t,profile);
      at(123).forEach((x,i)=>expect(x).toBeCloseTo(at(0)[i],8));
      const inclined={...orbit,lat:.7};
      expect(orbitPoint(inclined,profile.period/2,profile)[1]).toBeCloseTo(-orbitPoint(inclined,0,profile)[1]);
    }
  });
  it('keeps formation through save and reload, with no duplicate inventory',()=>{
    const s=newGame();
    const track={...orbit,lat:.6};
    s.inv.coal=1;
    expect(releaseParcel(s,track,'coal')).toBe(true);
    expect(releaseParcel(s,track,'coal')).toBe(false);
    const distance=parcelDistance(s,track,s.parcels![0]);
    const saved=makeEnvelope(s,{...view,alt:orbitalProfile(s).altitude,flying:true,orbit:track});
    const parsed=parseEnvelope(JSON.stringify(saved));
    if(!parsed.ok || !parsed.env)throw Error('Invalid save');
    const {game,view:restored}=parsed.env;
    game.time+=7300;
    expect(parcelDistance(game,restored!.orbit!,game.parcels![0])).toBeCloseTo(distance,7);
    expect(recoverParcel(game,{...track,lon:3},0)).toBe(false);
    expect(recoverParcel(game,track,0)).toBe(true);
    expect(recoverParcel(game,track,0)).toBe(false);
    expect(game.inv.coal).toBe(1);
  });
  it('enforces capacity on release and recovery',()=>{
    const s=newGame();s.inv.coal=MAX_PARCELS+1;
    for(let i=0;i<MAX_PARCELS;i++)expect(releaseParcel(s,orbit,'coal')).toBe(true);
    expect(releaseParcel(s,orbit,'coal')).toBe(false);
    expect(s.inv.coal).toBe(1);
    s.inv={iron_ore:4000};
    expect(recoverParcel(s,orbit,0)).toBe(false);
    expect(s.parcels).toHaveLength(MAX_PARCELS);
  });
  it('accepts old ground saves and rejects invalid altitude, tracks and cargo',()=>{
    const env=makeEnvelope(newGame(),view);
    expect(validateEnvelope(env).ok).toBe(true);
    for(const patch of [{alt:-1},{alt:Infinity},{alt:12,flying:true,orbit:{...orbit,lat:4}}]){
      expect(validateEnvelope({...env,view:{...view,...patch}}).ok).toBe(false);
    }
    expect(validateEnvelope({...env,game:{...env.game,parcels:[{...orbit,id:'bogus'}]}}).ok).toBe(false);
  });
});
