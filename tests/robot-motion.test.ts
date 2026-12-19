import {it,expect} from 'vitest';
import {Gait,hipHeight,legPose,shin,thigh} from '../src/render3d/robotMotion';

it('keeps the supporting sole planted and clears the ground with the opposite boot',()=>{
  for(const weight of [.25,.6,1])for(let i=0;i<=100;i++){
    const phase=Math.PI*i/100;
    const height=(p:number)=>{
      const {hip,knee,ankle,drop}=legPose(p,weight,0);
      if(p<=Math.PI)expect(hip+knee+ankle).toBeCloseTo(0);
      return hipHeight-drop-thigh*Math.cos(hip)-shin*Math.cos(hip+knee)-.4;
    };
    expect(height(phase)).toBeCloseTo(0,5);
    expect(height(phase+Math.PI)).toBeCloseTo(.68*weight*Math.sin(phase)**2,5);
  }
});

it('keeps the last phase during release and cushions ground contact once',()=>{
  const g=new Gait();
  g.update(.1,1.45,9.5,.8,false);
  const walking=g.weight;
  expect(g.steer).toBeGreaterThan(0);
  g.update(.05,0,0,0,false);
  expect(g.phase).toBe(1.45);
  expect(g.weight).toBeLessThan(walking);
  expect(g.weight).toBeGreaterThan(.2);
  expect(g.landing).toBe(0);
  g.update(.1,0,0,0,true);
  g.update(.09,0,0,0,false);
  expect(g.landing).toBeGreaterThan(.95);
  expect(legPose(0,0,g.landing).knee).toBeGreaterThan(legPose(0,0,0).knee);
  g.update(.7,0,0,0,false);
  expect(g.landing).toBeLessThan(.01);
});
