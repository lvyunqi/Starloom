import * as T from 'three';
import {coreY,glassRadius,glassTop,glassBottom} from './researchCore';
import {ITEMS,RECIPES} from '../game/data';
import type {Tile} from '../game/types';

// RGB per visible floor, with zero reserved for stopped production.
export function matrixTint(tile:Tile,dark:boolean,target:T.Color) {
  if(!dark && tile.type==='lab' && tile.recipe){
    for(const id in RECIPES[tile.recipe]?.out){
      const item=ITEMS[id as keyof typeof ITEMS];
      if(item?.kind==='matrix')return target.set(item.color);
    }
  }
  return target.setRGB(0,0,0);
}

const clockPhase=`
  float phase=dot(instanceMatrix[3].xyz,vec3(.37,.21,.13));
  float pulse=.5+.5*sin(clock*2.45+phase);
`;

// Keep scene lighting and metal reflections. The local field is evaluated
// in model space, so it lights the inner walls without one light per storey.
export function researchAlloy(clock:{value:number}){
  const alloy=new T.MeshStandardMaterial({vertexColors:true,metalness:.54,roughness:.31});
  alloy.onBeforeCompile=shader=>{
    shader.uniforms.clock=clock;
    const varyings='varying vec3 casing; varying vec3 field; uniform float clock;\n';
    shader.vertexShader=varyings+shader.vertexShader.replace('#include <color_vertex>',`
      vColor=color;
      casing=position;
      ${clockPhase}
      field=instanceColor*(.84+.16*pulse);
    `);
    shader.fragmentShader=varyings+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
      vec3 toCore=vec3(0.,${coreY},0.)-casing;
      float distance2=dot(toCore,toCore);
      float inside=smoothstep(4.1,4.4,casing.y)*(1.-smoothstep(${glassTop},${glassTop+.5},casing.y));
      float port=1.-smoothstep(.1,1.3,abs(casing.y-1.7));
      float inset=1.-smoothstep(10.45,10.8,max(abs(casing.x),abs(casing.z)));
      float rim=1.-max(0.,dot(normal,normalize(vViewPosition)));
      vec3 reflection=reflect(-normalize(vViewPosition),normal);
      float strip=1.-smoothstep(.0,.59,abs(reflection.x+.45*reflection.y+.15));
      totalEmissiveRadiance+=vColor*(.15+.33*strip+.39*rim*rim);
      totalEmissiveRadiance+=field*inset*(inside*6./(7.+distance2)+port*.095);
    `);
  };
  return alloy;
}

// One instanced pass for both moving field rings and the fixed indicators.
// Idle stations retain only their red surface warning and an unlit crystal.
export function researchLight(clock:{value:number}) {
  return new T.ShaderMaterial({
    uniforms:{clock},vertexColors:true,toneMapped:false,
    vertexShader:`
      uniform float clock;
      varying vec3 lamp;
      varying float travel;
      void main(){
        ${clockPhase}
        bool activeLab=dot(instanceColor,instanceColor)>.001;
        vec3 p=position;
        float angle=activeLab?clock*color.b:0.;
        float c=cos(angle),s=sin(angle);
        p.xz=mat2(c,s,-s,c)*p.xz;
        travel=-1.;
        bool raceway=color.r< -2.;
        bool columnWave=raceway && color.b< -2.;
        if(raceway && activeLab)
          travel=columnWave?4.+color.g+2.*fract(p.y/12.):4.+color.g+.25*step(6.,p.y);
        bool statusLamp=color.r<0. && !raceway;
        bool crystal=abs(color.b-.65)<.01;
        float light=abs(color.r)*(.81+.33*pulse);
        float white=color.g;
        if(crystal) {
          light*=.71+.46*normal.y+.15*abs(normal.x);
          white+=.16*max(normal.y,0.)+.07*abs(normal.z);
          if(activeLab) p.y+=.10*(pulse-.5);
        }
        lamp=light*mix(instanceColor,vec3(1.),white);
        if(raceway) lamp=instanceColor;
        if(!activeLab){
          lamp=statusLamp?vec3(1.,.023,.008)*(.51+.79*pulse):vec3(.026,.052,.089);
        }
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);
      }
    `,
    fragmentShader:`
      uniform float clock;
      varying vec3 lamp;
      varying float travel;
      void main(){
        vec3 glow=lamp;
        if(travel>0.){
          float t=fract(clock*.36-travel);
          float lead=smoothstep(0.,.027,t);
          float tail=1.-smoothstep(.03,.61,t);
          float point=lead*(1.-smoothstep(.038,.11,t));
          glow=lamp*(.23+1.9*lead*tail*tail)+.62*point;
        }
        gl_FragColor=vec4(glow,1.);
        #include <colorspace_fragment>
      }
    `
  });
}

// Soft field around the matrix and a separate pool of reflected light on
// the induction plate. Additive, depth-tested, also visible without bloom.
export function researchAura(clock:{value:number}){
  return new T.ShaderMaterial({
    uniforms:{clock},transparent:true,depthWrite:false,toneMapped:false,
    blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`
      uniform float clock;
      varying vec2 radial;
      varying vec3 tint;
      varying float floorLight;
      void main(){
        ${clockPhase}
        radial=uv*2.-1.;
        floorLight=step(.5,position.z);
        tint=instanceColor*(.65+.35*pulse);
        mat4 mv=modelViewMatrix*instanceMatrix;
        vec4 p=mv*vec4(0.,${coreY},0.,1.);
        if(floorLight>.5){
          p=mv*vec4(radial.x*5.25,5.13,radial.y*5.25,1.);
        }else{
          p.xy+=radial*(10.2+.64*pulse);
        }
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader:`
      varying vec2 radial;
      varying vec3 tint;
      varying float floorLight;
      void main(){
        float r=length(radial);
        float soft=max(0.,1.-r);
        float halo=soft*soft*(.68+.32*soft);
        float band=max(0.,1.-abs(r-.78)*5.);
        gl_FragColor=vec4(tint,mix(halo,.54*soft+.15*band*band,floorLight));
        #include <colorspace_fragment>
      }
    `
  });
}

export function auraGeometry(){
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute([
    -1,-1,0, 1,-1,0, 1,1,0, -1,1,0, -1,-1,1, 1,-1,1, 1,1,1, -1,1,1
  ],3));
  g.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,1,1,0,1,0,0,1,0,1,1,0,1],2));
  g.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]);
  g.boundingSphere=new T.Sphere(new T.Vector3(0,coreY,0),6);
  return g;
}

// Open cylinder, one front surface. Transparent instances need no scene
// capture or per-layer refraction pass on mobile.
export function glassGeometry(){
  return new T.CylinderGeometry(glassRadius,glassRadius,glassTop-glassBottom,48,1,true)
    .translate(0,(glassTop+glassBottom)/2,0);
}
export function researchGlass(clock:{value:number}){
  return new T.ShaderMaterial({
    uniforms:{clock},transparent:true,depthWrite:false,toneMapped:false,
    vertexShader:`
      uniform float clock;
      varying vec3 viewDir,glassNormal,tint;
      varying float height;
      void main(){
        ${clockPhase}
        mat4 mv=modelViewMatrix*instanceMatrix;
        vec4 p=mv*vec4(position,1.);
        viewDir=-p.xyz;
        mat3 basis=mat3(mv);
        glassNormal=basis*(normal/vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2])));
        height=uv.y;
        tint=instanceColor*(.66+.34*pulse);
        gl_Position=projectionMatrix*p;
      }
    `,
    fragmentShader:`
      varying vec3 viewDir,glassNormal,tint;
      varying float height;
      void main(){
        vec3 eye=normalize(viewDir),n=normalize(glassNormal);
        float edge=1.-clamp(dot(n,eye),0.,1.);
        float fresnel=edge*edge;
        vec3 reflection=reflect(-eye,n);
        float x=reflection.x+.24*reflection.y;
        float soft=1.-smoothstep(.02,.34,abs(x+.62));
        float highlight=1.-smoothstep(.012,.051,abs(x+.49));
        float glint=1.-smoothstep(.01,.083,abs(x-.81));
        float seam=1.-smoothstep(0.,.21,min(height,1.-height));
        float shine=.18*soft+.32*highlight+.19*glint;
        vec3 glass=vec3(.034,.14,.24)+tint*(.12+.28*seam)+vec3(.65,.91,1.)*(shine+fresnel*.61);
        gl_FragColor=vec4(glass,min(.78,.075+.54*fresnel+.14*seam+shine));
        #include <colorspace_fragment>
      }
    `
  });
}

