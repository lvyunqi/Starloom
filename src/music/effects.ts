import {renderSound,sampleRate,type Sound} from './timbres';

export type Cue=Exclude<Sound,'jet'>|'rocket';
type Voice={source:AudioBufferSourceNode,gain:GainNode};
export class Effects {
  private buffers=new Map<Sound,AudioBuffer>();
  private active=new Set<Voice>();
  private ready=new Map<Cue,number>();
  private engine?:Voice;
  private intensity=0;
  constructor(private ctx:AudioContext,private output:GainNode) {}

  private voice(id:Sound) {
    let buffer=this.buffers.get(id);
    if(!buffer){
      const data=renderSound(id);
      buffer=this.ctx.createBuffer(1,data.length,sampleRate);
      buffer.getChannelData(0).set(data);
      this.buffers.set(id,buffer);
    }
    const source=this.ctx.createBufferSource(),gain=this.ctx.createGain();
    source.buffer=buffer;
    source.connect(gain).connect(this.output);
    const voice={source,gain};
    this.active.add(voice);
    source.onended=()=>{
      this.active.delete(voice);
      source.disconnect();gain.disconnect();
    };
    return voice;
  }

  play(id:Cue) {
    const t=this.ctx.currentTime;
    if(t<(this.ready.get(id)??0) || this.active.size>=10)return;
    this.ready.set(id,t+(id==='rocket'?1.4:id==='craft'?.6:id==='rail'?.067:.11));
    const {source,gain}=this.voice(id==='rocket'?'jet':id);
    if(id==='rocket'){
      source.playbackRate.setValueAtTime(.68,t);
      source.playbackRate.linearRampToValueAtTime(1.18,t+.72);
      source.playbackRate.linearRampToValueAtTime(.88,t+1.65);
      gain.gain.setValueAtTime(0,t);
      gain.gain.linearRampToValueAtTime(.94,t+.064);
      gain.gain.exponentialRampToValueAtTime(.001,t+1.74);
    }else if(['rail','place','belt','anchor','latch','laser'].includes(id)){
      source.playbackRate.value=.92+.15*Math.random();
      gain.gain.value=.84+.13*Math.random();
    }
    source.start(t);
  }

  drive(load:number){
    const now=this.ctx.currentTime;
    if(!load){
      if(this.engine){
        const {source,gain}=this.engine;
        gain.gain.setTargetAtTime(0,now,.052);
        source.stop(now+.3);
        this.engine=undefined;
        this.intensity=0;
      }
      return;
    }
    if(this.engine && Math.abs(this.intensity-load)<.015)return;
    this.intensity=load;
    if(!this.engine){
      this.engine=this.voice('jet');
      this.engine.gain.gain.value=0;
      this.engine.source.loop=true;
      this.engine.source.start();
    }
    this.engine.source.playbackRate.setTargetAtTime(.69+.64*load,now,.13);
    this.engine.gain.gain.setTargetAtTime(.12+.57*load,now,.065);
  }

  clear(immediate=false){
    this.engine=undefined;
    this.ready.clear();
    for(const {source,gain} of this.active){
      if(immediate){
        source.stop();gain.disconnect();
        continue;
      }
      gain.gain.cancelScheduledValues(0);
      gain.gain.setTargetAtTime(0,this.ctx.currentTime,.008);
      source.stop(this.ctx.currentTime+.045);
    }
    this.active.clear();
  }
}
