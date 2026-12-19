import {gridNeighbor} from './rings';
import {MAP_H,MAP_W} from './data';
import {randomAt} from './deposits';
import type {EcologyMode} from './galaxy';
import type {Direction, GeneratedMap} from './types';

const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
function smooth(x:number,a:number,b:number) {
  const t=Math.min(1,Math.max(0,(x-a)/(b-a)));
  return t*t*(3-2*t);
}
// Periodic value noise: coastlines meet across the longitude seam.
export function landscape(seed:number,mode:EcologyMode, sites:GeneratedMap['patches']=[]) {
  function field(x:number,y:number,w:number) {
    const i=Math.floor(x),j=Math.floor(y);
    const a=smooth(x-i,0,1),b=smooth(y-j,0,1);
    const v=(dx:number,dy:number)=>randomAt(seed+w,((i+dx)%w+w)%w+(j+dy)*w);
    return lerp(lerp(v(0,0),v(1,0),a),lerp(v(0,1),v(1,1),a),b);
  }
  const ocean={frontier:.34,varied:.43,abundant:.49}[mode];
  const nearby=Array.from({length:MAP_H+1},(_,row)=>sites.filter(s=>Math.abs(s.y-row)<=5));
  return (x:number,y:number)=>{
    const angle=x*2*Math.PI/MAP_W;
    const polarDistance=Math.min(y+.5,MAP_H-.5-y);
    const blendPolar=1-smooth(polarDistance,18,38);
    const px=Math.cos(angle)*polarDistance, py=Math.sin(angle)*polarDistance;
    const noise=(w:number)=>{
      const scale=w/MAP_W;
      const base=field(x*scale,y*scale,w);
      if(!blendPolar) return base;
      return lerp(base,field(px*scale,(py+(y<MAP_H/2?256:512))*scale,w),blendPolar);
    };
    const n=noise(16)*.55+noise(32)*.25+noise(64)*.14+noise(128)*.06;
    const dx=((x-24+MAP_W*1.5)%MAP_W)-MAP_W/2;
    const d=Math.hypot(dx,y-67);
    const lake=Math.hypot((dx+14)*.72,(y-77)*1.17);
    const local=Math.min(.13+(n-.5)*.32, (lake-5)*.05+(n-.5)*.2);
    const blend=smooth(d,13,30);
    let h=lerp(Math.max(local,.12*(1-smooth(d,4,8))-.02),n-ocean,blend);
    // Keep mineral seams on dry ground even on remote islands.
    const u=(x+MAP_W)%MAP_W;
    for(const site of nearby[Math.round(y)] ?? []) {
      if(Math.abs(site.y-y)>4) continue;
      const delta=Math.abs(u-site.x),dist=Math.min(delta,MAP_W-delta);
      const chord=2*Math.sin(dist*Math.PI/MAP_W)*MAP_H/Math.PI;
      const east=chord*Math.sqrt(Math.max(0,Math.sin((y+.5)*Math.PI/MAP_H)*Math.sin((site.y+.5)*Math.PI/MAP_H)));
      const r=Math.hypot(lerp(dist,east,blendPolar),site.y-y);
      if(r>4) continue;
      const target=Math.max(.085,h);
      h=lerp(target,h,smooth(r,1,4));
    }
    return h;
  };
}


const fields=new WeakMap<GeneratedMap,ReturnType<typeof landscape>>();
export function terrain(map:GeneratedMap) {
  let field=fields.get(map);
  if(!field) {
    field=landscape(map.seed,map.ecology??'varied',map.patches);
    fields.set(map,field);
  }
  return field;
}

export function onShore(map:GeneratedMap,x:number,y:number,facing:Direction=1) {
  const intake=gridNeighbor(x,y,(facing+2)%4,map.rings),h=terrain(map);
  return !!intake && h(x,y)>.006 && h(intake.x,intake.y)<-.006;
}
