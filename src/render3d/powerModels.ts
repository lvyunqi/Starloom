import {PAL,box,rbox,cyl,torus,sph,strut,radial,horizontal,sides,merge} from './parts';

export function lineMast(tall:boolean){
  const h=tall?18:9;
  const frame=tall?radial(4,0,()=>merge([
    strut([2.4,1,2.4],[.65,h,.65],.26,PAL.silver),
    ...[0,1,2,3].flatMap(i=>{
      const a=2.4-i*.44,b=a-.44,y=1+i*4.25;
      return [strut([a,y,a],[-b,y+4.25,b],.13,PAL.steel),strut([-a,y,a],[b,y+4.25,b],.13,PAL.steel)];
    })
  ])):[cyl(.52,.85,h,PAL.silver,[0,h/2,0]),cyl(.98,1.2,3,PAL.gunmetal,[0,2,0])];
  return [
    merge([cyl(2.7,3.3,1,PAL.charcoal,[0,.5,0],undefined,8),...frame,
      rbox(7.4,.66,1,PAL.gunmetal,[0,h,0]),
      ...sides.flatMap(d=>[strut([0,h-2,0],[d*2.8,h,0],.24,PAL.copper),
        ...[.6,1,1.4].map(y=>cyl(.53,.58,.28,PAL.cream,[d*3,h+y,0])),
        cyl(.31,.31,.7,PAL.copper,[d*3,h+1.8,0])])]),
    merge([box(4,.26,1.06,PAL.cyan,[0,h,0],undefined,2),
      ...sides.map(d=>sph(.4,PAL.amber,[d*3,h+2.15,0],8,6,2.4))])
  ];
}

export function orbitalRelay(){
  return [
    merge([rbox(9,1.1,9,PAL.charcoal,[0,.6,0]),cyl(3.6,4.2,1.2,PAL.steel,[0,1.5,0],undefined,8),
      cyl(.65,1.6,8,PAL.gunmetal,[0,5,0]),
      ...radial(4,0,()=>merge([strut([3,1,3],[2.1,5,2.1],.48,PAL.silver),
        cyl(.65,.78,2.7,PAL.copper,[2.1,5,2.1])])),
      ...[6,8].map(y=>torus(3.7,.39,PAL.silver,[0,y,0],horizontal)),
      torus(2.8,.23,PAL.gold,[0,9.6,0],[.5,.4,0])]),
    merge([sph(1.18,PAL.cyan,[0,9.6,0],16,10,2.6),
      ...[2.2,6.5,7.5].map(y=>torus(3.7,.13,PAL.cyan,[0,y,0],horizontal,2.1)),
      torus(2.65,.11,PAL.amber,[0,9.6,0],[.5,.4,0],2)])
  ];
}
