import * as T from 'three';
import type {PlanetSeed, EcologyMode} from '../game/galaxy';
import {MAP_W,MAP_H} from '../game/data';
import {landscape} from '../game/coast';
import {worldSurface} from './launchShaders';
import {orbitPhase,sunDirection,spinAngle,axialTilt} from '../game/astronomy';
import type {StarSystem} from '../game/galaxy';

export function orbitAt(planet:PlanetSeed, seconds:number, out:T.Vector3, system?:StarSystem) {
  const au=planet.orbitAU??planet.orbit,angle=orbitPhase(planet,seconds,system);
  return out.set(Math.cos(angle),0,Math.sin(angle)).multiplyScalar(au);
}

export function poseGlobe(body:ReturnType<typeof globe>,p:PlanetSeed,seconds:number,system?:StarSystem){
  body.rotation.set(0,spinAngle(p,seconds,system),axialTilt(p,system),"ZXY");
  body.material.uniforms.sun.value.set(...sunDirection(p,seconds,system));
}

export function globe(p:PlanetSeed, seed:number, time:{value:number}, mode:EcologyMode='varied') {
  const home=p.type==='starter';
  const geo=new T.SphereGeometry(1,home?160:40,home?96:24);
  const pos=geo.attributes.position;
  const height=new Float32Array(pos.count);
  if(home) {
    const terrain=landscape(seed,mode);
    for(let i=0;i<height.length;i++){
      const x=-Math.atan2(pos.getZ(i),pos.getX(i))*MAP_W/(2*Math.PI)-.5;
      const y=Math.acos(pos.getY(i))*MAP_H/Math.PI-.5;
      height[i]=terrain(x,y);
    }
  }
  geo.setAttribute('height',new T.BufferAttribute(height,1));
  const mat=new T.ShaderMaterial({
    uniforms:{time,sun:{value:new T.Vector3(-1,0,0)},kind:{value:({starter:0,lava:1,gas_giant:2,ocean:3,forest:4,ice:5,desert:6,barren:7})[p.type]},opacity:{value:1}},
    transparent:true,
    vertexShader:`
      attribute float height;
      varying float altitude;
      varying vec3 surface,eye;
      void main(){
        altitude=height;
        surface=position;
        eye=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:worldSurface,
  });
  return new T.Mesh(geo,mat);
}
