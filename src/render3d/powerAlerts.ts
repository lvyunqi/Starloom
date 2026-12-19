import * as T from 'three';
import {VisibleRanges,type SurfaceView} from './visibility';
import type {Tile} from '../game/types';
import type {Vec3} from '../geo/sphere';
import {SPHERE_RADIUS} from '../geo/sphere';

// Centre of the housing, below recipe projections and mast-tip lamps.
const heights:Partial<Record<Tile['type'],number>>={
  wind:11,pole:10,pylon:19,spaceRelay:21,solar:3,miner:5,pump:4,
  smelter:9,assembler:12,refinery:10,tower:17,relay:21
};
export const housingHeight=(t:Tile)=>heights[t.type]??7;
export const warningOpacity=(time:number)=>.08+.69*(.5+.5*Math.cos(time*Math.PI*2));

// A single camera-facing batch. The anchors sit inside the models, so draw
// over the casing but clip at the local horizon and fade at planetary zoom.
export class PowerAlerts {
  private ranges?:VisibleRanges<{start:number}>;
  readonly mesh=new T.Mesh(new T.BufferGeometry(),new T.ShaderMaterial({
    transparent:true,depthTest:false,depthWrite:false,toneMapped:false,
    uniforms:{pulse:{value:0},height:{value:390}},
    vertexShader:`
      attribute vec2 corner;
      uniform float height;
      varying float fade;
      void main(){
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.);
        vec3 up = normalize(position);
        float facing = dot(up,normalize(cameraPosition-up*${SPHERE_RADIUS.toFixed(1)}));
        fade = smoothstep(0.,.07,facing) * (1.-smoothstep(330.,560.,p.w));
        float size = clamp(5.6 * projectionMatrix[1][1] / max(1.,p.w),22./height,38./height);
        p.xy += corner * size * vec2(projectionMatrix[0][0]/projectionMatrix[1][1],1.) * p.w;
        gl_Position = p;
      }`,
    fragmentShader:`
      uniform float pulse;
      varying float fade;
      void main(){
        gl_FragColor = vec4(1.,.76,.065,pulse*fade);
        #include <colorspace_fragment>
      }`
  }));
  constructor(){
    this.mesh.renderOrder=9;
    this.mesh.frustumCulled=false;
    this.mesh.visible=false;
  }
  animate(time:number,height:number,view?:SurfaceView){
    this.mesh.material.uniforms.pulse.value=warningOpacity(time);
    this.mesh.material.uniforms.height.value=height;
    this.cull(view);
  }
  private cull(view?:SurfaceView){
    if(view&&this.ranges?.update(view))this.mesh.visible=this.mesh.geometry.drawRange.count>0;
  }
  reset(anchors:Vec3[],view?:SurfaceView){
    const geo=new T.BufferGeometry(),positions:number[]=[],corners:number[]=[],indices:number[]=[];
    const spans=anchors.map(p=>{
      const k=positions.length/3,start=indices.length/3;
      for(let i=0;i<6;i++)positions.push(...p);
      corners.push(-.035,.50, -.30,-.045, -.046,-.045, -.17,-.50, .31,.106, .055,.106);
      indices.push(k,k+1,k+2, k,k+2,k+5, k+2,k+3,k+4, k+2,k+4,k+5);
      return {start};
    });
    geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geo.setAttribute('corner',new T.Float32BufferAttribute(corners,2));
    geo.setIndex(indices);
    this.ranges=new VisibleRanges(geo,spans,4);
    this.mesh.geometry.dispose();
    this.mesh.geometry=geo;
    this.mesh.visible=anchors.length>0;
    this.cull(view);
  }
}
