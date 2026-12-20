// Short mono samples, synthesized once per cue. A single jet texture serves both engines.
export const sampleRate=24000;
const durations={jet:2,laser:.29,rail:.084,belt:.32,place:.46,anchor:.21,latch:.33,recycle:.35,research:1.85,craft:.24,land:.28};
export type Sound=keyof typeof durations;

const TAU=Math.PI*2;
const researchNotes=[392,587.33,739.99,987.77,1174.66];
const tone=(t:number,hz:number,life:number,delay=0,bend=0)=>{
  const x=t-delay;
  return x<0?0:Math.sin(TAU*(hz*x+bend*(1-Math.exp(-x*34))))*Math.exp(-x/life)*Math.min(1,x*600);
};
const snap=(t:number,air:number,mid:number,delay:number,life=.016)=>
  t<delay?0:(air-mid)*Math.exp(-(t-delay)/life);
const click=(t:number,air:number,mid:number,hz:number,at:number)=>
  .31*snap(t,air,mid,at)+.17*tone(t,hz,.024,at,2)+.055*tone(t,hz*2.71,.042,at);

export function renderSound(id:Sound) {
  const samples=new Float32Array(Math.round(sampleRate*durations[id]));
  let seed=451,low=0,mid=0,air=0,body=0,rumble=0,pressure=0;
  for(let i=0;i<samples.length;i++){
    const t=i/sampleRate;
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    const noise=seed/2147483648-1;
    low+=.045*(noise-low);
    mid+=.19*(noise-mid);
    air+=.63*(noise-air);
    body+=.066*(low-body);
    rumble+=.009*(body-rumble);
    if(id==='jet') {
      // Correlated turbulent bands, with irregular pressure gusts instead of a tonal carrier.
      pressure+=.0011*(noise-pressure);
      const exhaust=(body-rumble)*1.12+(low-body)*.47+(mid-low)*.12+(air-mid)*.025;
      samples[i]=exhaust*(.84+.16*Math.tanh(pressure*60));
      continue;
    }
    // Short damped cabinet and contact noises. The second strike is a lighter catch.
    const hit=(at:number,mass:number,life:number)=>{
      const x=t-at;
      return x<0?0:((body-rumble)*mass*1.6+(mid-low)*.44)*Math.exp(-x/life)+
        .27*snap(t,air,mid,at,.006)+mass*(.105*tone(t,113,.034,at)+.055*tone(t,182,.022,at));
    };
    let v=0;
    switch(id){
      case 'laser': v=.085*(air-mid)*Math.sin(Math.PI*t/durations.laser)+.04*tone(t,346,.056);break;
      case 'rail': v=.62*hit(0,.26,.014);break;
      case 'belt': v=.82*hit(0,.67,.029)+.49*hit(.041,.48,.012);break;
      case 'place': v=hit(0,1.22,.06)+.37*hit(.067,.68,.035)+.16*hit(.091,.35,.01);break;
      case 'land': v=.24*tone(t,76,.05,0,4)+.19*snap(t,air,mid,.01,.045)+.42*click(t,air,mid,190,.045);break;
      case 'anchor': v=.89*hit(0,.44,.021);break;
      case 'latch': v=.62*hit(0,.36,.012)+hit(.026,.86,.035);break;
      case 'recycle': v=click(t,air,mid,503,0)+click(t,air,mid,235,.063)+.14*tone(t,98,.06,.089,6);break;
      case 'craft': v=.08*tone(t,740,.05)+.08*tone(t,988,.048,.055);break;
      case 'research':
        for(let j=0;j<researchNotes.length;j++){
          const hz=researchNotes[j],at=j*.093;
          v+=.13*tone(t,hz,.36,at)+.045*tone(t,hz*2.003,.18,at)+.033*tone(t,hz*.999,.31,at+.174);
        }
        break;
    }
    samples[i]=v*Math.min(1,i/28,(samples.length-i)/400);
  }
  if(id==='jet'){
    const n=Math.round(.08*sampleRate);
    for(let i=0;i<n;i++){
      const j=samples.length-n+i;
      samples[j]+=(samples[i]-samples[j])*(i/n);
    }
    return samples.slice(n);
  }
  return samples;
}
