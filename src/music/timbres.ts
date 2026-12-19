// Short mono samples, synthesized once per cue. A single jet texture serves both engines.
export const sampleRate=24000;
const durations={jet:2,rail:.084,belt:.32,place:.46,anchor:.21,latch:.33,recycle:.35,research:1.85,craft:.24,land:.28};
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
  let seed=451,low=0,mid=0,air=0;
  for(let i=0;i<samples.length;i++){
    const t=i/sampleRate;
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    const noise=seed/2147483648-1;
    low+=.045*(noise-low);
    mid+=.19*(noise-mid);
    air+=.63*(noise-air);
    if(id==='jet') {
      const pulse=.5+.5*Math.sin(TAU*19*t+1.8*Math.sin(TAU*2*t));
      const body=Math.sin(TAU*68*t+.46*Math.sin(TAU*3*t))+.42*Math.sin(TAU*137*t);
      const whistle=Math.sin(TAU*620*t+8*Math.sin(TAU*3.5*t));
      samples[i]=(.084*body+low*.9+(mid-low)*.26+(.14*(air-mid)+.027*whistle)*pulse)*(.78+.22*pulse);
      continue;
    }
    let v=0;
    switch(id){
      case 'rail': v=.55*click(t,air,mid,620,0);break;
      case 'belt': v=click(t,air,mid,440,0)+click(t,air,mid,552,.056)+click(t,air,mid,740,.106)+.18*tone(t,128,.05,.1,4);break;
      case 'place': v=.38*tone(t,84,.09,0,5)+.27*snap(t,air,mid,0,.05)+click(t,air,mid,312,.074)+.45*click(t,air,mid,710,.127);break;
      case 'land': v=.24*tone(t,76,.05,0,4)+.19*snap(t,air,mid,.01,.045)+.42*click(t,air,mid,190,.045);break;
      case 'anchor': v=click(t,air,mid,391,0)+.11*tone(t,587,.048,.032);break;
      case 'latch': v=click(t,air,mid,784,0)+.16*tone(t,1175,.06,.038)+.14*tone(t,196,.05,.045,2);break;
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
