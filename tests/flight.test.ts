import {describe,expect,it} from 'vitest';
import {newGame} from '../src/game/sim';
import {burn} from '../src/game/expedition';
import {FLIGHT_TIERS} from '../src/game/data';
import {ATMOSPHERE_HEIGHT, BURST_FACTOR, baseFlightPower, flightPower, orbitalFlightPower, clearsGravity, coastDirection, CRUISE_MW, descentSpeed, flightStep, skimVelocity, SKIM_HEIGHT, stopped} from '../src/game/flight';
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
    for(let i=0;i<2000;i++){
      const step=flightStep(v,climb,0,.05,true,false,alt);
      v=step.velocity;
      alt+=v.up*.05;
      expect(burn(s,.05,step.power)).toBe(true);
      power.push(step.power);
    }
    expect(clearsGravity(alt,v.up,v.up,true)).toBe(true);
    expect(s.charge).toBeGreaterThan(50);
    expect(power[0]).toBeGreaterThan(power[40]);
    expect(power[14]).toBeGreaterThan(power[40]);
    expect(power.at(-1)).toBeCloseTo(baseFlightPower(28,0,true),8);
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

  it('falls when thrust is released in gravity and consumes only base power while coasting',()=>{
    const alt=120;
    const falling=flightStep(stopped(),stopped(),0,.05,false,false,alt);
    expect(falling.velocity.up).toBeLessThan(0);
    expect(falling.power).toBeCloseTo(baseFlightPower(-falling.velocity.up,0,true),10);
    const space=flightStep(stopped(),stopped(),0,.05,false,false,20000);
    expect(space.velocity.up).toBeLessThan(0);
    expect(Math.abs(space.velocity.up)).toBeLessThan(.001);
    expect(space.power).toBeGreaterThan(0);
    expect(flightStep(stopped(),stopped(),0,.05,false,false,20000,true).power).toBe(0);
  });

  it('lands from the atmosphere in a short controlled descent and holds a low surf hover',()=>{
    let alt=ATMOSPHERE_HEIGHT,up=0,elapsed=0;
    while(alt>0&&elapsed<5){
      up=descentSpeed(alt,up,FLIGHT_TIERS[0].speed,1/60);
      alt=Math.max(0,alt+up/60);
      elapsed+=1/60;
    }
    expect(alt).toBe(0);
    expect(elapsed).toBeLessThan(2.8);
    expect(Math.abs(up)).toBeLessThan(1.2);
    let hover=0,hoverAlt=0;
    for(let i=0;i<90;i++){
      hover=skimVelocity(hoverAlt,hover,1/60);
      hoverAlt+=hover/60;
    }
    expect(hoverAlt).toBeCloseTo(SKIM_HEIGHT,1);
    expect(skimVelocity(SKIM_HEIGHT,0,1/60)).toBe(0);
  });

  it('charges more power for stronger acceleration and returns to base while moving steadily',()=>{
    const cruise=flightStep(stopped(),{east:1,north:0,up:0},0,.05,false,false,100);
    const boost=flightStep(stopped(),{east:1,north:0,up:0},0,.05,true,false,100);
    expect(boost.power).toBeGreaterThan(cruise.power);
    const steady=flightStep({east:22,north:0,up:0},{east:1,north:0,up:0},0,.05,false,false,100);
    expect(steady.power).toBeCloseTo(CRUISE_MW,5);
  });

  it('draws speed-dependent base power and bills only positive drive acceleration',()=>{
    FLIGHT_TIERS.forEach(({cruise,peak,speed},tier)=>{
      const base=baseFlightPower(cruise,tier,true);
      expect(base).toBeCloseTo(.072,10);
      expect(baseFlightPower(0,tier,true)).toBeCloseTo(.024,10);
      expect(baseFlightPower(speed,tier,false)).toBeGreaterThan(base);
      expect(flightPower(cruise+1,cruise,.1,tier,true)).toBe(base);
      expect(flightPower(cruise,cruise,.1,tier,true)).toBe(base);
      const low=flightPower(cruise-.1,cruise,.1,tier,true);
      expect(low).toBeGreaterThan(base);
      expect(flightPower(cruise-.5,cruise,.1,tier,true)).toBeGreaterThan(low);
      expect(flightPower(0,cruise,.1,tier,true)).toBeCloseTo(peak,10);
    });
  });

  it('can turn all the way around in space without losing speed',()=>{
    let v={east:24,north:0,up:0};
    for(let i=0;i<200;i++){
      const step=flightStep(v,{east:-1,north:0,up:0},0,.05,false,false,1800,true);
      v=step.velocity;
      expect(Math.hypot(...Object.values(v))).toBeCloseTo(24,8);
      expect(step.power).toBeCloseTo(baseFlightPower(24,0,false),8);
    }
    expect(v.east).toBeCloseTo(-24,5);
  });

  it('coasts at synchronous orbital speed without thrust or fuel burn',()=>{
    const profile=orbitalProfile(newGame());
    const cruise=profile.speed;
    for(const speed of [cruise,cruise+8,FLIGHT_TIERS[0].speed]){
      expect(orbitalFlightPower(false,speed,cruise,.05,0)).toBe(0);
    }
    expect(orbitalFlightPower(true,cruise,cruise+.5,.05,0))
      .toBeCloseTo(flightPower(cruise,cruise+.5,.05,0,true),10);
    const game=newGame();
    const charge=game.charge;
    for(let i=0;i<1200;i++)expect(burn(game,.05,orbitalFlightPower(false,cruise,cruise,.05,0))).toBe(true);
    expect(game.charge).toBe(charge);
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
    expect(gravity(768)).toBeCloseTo(gravity(0)/4,10);
    expect(escapeSpeed(768)).toBeCloseTo(escapeSpeed(0)/Math.SQRT2,10);
    expect(descentSpeed(10,0,28,.1)).toBeLessThan(descentSpeed(600,0,28,.1));
    expect(descentSpeed(10,0,28,.1,true)).toBeCloseTo(-gravity(10)*.1,9);
    expect(descentSpeed(.5,-25,28,.1)).toBeGreaterThan(-6);
  });
});

describe('synchronous flight',()=>{
  it('balances gravity and centripetal acceleration for different seeds',()=>{
    const a=newGame(47),b=newGame(111);
    expect(orbitalProfile(a).period).not.toBe(orbitalProfile(b).period);
    for(const hours of [18,20,24,27,29]){
      const game=newGame(2468);
      game.galaxy!.systems[0].planets[0].rotationHours=hours;
      const profile=orbitalProfile(game);
      expect(profile.altitude).toBeGreaterThan(0);
      expect(profile.altitude).toBeLessThan(600);
      expect(profile.period).toBeCloseTo(25*hours,8);
      expect(profile.speed**2/profile.radius).toBeCloseTo(gravity(profile.altitude),9);
    }
    for(const s of [a,b]){
      const profile=orbitalProfile(s);
      expect(profile.period).toBeCloseTo(25*s.galaxy!.systems[0].planets[0].rotationHours!);
      expect(profile.speed**2/profile.radius).toBeCloseTo(gravity(profile.altitude),9);
      expect(escapeSpeed(profile.altitude)).toBeLessThan(FLIGHT_TIERS[0].speed);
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
