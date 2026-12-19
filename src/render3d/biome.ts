import * as T from 'three';
import { MAP_H, MAP_W } from '../game/data';
import { type EcologyMode } from '../game/galaxy';
import { randomAt } from '../game/deposits';
import type { GeneratedMap } from '../game/types';
import { SPHERE_RADIUS as R, tileDir, tileQuat } from '../geo/sphere';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const tau=Math.PI*2;
const smooth=T.MathUtils.smoothstep;

import {snapColumn} from '../game/rings';
import {terrain} from '../game/coast';

function treeShape(pine:boolean) {
  const parts:T.BufferGeometry[]=[];
  function branch(g:T.BufferGeometry,c:number,x:number,y:number,z:number) {
    const geom=g.index?g.toNonIndexed():g;
    geom.translate(x,y,z);
    const colors=new Float32Array(geom.attributes.position.count*3);
    const tint=new T.Color(c);
    for(let i=0;i<colors.length;i+=3) {
      const light=.68+.48*smooth(geom.attributes.position.getY(i/3),y-1,y+1);
      tint.toArray(colors,i);
      for(let c=0;c<3;c++) colors[i+c]*=light;
    }
    geom.setAttribute('color',new T.BufferAttribute(colors,3));
    parts.push(geom);
  }
  branch(new T.CylinderGeometry(.14,.33,3,6),0x6b4730,0,1.4,0);
  for(let j=0;j<5;j++) {
    const a=j*2.4,g=new T.CylinderGeometry(.06,.16,1.45,5).rotateZ(.7).rotateY(a);
    branch(g,0x514333,Math.cos(a)*.52,2+j*.3,Math.sin(a)*.52);
  }
  if(pine) {
    for(let j=0;j<3;j++) branch(new T.ConeGeometry(1.7-j*.36,3,7),[0x16453c,0x277054,0x6f9d56][j],0,2.7+j*1.2,0);
  } else {
    for(let j=0;j<4;j++) branch(new T.IcosahedronGeometry(1.48,j===3?1:0).scale(1,.87,1),
      [0x346947,0x577d38,0x688d44,0xa4af4f][j],j===3?0:Math.cos(j*2.1),3+j*.45,j===3?0:Math.sin(j*2.1));
  }
  // Offset sprays break up the canopy silhouette without extra draw calls.
  for(let j=0;j<13;j++){
    const angle=j*2.4, radius=(pine?1.12:1.69)*(1-j*.041);
    const spray=new T.OctahedronGeometry(1).scale(.52,.67,.9)
      .rotateX(pine?.88:-.47).rotateY(angle);
    const foliage=pine?[0x235445,0x317458,0x639959]:[0x43743f,0x769644,0xabc858];
    branch(spray,foliage[Math.floor(j/5)],Math.sin(angle)*radius,2.4+j*.23,Math.cos(angle)*radius);
  }
  const merged=mergeGeometries(parts)!;
  // Life-world vegetation should read at the engineer's scale instead of
  // looking like decorative shrubs. Keep the footprint unchanged for mobile
  // batching and raise the canopy into the robot's sight line.
  merged.scale(1.12,1.91,1.12);
  parts.forEach(g=>g.dispose());
  return merged;
}

function meadow() {
  const vertices:number[]=[],colors:number[]=[];
  for(let i=0;i<12;i++) {
    const a=i*2.4, x=Math.cos(a),z=Math.sin(a),r=.23+i*.093,h=.66+.62*Math.sin(1.7*i)**2;
    const point=(f:number,w:number)=>[x*(r+.48*f*f)-w*z,h*f,z*(r+.48*f*f)+w*x];
    const blade=[point(0,-.09),point(0,.09),point(.6,.07),point(.6,-.07),point(1,0)];
    for(const k of [0,1,2,0,2,3,3,2,4]){
      vertices.push(...blade[k]);
      colors.push(...(k<2?[.04,.1,.034]:k===4?[.53,.61,.16]:[.21,.37,.068]));
    }
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  return geo;
}

export function biosphere(map:GeneratedMap,mode:EcologyMode) {
  const seed=map.seed, altitude=terrain(map);
  const geo=new T.SphereGeometry(R+.20,384,224);
  const pos=geo.attributes.position;
  const colors=new Float32Array(pos.count*3);
  const palette={frontier:[0x465843,0xb8a267],varied:[0x234d3c,0x88a954],abundant:[0x164839,0x55a46a]}[mode];
  const grass=new T.Color(palette[0]),sun=new T.Color(palette[1]);
  const sand=new T.Color(0xc1aa76),ice=new T.Color(0xd1e1e5),value=new T.Color();
  const elevation=new Float32Array(pos.count);
  for(let i=0;i<pos.count;i++){
    const x=-Math.atan2(pos.getZ(i),pos.getX(i))*MAP_W/tau-.5;
    const y=Math.acos(T.MathUtils.clamp(pos.getY(i)/(R+.20),-1,1))*MAP_H/Math.PI-.5;
    const h=elevation[i]=altitude(x,y);
    value.copy(grass).lerp(sun,smooth(h,.02,.31)).lerp(sand,1-smooth(h,.01,.055));
    value.lerp(ice,smooth(Math.abs(y-79.5),62,75)).toArray(colors,i*3);
  }
  geo.setAttribute('color',new T.BufferAttribute(colors,3));
  geo.setAttribute('heightField',new T.BufferAttribute(elevation,1));
  const time={value:0};
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.93,metalness:0});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.bioTime=time;
    shader.vertexShader='attribute float heightField; varying float land; varying vec3 groundPos;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n land=heightField;groundPos=position;');
    shader.fragmentShader=`
      uniform float bioTime;
      varying float land;
      varying vec3 groundPos;
      float grain(vec2 p){
        vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noiseAt(vec2 p){
        vec2 i=floor(p),u=fract(p);u=u*u*(3.-2.*u);
        return mix(mix(grain(i),grain(i+vec2(1.,0.)),u.x),mix(grain(i+vec2(0.,1.)),grain(i+1.),u.x),u.y);
      }
      float surfaceNoise(vec2 scale, float shift){
        float pole=smoothstep(.72,.92,abs(normalize(groundPos).y));
        if(pole>=1.) return noiseAt(groundPos.xz*scale+shift);
        float base=noiseAt((groundPos.zy+groundPos.x*.67)*scale+shift);
        return pole<=0.?base:mix(base,noiseAt(groundPos.xz*scale+shift),pole);
      }
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      float textureNoise=surfaceNoise(vec2(.19),0.)*.6+surfaceNoise(vec2(.73),0.)*.3+surfaceNoise(vec2(3.6),0.)*.1;
      float meadow=surfaceNoise(vec2(.044),textureNoise*.54);
      float blade=surfaceNoise(vec2(4.,1.3),textureNoise);
      diffuseColor.rgb*=mix(vec3(.68,.86,.94),vec3(1.32,1.13,.68),meadow)*(.85+.3*blade);
      float shore=land+(textureNoise-.5)*.012;
      float ripple=surfaceNoise(vec2(.39,1.9),bioTime*.4);
      vec3 water=mix(vec3(.005,.037,.092),vec3(.026,.325,.34),smoothstep(-.13,.005,shore));
      water+=vec3(.29,.56,.52)*smoothstep(.9,.99,ripple);
      water+=vec3(.22,.3,.26)*(1.-smoothstep(.0,.009,abs(shore+.005*sin(bioTime*1.5+ripple*4.))));
      diffuseColor.rgb=mix(water,diffuseColor.rgb*(.54+.86*textureNoise),smoothstep(-.003,.006,shore));
    `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      // Derivative bump detail gives soil and waves light response without changing the build surface.
      float detailHeight=surfaceNoise(vec2(.36),0.)*.035+surfaceNoise(vec2(1.8),bioTime*.035)*.009;
      vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition);
      vec3 r1=cross(dy,normal),r2=cross(normal,dx);
      float det=dot(dx,r1);
      vec3 gradient=sign(det)*(dFdx(detailHeight)*r1+dFdy(detailHeight)*r2);
      normal=normalize(abs(det)*normal-gradient);
    `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=mix(.24,roughnessFactor,smoothstep(-.01,.0,land));');
  };
  const group=new T.Group();
  const rng=(i:number)=>randomAt(seed+17,i);
  const plantMat=new T.MeshStandardMaterial({vertexColors:true,roughness:.91,flatShading:true});
  const shadeMat=new T.MeshBasicMaterial({transparent:true,opacity:.35,color:0x031317,depthWrite:false});
  const dummy=new T.Object3D();
  const sets:{mesh:T.InstancedMesh;shadow:T.InstancedMesh;points:{x:number;y:number;m:T.Matrix4}[];active:{x:number;y:number;m:T.Matrix4}[]}[]=[];
  for(let type=0;type<3;type++){
    const points:{x:number;y:number;m:T.Matrix4}[]=[];
    const count=type===2?7400:mode==='abundant'?3800:mode==='frontier'?1150:2250;
    for(let i=0;i<count;i++) {
      const k=100000*type+i*6;
      const local=i< (type===2?2600:240);
      const x=local?24+40*(rng(k)-.5):rng(k)*MAP_W;
      const y=local?67+36*(rng(k+1)-.5):20+rng(k+1)*120;
      const h=altitude(x,y);
      if(h<.032||map.res[Math.round(y)*MAP_W+snapColumn(x,Math.round(y),map.rings)]||Math.hypot(x-24,y-68)<3.7) continue;
      if(type!==2 && rng(k+3)>(.43+.36*Math.sin(x*1.1+y*.75)+.25*Math.sin(y*.7))) continue;
      const scale=(type===2?.4:.57)+rng(k+2)*.73;
      dummy.position.set(...tileDir(MAP_W-1-x,y)).multiplyScalar(R+.17);
      dummy.quaternion.set(...tileQuat(MAP_W-1-x,y));
      dummy.rotateY(rng(k+4)*tau);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      points.push({x,y,m:dummy.matrix.clone()});
    }
    const shape=type===2?meadow():treeShape(type===0);
    const mesh=new T.InstancedMesh(shape,type===2?new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:1}):plantMat,points.length);
    const shadow=new T.InstancedMesh(new T.CircleGeometry(type===2?.7:2.4,10).rotateX(-Math.PI/2).translate(0,.09,0),shadeMat,points.length);
    group.add(mesh,shadow);
    sets.push({mesh,shadow,points,active:points.slice()});
  }
  function clearSites(covered:Set<string>) {
    for(const set of sets) {
      // Keep the complete procedural list separate from the active instance
      // list. Camera culling can now be recomputed without regenerating any
      // vegetation or disturbing the deterministic seed layout.
      set.active=set.points.filter(({x,y})=>!covered.has(snapColumn(x,Math.round(y),map.rings)+','+Math.round(y)));
      let n=0;
      for(const {m} of set.active){set.mesh.setMatrixAt(n,m);set.shadow.setMatrixAt(n++,m);}
      set.mesh.count=set.shadow.count=n;
      set.mesh.instanceMatrix.needsUpdate=set.shadow.instanceMatrix.needsUpdate=true;
    }
  }
  let lastView:T.Vector3|undefined;
  function updateVisibility(camera:T.Vector3){
    const view=camera.clone().normalize();
    if(lastView&&lastView.dot(view)>.998)return;
    lastView=view;
    // The terrain sphere occludes the far hemisphere. Keep a small horizon
    // band for orbiting views, cutting vegetation instance submissions roughly
    // in half on low-memory phones while retaining a soft edge at the limb.
    for(const set of sets){
      let n=0;
      for(const point of set.active){
        const e=point.m.elements;
        const facing=(e[12]*view.x+e[13]*view.y+e[14]*view.z)/R;
        if(facing<-.10)continue;
        set.mesh.setMatrixAt(n,point.m);set.shadow.setMatrixAt(n++,point.m);
      }
      set.mesh.count=set.shadow.count=n;
      set.mesh.instanceMatrix.needsUpdate=set.shadow.instanceMatrix.needsUpdate=true;
    }
  }
  function dispose(){
    group.removeFromParent();
    for(const {mesh,shadow} of sets) for(const m of [mesh,shadow]) {
      m.dispose();m.geometry.dispose();(m.material as T.Material).dispose();
    }
  }
  return {group,geo,mat,clearSites,updateVisibility,dispose,time};
}
