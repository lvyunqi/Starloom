import * as T from 'three';
import { MAP_H, MAP_W } from '../game/data';
import { type EcologyMode } from '../game/galaxy';
import { randomAt } from '../game/deposits';
import type { GeneratedMap } from '../game/types';
import { SPHERE_RADIUS as R, tileDir, tileQuat } from '../geo/sphere';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const tau=Math.PI*2;
const smooth=T.MathUtils.smoothstep;

// Periodic value noise: coastlines meet across the longitude seam.
export function landscape(seed:number,mode:EcologyMode, sites:GeneratedMap['patches']=[]) {
  function field(x:number,y:number,w:number) {
    const i=Math.floor(x),j=Math.floor(y);
    const a=smooth(x-i,0,1),b=smooth(y-j,0,1);
    const v=(dx:number,dy:number)=>randomAt(seed+w,((i+dx)%w+w)%w+(j+dy)*w);
    return T.MathUtils.lerp(T.MathUtils.lerp(v(0,0),v(1,0),a),T.MathUtils.lerp(v(0,1),v(1,1),a),b);
  }
  const ocean={frontier:.34,varied:.43,abundant:.49}[mode];
  const nearby=Array.from({length:MAP_H+1},(_,row)=>sites.filter(s=>Math.abs(s.y-row)<=5));
  return (x:number,y:number)=>{
    const noise=(w:number)=>field(x*w/MAP_W,y*w/MAP_W,w);
    const n=noise(16)*.55+noise(32)*.25+noise(64)*.14+noise(128)*.06;
    const dx=T.MathUtils.euclideanModulo(x-24+160,320)-160;
    const d=Math.hypot(dx,y-67);
    const lake=Math.hypot((dx+14)*.72,(y-77)*1.17);
    const local=Math.min(.13+(n-.5)*.32, (lake-5)*.05+(n-.5)*.2);
    const blend=smooth(d,13,30);
    let h=T.MathUtils.lerp(Math.max(local,.12*(1-smooth(d,4,8))-.02),n-ocean,blend);
    // Keep wells on the water and mineral seams on dry ground even on remote islands.
    const u=T.MathUtils.euclideanModulo(x,MAP_W);
    for(const site of nearby[Math.round(y)] ?? []) {
      if(Math.abs(site.y-y)>4) continue;
      const delta=Math.abs(u-site.x),r=Math.hypot(Math.min(delta,MAP_W-delta),site.y-y);
      if(r>4) continue;
      const target=site.type==='water'?Math.min(-.075,h):Math.max(.085,h);
      h=T.MathUtils.lerp(target,h,smooth(r,1,4));
    }
    return h;
  };
}

function treeShape(pine:boolean) {
  const parts:T.BufferGeometry[]=[];
  function branch(g:T.BufferGeometry,c:number,x:number,y:number,z:number) {
    const geom=g.index?g.toNonIndexed():g;
    geom.translate(x,y,z);
    const colors=new Float32Array(geom.attributes.position.count*3);
    const tint=new T.Color(c);
    for(let i=0;i<colors.length;i+=3) tint.toArray(colors,i);
    geom.setAttribute('color',new T.BufferAttribute(colors,3));
    parts.push(geom);
  }
  branch(new T.CylinderGeometry(.14,.33,3,6),0x6b4730,0,1.4,0);
  if(pine) {
    for(let j=0;j<3;j++) branch(new T.ConeGeometry(1.7-j*.36,3,7),[0x16453c,0x277054,0x6f9d56][j],0,2.7+j*1.2,0);
  } else {
    for(let j=0;j<4;j++) branch(new T.IcosahedronGeometry(1.48,j===3?1:0).scale(1,.87,1),
      [0x346947,0x577d38,0x688d44,0xa4af4f][j],j===3?0:Math.cos(j*2.1),3+j*.45,j===3?0:Math.sin(j*2.1));
  }
  const merged=mergeGeometries(parts)!;
  // Life-world vegetation should read at the engineer's scale instead of
  // looking like decorative shrubs. Keep the footprint unchanged for mobile
  // batching and raise the canopy into the robot's sight line.
  merged.scale(1,1.48,1);
  parts.forEach(g=>g.dispose());
  return merged;
}

export function biosphere(map:GeneratedMap,mode:EcologyMode) {
  const seed=map.seed, altitude=landscape(seed,mode,map.patches);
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
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec2 p=groundPos.zy+groundPos.x*.67;
      float textureNoise=noiseAt(p*.19)*.6+noiseAt(p*.73)*.3+noiseAt(p*3.6)*.1;
      float shore=land+(textureNoise-.5)*.03;
      float ripple=noiseAt(p*vec2(.39,1.9)+bioTime*.4);
      vec3 water=mix(vec3(.005,.037,.092),vec3(.026,.325,.34),smoothstep(-.13,.005,shore));
      water+=vec3(.29,.56,.52)*smoothstep(.9,.99,ripple);
      water+=vec3(.22,.3,.26)*(1.-smoothstep(.0,.009,abs(shore+.005*sin(bioTime*1.5+ripple*4.))));
      diffuseColor.rgb=mix(water,diffuseColor.rgb*(.54+.86*textureNoise),smoothstep(-.003,.006,shore));
    `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n roughnessFactor=mix(.24,roughnessFactor,smoothstep(-.01,.0,land));');
  };
  const group=new T.Group();
  const rng=(i:number)=>randomAt(seed+17,i);
  const plantMat=new T.MeshStandardMaterial({vertexColors:true,roughness:.91,flatShading:true});
  const shadeMat=new T.MeshBasicMaterial({transparent:true,opacity:.35,color:0x031317,depthWrite:false});
  const dummy=new T.Object3D();
  const sets:{mesh:T.InstancedMesh;shadow:T.InstancedMesh;points:{x:number;y:number;m:T.Matrix4}[]}[]=[];
  for(let type=0;type<3;type++){
    const points:{x:number;y:number;m:T.Matrix4}[]=[];
    const count=type===2?5000:mode==='abundant'?3800:mode==='frontier'?1150:2250;
    for(let i=0;i<count;i++) {
      const k=100000*type+i*6;
      const local=i< (type===2?1350:240);
      const x=local?24+40*(rng(k)-.5):rng(k)*MAP_W;
      const y=local?67+36*(rng(k+1)-.5):20+rng(k+1)*120;
      const h=altitude(x,y);
      if(h<.032||map.res[Math.round(y)*MAP_W+Math.round(x)]||Math.hypot(x-24,y-68)<3.7) continue;
      if(type!==2 && rng(k+3)>(.43+.36*Math.sin(x*1.1+y*.75)+.25*Math.sin(y*.7))) continue;
      const scale=(type===2?.4:.57)+rng(k+2)*.73;
      dummy.position.set(...tileDir(MAP_W-1-x,y)).multiplyScalar(R+.17);
      dummy.quaternion.set(...tileQuat(MAP_W-1-x,y));
      dummy.rotateY(rng(k+4)*tau);
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      points.push({x,y,m:dummy.matrix.clone()});
    }
    const shape=type===2?mergeGeometries(Array.from({length:5},(_,i)=>
      new T.ConeGeometry(.19,1.25+i*.12,3).translate(0,.68,0).rotateZ(.68-i*.14).rotateY(i*2.4)
    )):treeShape(type===0);
    const mesh=new T.InstancedMesh(shape,type===2?new T.MeshStandardMaterial({color:0xa2b957,roughness:1}):plantMat,points.length);
    const shadow=new T.InstancedMesh(new T.CircleGeometry(type===2?.7:2.4,10).rotateX(-Math.PI/2).translate(0,.09,0),shadeMat,points.length);
    group.add(mesh,shadow);
    sets.push({mesh,shadow,points});
  }
  function clearSites(covered:Set<string>) {
    for(const {mesh,shadow,points} of sets) {
      let n=0;
      for(const {x,y,m} of points) {
        if(covered.has(Math.round(x)%MAP_W+','+Math.round(y))) continue;
        mesh.setMatrixAt(n,m);shadow.setMatrixAt(n++,m);
      }
      mesh.count=shadow.count=n;
      mesh.instanceMatrix.needsUpdate=shadow.instanceMatrix.needsUpdate=true;
    }
  }
  function dispose(){
    group.removeFromParent();
    for(const {mesh,shadow} of sets) for(const m of [mesh,shadow]) {
      m.dispose();m.geometry.dispose();(m.material as T.Material).dispose();
    }
  }
  return {group,geo,mat,clearSites,dispose,time};
}
