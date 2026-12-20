import * as T from 'three';
import {PAL,box,rbox,cyl,torus,horizontal,merge,sides,paint} from './parts';
import {LAB_HEIGHT} from './storey';

// V12, one floor. Model units are half world units. Keep the 4×4 footprint
// and align each bore with mounting() even on compressed latitude rings.
const half = 1.72 * 2 * Math.PI;
const slots = [-2*Math.PI,0,2*Math.PI];
const roof = LAB_HEIGHT / 2;
  const lift=roof-10.3;
const hull = 0x345373, edge = 0x617e9d, well = 0x101e32;
export const coreY = 6.24+lift/2;
export const glassRadius = 7.55;
export const glassBottom=4.32, glassTop=8.48+lift;

// Extrude the whole bulkhead with three bevelled through-holes. No face
// plates, separate socket frames, or light bars across the cargo path.
function casting() {
  const profile = new T.Shape();
  profile.moveTo(-9.55,.28);
  profile.lineTo(9.55,.28);
  profile.lineTo(9.55,4.06);
  profile.lineTo(-9.55,4.06);
  profile.closePath();
  for (const x of slots) {
    const hole = new T.Path();
    hole.moveTo(x-1.76,.52);
    hole.lineTo(x-1.76,2.56);
    hole.lineTo(x+1.76,2.56);
    hole.lineTo(x+1.76,.52);
    hole.closePath();
    profile.holes.push(hole);
  }
  const shell = new T.ExtrudeGeometry(profile,{
    depth:2.98, bevelSize:.12, bevelThickness:.16, bevelSegments:1
  }).translate(0,0,half-3.14);
  const g=paint(shell,hull);
  const {position,normal,color}=g.attributes;
  const inner=new T.Color(0x112338), lip=new T.Color(edge);
  for(let i=0;i<position.count;i++){
    const z=normal.getZ(i);
    if(z>.12 && z<.99) color.setXYZ(i,lip.r,lip.g,lip.b);
    if(z<.12 && position.getZ(i)<half-.15) color.setXYZ(i,inner.r,inner.g,inner.b);
  }
  return g;
}

export function matrixLab(){
  const shell=casting();
  const body=[
    cyl(2.45,2.05,.29,well,[0,glassTop-.15,0],undefined,24),
    rbox(21.1,.52,21.1,well,[0,.26,0]),
    rbox(21.02,.52,21.02,hull,[0,3.97,0]),
    rbox(20.4,.12,20.4,0x304c68,[0,4.23,0]),
    cyl(5.8,6.35,.24,0x263955,[0,4.41,0],undefined,32),
    cyl(4.76,5.06,.21,PAL.steel,[0,4.6,0],undefined,32),
    cyl(4.35,4.46,.19,well,[0,4.77,0],undefined,32),
    cyl(2.48,2.67,.16,edge,[0,4.9,0],undefined,24),
    cyl(2.21,2.32,.11,well,[0,5,0],undefined,24)
  ];
  // The light mesh packs intensity, white mix, and angular velocity in
  // the colour channels. Negative intensity marks exterior status lamps.
  const light:T.BufferGeometry[]=[];
  function lamp(g:T.BufferGeometry,energy:number,white=0,spin=0){
    const c=g.attributes.color;
    for(let i=0;i<c.count;i++) c.setXYZ(i,energy,white,spin);
    light.push(g);
  }
  // Fit the glass into upper and lower gaskets, clear of all four columns.
  lamp(torus(1.72,.085,0,[0,glassTop-.31,0],horizontal,1,5,36),1.12,.28);
  for(const y of [glassBottom,glassTop]){
    body.push(torus(glassRadius,.17,PAL.steel,[0,y,0],horizontal,1,6,48));
    lamp(torus(glassRadius-.02,.055,0,[0,y+(y<coreY?.19:-.19),0],horizontal,1,4,48),.73,.12);
  }
  for(let i=0;i<4;i++){
    const yaw=i*Math.PI/2;
    const face=[
      shell.clone(),
      box(1.07,.34,6.72,edge,[0,glassTop,5.1]),
      rbox(2.68,3.86,2.68,hull,[9.22,2.21,9.22]),
      rbox(3.04,4.61+lift,3.04,hull,[8.47,6.35+lift/2,8.47]),
      rbox(3.37,.36,3.37,PAL.steel,[8.47,8.06+lift,8.47]),
      rbox(3.09,.19,3.09,well,[8.47,8.36+lift,8.47]),
      rbox(i%2?15.12:21.04,1.77,3.06,hull,[0,9.29+lift,9.11]),
      rbox(i%2?15.05:21.18,.22,3.19,PAL.steel,[0,9.93+lift,9.11]),
      rbox(i%2?15.17:20.86,.24,3.02,0x385878,[0,10.08+lift,9.11]),
      rbox(2.81, .16,2.81,PAL.silver,[8.14,roof-.08,8.14]),
      box(1.18,.04,1.18,well,[9.21,10.22+lift,9.21]),
      box(12.7,.15,.08,well,[0,8.54+lift,10.63])
    ];
    // Each horizontal raceway wraps a full quarter. Interpolate phase
    // across each face to keep the travelling highlight continuous.
    for(const [y,z] of [[3.48,half],[9.28+lift,10.64]]){
      face.push(box(2*z,.30,.21,well,[0,y,z-.05]));
      const strip=box(2*z+.1,.156,.04,0,[0,y,z+.066]);
      const {position,color}=strip.attributes;
      for(let j=0;j<color.count;j++)
        color.setXYZ(j,-3,i+.5+position.getX(j)/(2*z+.1),0);
      light.push(strip.rotateY(yaw));
    }
    // A narrow inset on each load-bearing corner carries a travelling light
    // upward through the glass chamber, tying the top and base raceways together.
    const columnLight=box(.13,glassTop-5.02,.045,0,[8.47,(glassTop+5.02)/2,10.04]);
    const {color:columnColor}=columnLight.attributes;
    for(let j=0;j<columnColor.count;j++)
      columnColor.setXYZ(j,-3,(j/Math.max(1,columnColor.count-1))*1.7,-3);
    light.push(columnLight.rotateY(yaw));
    for(const x of slots){
      face.push(
        box(3.18,.16,4.05,0x162c45,[x,.56,8.66]),
        box(3.28,2.6,.16,well,[x,1.67,6.72])
      );
      for(const s of sides){
        face.push(box(.22,.43,3.86,edge,[x+s*1.49,.79,8.67]));
        lamp(box(.105,.07,3.41,0,[x+s*1.36,.83,8.68]).rotateY(yaw),-.85,.22);
      }
      lamp(box(1.57,.105,.1,0,[x,.7,10.48]).rotateY(yaw),-.86,.22);
      lamp(box(1.95,.145,.09,0,[x,2.45,10.616]).rotateY(yaw),-1.65,.4);
      lamp(box(2.48,.075,.22,0,[x,10.21+lift,9.97]).rotateY(yaw),-1.32,.27);
      lamp(box(2.54,.14,.055,0,[x,8.59+lift,10.681]).rotateY(yaw),-1.15,.15);
    }
    body.push(...face.map(g=>g.rotateY(yaw)));
  }
  shell.dispose();
  lamp(torus(5.35,.07,0,[0,4.56,0],horizontal,1,4,48),.85);
  lamp(torus(4.14,.105,0,[0,4.89,0],horizontal,1,5,48),1.54);
  lamp(torus(2.11,.09,0,[0,5.07,0],horizontal,1,5,36),2,.35);
  // Counter-rotating split induction rings and a faceted matrix suspended
  // above the projector. All three stay inside the bearing clearance.
  for(const [r,tilt,speed] of [[3.23,.49,.84],[3.87,-.51,-.56]]){
    for(const a of [0,Math.PI]){
      for(const [arc,start,width,white] of [[2.62,a,.076,.04],[.24,a+2.62,.105,.8]]){
        const part=new T.TorusGeometry(r,width,5,Math.ceil(arc*7),arc);
        part.rotateZ(start).rotateX(Math.PI/2+tilt).translate(0,coreY,0);
        lamp(paint(part,0),1.6,white,speed);
      }
    }
  }
  const crystal=rbox(1.82,1.82,1.82,0,[0,coreY+.14,0],[.37,.66,.22],1,.085);
  lamp(crystal,1.25,.08,.65);
  return [merge(body),merge(light)];
}
