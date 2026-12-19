// Model units. The sole is 0.4 below the ankle. A step ends at every
// multiple of pi, matching the footstep scheduler.
export const hipHeight=3.48, thigh=1.43, shin=1.65;
export function legPose(phase:number,walk:number,landing:number) {
  const p=(phase/Math.PI)%2;
  const travel=1.57*walk;
  const swing=Math.max(0,-Math.sin(phase));
  const z=travel*(p<=1?1-2*p:-Math.cos(Math.PI*(p-1)));
  const lift=.68*walk*swing*swing;
  // Sink as the legs spread so that the stance foot stays on the surface.
  const drop=.08+.44*landing+.47*walk*walk*Math.cos(phase)**2;
  const down=thigh+shin-drop-lift;
  const knee=Math.acos(Math.min(1,(down*down+z*z-thigh*thigh-shin*shin)/(2*thigh*shin)));
  const hip=-Math.atan2(z,down)-Math.atan2(shin*Math.sin(knee),thigh+shin*Math.cos(knee));
  const ankle=-hip-knee+.25*walk*swing*swing*Math.cos(phase);
  return {hip,knee,ankle,drop};
}

export const damp=(current:number,target:number,dt:number,rate:number)=>
  current+(target-current)*(1-Math.exp(-dt*rate));

export class Gait {
  phase=0;
  weight=0;
  steer=0;
  landing=0;
  private wasAir=false;
  private landingAge=1;

  update(dt:number,phase:number,rate:number,turn:number,air:boolean) {
    // Preserve the last stride while the gameplay/audio clock resets.
    if(rate>0)this.phase=phase;
    const stride=rate>0 ? .28+.72*Math.min(1,(rate-5)/4.5) : 0;
    this.weight=damp(this.weight,stride,dt,rate?14:12);
    this.steer=damp(this.steer,rate?Math.max(-1,Math.min(1,turn)):0,dt,10);
    if(this.wasAir&&!air)this.landingAge=0;
    this.wasAir=air;
    this.landingAge+=dt;
    const t=this.landingAge/.087;
    this.landing=air||this.landingAge>=1?0:t*Math.exp(1-t);
  }
}
