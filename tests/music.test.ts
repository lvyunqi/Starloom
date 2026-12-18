import { describe, expect, it } from 'vitest';
import { Score, fadeCurve, type Scene } from '../src/music/score';

const surface: Scene = {
  title:false, atlas:false, orbit:false, dyson:false, victory:false, delivered:1000, rockets:0,
};

describe('Starloom score', () => {
  it('counts a production burst across time boundaries and lets a stalled line settle', () => {
    const score = new Score();
    expect(score.update(surface,0)).toBe('dawn');
    score.update({...surface,delivered:1001},17);
    const factory = {...surface,delivered:1003};
    expect(score.update(factory,19)).toBe('dawn');
    expect(score.update(factory,24)).toBe('loom');
    expect(score.update(factory,61)).toBe('loom');
    expect(score.update(factory,65)).toBe('loom');
    expect(score.update(factory,68)).toBe('dawn');
  });

  it('ignores old save totals, isolated deliveries and title-screen altitude', () => {
    const score = new Score();
    score.update({...surface,title:true,orbit:true},0);
    expect(score.update({...surface,title:true,orbit:true},15)).toBe('dawn');
    score.update(surface,16);
    for(let n=1;n<=8;n++) {
      expect(score.update({...surface,delivered:1000+n},16+n*16)).toBe('dawn');
    }
  });

  it('ignores a glance at the atlas, brief hops and flicking the shell view', () => {
    const score = new Score();
    for (const key of ['atlas','orbit','dyson']) {
      score.update({...surface,[key]:true},2);
      expect(score.update({...surface,[key]:true},3)).toBe('dawn');
      score.update(surface,3.1);
    }
    const orbit = {...surface,orbit:true};
    score.update(orbit,8);
    expect(score.update(orbit,11)).toBe('drift');
    expect(score.update(surface,12)).toBe('drift');
    expect(score.update(surface,15)).toBe('dawn');
    const dyson = {...surface,dyson:true};
    score.update(dyson,20);
    expect(score.update(dyson,22)).toBe('sails');
  });

  it('keeps a single cue over repeated launches and both victories', () => {
    const score = new Score();
    score.launch(1);
    expect(score.update(surface,1)).toBe('sails');
    score.launch(24);
    expect(score.update(surface,39)).toBe('sails');
    score.update({...surface,atlas:true},40);
    expect(score.update({...surface,atlas:true},44)).toBe('drift');
    score.victory(45);
    expect(score.update({...surface,victory:true},45)).toBe('sails');
    expect(score.update(surface,69)).toBe('sails');
    score.update(surface,72);
    expect(score.update(surface,76)).toBe('dawn');
    expect(score.update({...surface,rockets:1},80)).toBe('sails');
    score.victory(85);
    expect(score.update({...surface,victory:true},118)).toBe('sails');
  });

  it('keeps overlap below unity without a silent dip', () => {
    const a = fadeCurve(true), b = fadeCurve(false);
    expect([a[0],b[0],a[64],b[64]]).toEqual([0,1,1,0]);
    for (let i=1;i<a.length;i++) {
      expect(a[i]).toBeGreaterThan(a[i-1]);
      expect(a[i]+b[i]).toBeLessThanOrEqual(1.00001);
      expect(Math.hypot(a[i],b[i])).toBeGreaterThan(.6);
    }
  });
});
