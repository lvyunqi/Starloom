import {PAL as P,box,rbox,cyl,torus,merge,horizontal,sides} from './parts';
import type {BufferGeometry} from 'three';

// All three buildings use the same industrial coupler. The inner opening
// is wider than a parcel. Only the illuminated upper lip is emissive.
export function gateBank(depth:number,step:number) {
  const body:BufferGeometry[]=[],light:BufferGeometry[]=[];
  for(let i=0;i<4;i++) for(const x of [-step,0,step]) {
    const yaw=i*Math.PI/2;
    body.push(...[
      box(2.38,2.24,.43,P.steel,[x,1.42,depth-.25]),
      box(2.1,2.02,.3,P.charcoal,[x,1.34,depth-.12]),
      box(1.79,1.68,.1,0x070f18,[x,1.31,depth+.01]),
      ...sides.map(sign=>box(.12,1.82,.24,P.copper,[x+sign*.98,1.32,depth+.04])),
      box(2.12,.19,.57,P.silver,[x,.48,depth+.08]),
    ].map(g=>g.rotateY(yaw)));
    light.push(box(1.56,.12,.14,0x61edfa,[x,2.23,depth+.11],undefined,2.15).rotateY(yaw));
  }
  return {body,light};
}

export function alloyStore() {
  const gates=gateBank(4.62,Math.PI);
  const body=[
    rbox(9.1,4.38,9.1,0x334352,[0,2.36,0]),
    rbox(9.48,.42,9.48,0x748899,[0,.26,0]),
    rbox(9.5,.56,9.5,P.silver,[0,4.51,0]),
    rbox(8.7,.27,8.7,P.dark,[0,4.85,0]),
    ...sides.map(s=>rbox(3.87,.22,7.85,0x768b9c,[2.03*s,5,0])),
    ...gates.body
  ];
  const light=gates.light;
  for(let i=0;i<4;i++) {
    const a=i*Math.PI/2;
    body.push(...[
      box(7.9,.75,.18,P.dark,[0,3.48,4.56]),
      ...[-2,-1,0,1,2].map(x=>box(1.22,.32,.19,P.steel,[x*1.49,3.48,4.59])),
      rbox(.68,4.38,.68,P.steel,[4.32,2.46,4.32]),
      box(.88,.32,.86,P.amber,[4.25,4.97,4.25]),
      ...[-1,0,1].map(k=>box(.92,.06,.12,P.dark,[2.99,5.12,k*.38])),
    ].map(g=>g.rotateY(a)));
    light.push(box(1.3,.08,.24,P.cyan,[0,5.03,4.16],undefined,2.2).rotateY(a));
  }
  body.push(cyl(1.45,1.5,.16,P.dark,[0,5.09,0],undefined,8),cyl(.96,1,.11,P.silver,[0,5.21,0],undefined,8));
  return [merge(body),merge(light)];
}

export function assemblyCell() {
  const gates=gateBank(10.72,Math.PI*2);
  const body=[
    rbox(21.7,.62,21.7,P.gunmetal,[0,.31,0]),
    rbox(21.18,2.48,21.18,0x233344,[0,1.62,0]),
    rbox(21.6,.45,21.6,0x8697a6,[0,2.95,0]),
    rbox(20.84,.84,20.84,0x19374b,[0,3.48,0]),
    rbox(19.96,.3,19.96,P.steel,[0,4.03,0]),
    cyl(8.52,8.75,.62,P.dark,[0,4.45,0],undefined,32),
    cyl(7.32,7.48,.52,P.gunmetal,[0,4.98,0],undefined,32),
    torus(6.35,.34,P.silver,[0,5.28,0],horizontal,1,6,32),
    cyl(4.93,5.64,.71,P.charcoal,[0,5.49,0],undefined,24),
    cyl(3.8,4.23,.78,P.steel,[0,5.98,0],undefined,12),
    cyl(2.9,3.4,.54,P.navy,[0,6.55,0],undefined,12),
    ...gates.body
  ];
  const light=[...gates.light,torus(7.8,.11,P.cyan,[0,4.91,0],horizontal,2.35,5,40),
    torus(2.3,.19,0x80ecd6,[0,6.94,0],horizontal,2.6)];
  for(let i=0;i<4;i++) {
    const a=i*Math.PI/2;
    body.push(...[
      rbox(3.7,4.18,3.7,P.gunmetal,[8.09,6.1,8.09]),
      rbox(3.3,.73,3.3,0xd5dcd9,[8.09,8.3,8.09]),
      cyl(.96,1.08,.33,P.copper,[8.09,8.78,8.09],undefined,8),
      ...sides.map(s=>box(11.5,.5,.4,P.light,[0,4.78,9.12+s*.45])),
      rbox(4.48,.84,2.4,0xc88232,[0,5.4,9.14]),
      ...sides.map(s=>box(.38,2.42,.6,P.dark,[s*1.4,6.61,9.14])),
      box(3.4,.7,.86,P.silver,[0,7.84,9.14]),
      ...[-2,-1,0,1,2].map(k=>box(.24,.16,1.66,P.slate,[k*.5,5.9,9.12])),
      ...sides.map(s=>box(1.65,3.47,1,P.steel,[s*9.37,2.22,10.15])),
    ].map(g=>g.rotateY(a)));
    light.push(box(9.5,.19,.2,P.cyan,[0,3.52,10.43],undefined,2.35).rotateY(a),
      box(2.22,.23,.42,P.amber,[0,7.87,8.76],undefined,2.1).rotateY(a));
  }
  return [merge(body),merge(light)];
}


export function gradeFrame(type:'assembler'|'smelter',grade:2|3){
  const paint=grade===2?0x23c4ec:0xffaf34;
  const pieces:BufferGeometry[]=[];
  for(let i=0;i<4;i++){
    const a=Math.PI*i/2;
    const fins=grade===2?[-.66,.66]:[-1,0,1];
    pieces.push(...(type==='assembler'?[
      rbox(3.6,.6,3.6,paint,[8.09,9.05,8.09]),
      ...fins.map(d=>box(.52,grade===2?.92:1.62,3.08,P.silver,[8.09+d,9.53,8.09])),
      box(12,.68,.32,paint,[0,4.9,10.12])
    ]:[
      box(6,.47,.37,paint,[0,5.62,3.14]),
      ...fins.map(d=>box(.39,grade===2?1.9:2.48,.6,paint,[d+1.95,4.22,3.46]))
    ]).map(g=>g.rotateY(a)));
  }
  if(type==='smelter')for(let j=0;j<grade;j++)
    pieces.push(cyl(1.42,1.42,.51,paint,[-2.2,7.1+j*.84,-2.2],undefined,16));
  return merge(pieces);
}
