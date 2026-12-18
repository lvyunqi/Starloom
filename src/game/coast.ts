import {DIRS,MAP_H,MAP_W} from './data';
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
    const noise=(w:number)=>field(x*w/MAP_W,y*w/MAP_W,w);
    const n=noise(16)*.55+noise(32)*.25+noise(64)*.14+noise(128)*.06;
    const dx=((x-24+480)%320)-160;
    const d=Math.hypot(dx,y-67);
    const lake=Math.hypot((dx+14)*.72,(y-77)*1.17);
    const local=Math.min(.13+(n-.5)*.32, (lake-5)*.05+(n-.5)*.2);
    const blend=smooth(d,13,30);
    let h=lerp(Math.max(local,.12*(1-smooth(d,4,8))-.02),n-ocean,blend);
    // Keep mineral seams on dry ground even on remote islands.
    const u=(x+MAP_W)%MAP_W;
    for(const site of nearby[Math.round(y)] ?? []) {
      if(Math.abs(site.y-y)>4) continue;
      const delta=Math.abs(u-site.x),r=Math.hypot(Math.min(delta,MAP_W-delta),site.y-y);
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
  const [dx,dy]=DIRS[facing], h=terrain(map);
  return y-dy>=0 && y-dy<MAP_H && h(x,y)>.006 && h(x-dx,y-dy)<-.006;
}
