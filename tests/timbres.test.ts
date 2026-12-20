import {describe,expect,it} from 'vitest';
import {renderSound,sampleRate,type Sound} from '../src/music/timbres';

describe('procedural sound effects',()=>{
  const sounds:Sound[]=['jet','laser','rail','belt','place','anchor','latch','recycle','research','craft','land'];
  it('synthesizes finite, bounded samples for every game cue',()=>{
    for(const id of sounds){
      const samples=renderSound(id);
      expect(samples.length).toBeGreaterThan(1000);
      const peak=samples.reduce((p,x)=>Math.max(p,Math.abs(x)),0);
      expect(peak).toBeGreaterThan(.02);
      expect(peak).toBeLessThanOrEqual(.921);
    }
    expect(renderSound('jet').length).toBe(Math.round(1.92*sampleRate));
  });
  it('keeps the thruster loop smooth across its wrap point',()=>{
    const samples=renderSound('jet');
    expect(Math.abs(samples[0]-samples.at(-1)!)).toBeLessThan(.02);
    expect(Math.max(...[...samples.slice(0,100),...samples.slice(-100)])).toBeLessThan(.45);
  });
});
