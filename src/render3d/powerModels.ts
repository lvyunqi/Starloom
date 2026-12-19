import {PAL,box,rbox,cyl,cone,torus,sph,strut,radial,horizontal,sides,merge} from './parts';

export function lineMast(tall:boolean){
  // A compact substation-style mast for the starter pole and a full-height
  // braced transmission pylon for the upgraded model. Keep both centered on
  // the tile origin so their gameplay footprint and magnetic field stay put.
  const h=tall?28:14;
  const frame=tall?[
    ...radial(4,0,()=>merge([
      strut([2.25,1,2.25],[.82,h,.82],.24,PAL.silver),
      ...[0,1,2,3].flatMap(i=>{
        const y=1+i*6.6, top=y+6.6, lower=2.25-i*.34, upper=lower-.34;
        return [
          strut([lower,y,lower],[-upper,top,upper],.12,PAL.steel),
          strut([-lower,y,lower],[upper,top,upper],.12,PAL.steel),
        ];
      }),
    ])),
    ...[6.8,13.4,20].flatMap(y=>[
      cyl(1.5,1.5,.34,PAL.gunmetal,[0,y,0],undefined,8),
      torus(1.52,.12,PAL.copper,[0,y+.19,0],horizontal,1,6,16),
    ]),
    rbox(1.1,4.4,1.1,PAL.navy,[0,9.3,0]),
    rbox(1.3,1.35,1.3,PAL.silver,[0,11.95,0]),
  ]:[
    cyl(.66,1.18,h,PAL.silver,[0,h/2+.8,0],undefined,10),
    cyl(1.16,1.48,2.6,PAL.gunmetal,[0,2.1,0],undefined,10),
    ...radial(4,0,()=>strut([1.75,.8,1.75],[.66,7,.66],.16,PAL.steel)),
    rbox(1.65,2.35,1.65,PAL.navy,[0,4.25,0]),
    ...[3.4,7.4,11.4].flatMap(y=>[
      cyl(.94,.94,.26,PAL.gunmetal,[0,y,0],undefined,10),
      torus(.96,.1,PAL.copper,[0,y+.14,0],horizontal,1,6,16),
    ]),
  ];
  const arms = sides.flatMap(x=>sides.flatMap(z=>[
    strut([x*.72,h-.2,z*.72],[x*3.45,h+.4,z*.72],.18,PAL.steel),
    rbox(1.45,.38,.72,PAL.gunmetal,[x*3.1,h+.52,z*.72]),
    cyl(.48,.55,.78,PAL.cream,[x*2.05,h+1.05,z*.72],undefined,8),
    cyl(.42,.5,.7,PAL.cream,[x*2.72,h+1.05,z*.72],undefined,8),
    cyl(.46,.52,.8,PAL.cream,[x*3.38,h+1.05,z*.72],undefined,8),
    cyl(.26,.32,.48,PAL.copper,[x*3.1,h+1.65,z*.72],undefined,8),
  ]));
  return [
    merge([
      cyl(2.55,3.05,1.1,PAL.charcoal,[0,.55,0],undefined,8),
      cyl(1.82,2.15,.72,PAL.steel,[0,1.42,0],undefined,8),
      torus(2.36,.13,PAL.copper,[0,1.1,0],horizontal,1,6,20),
      ...frame,
      ...arms,
      cyl(.55,.78,1.45,PAL.silver,[0,h+2.05,0],undefined,8),
      cone(.62,1.65,PAL.gunmetal,[0,h+3.55,0],undefined,8),
    ]),
    merge([
      torus(2.4,.11,PAL.cyan,[0,1.13,0],horizontal,1.65,6,20),
      ...[.32,.60,.89].map(f=>torus(tall?1.7:1.06,.105,PAL.cyan,[0,h*f,0],horizontal,1.9,5,16)),
      ...sides.map(x=>box(2.5,.16,.16,PAL.cyan,[x*2.1,h+.48,.99],undefined,2)),
      box(1.18,.18,.12,PAL.cyan,[0,4.28,0],undefined,1.7),
      ...sides.flatMap(x=>sides.map(z=>[
        box(.14,.14,.14,PAL.cyan,[x*3.1,h+.76,z*.72],undefined,2.2),
        sph(.2,PAL.amber,[x*3.1,h+2.02,z*.72],8,6,2.1),
      ]).flat()),
      sph(.55,PAL.cyan,[0,h+4.48,0],10,7,2.6),
    ])
  ];
}

export function orbitalRelay(){
  const h=38;
  return [
    merge([
      rbox(9,1.2,9,PAL.charcoal,[0,.6,0]),
      cyl(3.7,4.3,1.25,PAL.steel,[0,1.72,0],undefined,10),
      torus(3.8,.2,PAL.copper,[0,1.8,0],horizontal,1,8,24),
      ...radial(6,0,()=>merge([
        strut([3.35,2.2,0],[2.05,h-.5,0],.32,PAL.silver),
        ...[10,20,30].map(y=>strut([3.05,y,0],[2.25,y+.55,0],.13,PAL.gunmetal)),
      ])),
      cyl(.88,1.35,h-3,PAL.gunmetal,[0,h/2+1,0],undefined,10),
      ...[8,17,26,35].flatMap(y=>[
        torus(2.65,.3,PAL.silver,[0,y,0],horizontal,1,8,24),
        torus(2.76,.12,PAL.cyan,[0,y+.16,0],horizontal,1.8,6,24),
        ...radial(6,2.7,()=>rbox(.72,1.15,.7,PAL.steel,[0,y+.72,0])),
      ]),
      ...radial(6,3.4,()=>strut([0,3,0],[0,8,0],.12,PAL.copper)),
      torus(2.9,.23,PAL.gold,[0,37.2,0],[.52,.38,0]),
      cyl(.5,.76,2.2,PAL.silver,[0,38.8,0],undefined,10),
    ]),
    merge([
      ...[2.5,8,17,26,35].map(y=>torus(y===2.5?3.8:2.78,.12,PAL.cyan,[0,y,0],horizontal,2.1,6,24)),
      torus(2.78,.1,PAL.amber,[0,37.2,0],[.52,.38,0],2.2),
      sph(.74,PAL.cyan,[0,40.1,0],14,9,3),
    ])
  ];
}
