import * as T from 'three';
import {randomAt} from '../game/deposits';

// One instance batch per species. Broad leaf masses read at a distance, while
// overlapping folded sprays break up the outline at the pilot's eye level.
export function treeShape(green:boolean,seed:number) {
  const pos:number[]=[],rgb:number[]=[],normals:number[]=[],leaf:number[]=[];
  const bark=new T.Color(green?0x624639:0x785034);
  const colors=(green?[0x225539,0x4c9436,0x88c642,0xb4dc58]:[0xaa7116,0xebb119,0xffd636,0xffef87]).map(c=>new T.Color(c));
  const up=new T.Vector3(0,1,0);
  const push=(p:T.Vector3,n:T.Vector3,c:T.Color,canopy=0)=>{
    leaf.push(canopy);
    pos.push(p.x,p.y,p.z);normals.push(n.x,n.y,n.z);rgb.push(c.r,c.g,c.b);
  };
  function limb(start:T.Vector3,end:T.Vector3,r:number,tip:number){
    const axis=end.clone().sub(start).normalize(),side=new T.Vector3(1,0,0).cross(axis).normalize();
    for(let i=0;i<5;i++){
      const a=side.clone().applyAxisAngle(axis,i*2*Math.PI/5);
      const b=side.clone().applyAxisAngle(axis,(i+1)*2*Math.PI/5);
      const bottom=start.clone().addScaledVector(a,r),top=end.clone().addScaledVector(b,tip);
      push(bottom,a,bark);push(start.clone().addScaledVector(b,r),b,bark);push(top,b,bark);
      push(bottom,a,bark);push(top,b,bark);push(end.clone().addScaledVector(a,tip),a,bark);
    }
  }
  const fork=new T.Vector3(.36,3.6,.08),crown=new T.Vector3(-.28,7,.2);
  limb(new T.Vector3(0,-.2,0),fork,.39,.25);
  limb(fork,crown,.26,.16);
  limb(crown,new T.Vector3(.2,11,0),.17,.07);

  const hull=new T.IcosahedronGeometry(1).getAttribute('position');
  let index=0;
  const rnd=()=>randomAt(seed+419,index++);
  for(let j=0;j<10;j++){
    const a=j*2.4,dir=new T.Vector3(Math.cos(a),0,Math.sin(a));
    const level=j/9, radius=j===9?0:(green?1.85:2.23)*(1-.45*level);
    const centre=dir.clone().multiplyScalar(radius).add(new T.Vector3(0,6.4+(green?5.6:4.1)*level,0));
    if(j<8)limb(fork.clone().lerp(crown,j/7),centre,.14,.045);
    const size=new T.Vector3(1.96,green?2.18:1.32,1.96).multiplyScalar(.87+rnd()*.24);
    const tint=colors[0].clone().lerp(colors[1],.25+level*.75);
    const light=colors[2].clone().lerp(colors[3],level*.8);
    for(let i=0;i<hull.count;i++){
      const n=new T.Vector3().fromBufferAttribute(hull,i).applyAxisAngle(up,a);
      const p=n.clone().multiply(size).add(centre);
      push(p,n,tint.clone().lerp(light,Math.max(0,n.y*.68+.39)),1);
    }
    for(let k=0;k<14;k++){
      const angle=k*2.4+a;
      const ray=new T.Vector3(Math.cos(angle),rnd()*1.6-.68,Math.sin(angle)).normalize();
      const root=ray.clone().multiply(size).multiplyScalar(.6).add(centre);
      const side=new T.Vector3(-Math.sin(angle),0,Math.cos(angle)).multiplyScalar(.3+rnd()*.34);
      const tip=ray.clone().multiply(size).multiplyScalar(1.08+rnd()*.36).add(centre);
      tip.y+=green?.24:.48;
      const n=ray.clone().addScaledVector(up,.55).normalize();
      const mid=root.clone().lerp(tip,green?.4:.78);
      mid.y-=.16;
      const edge=tint.clone().lerp(light,.25+rnd()*.7);
      for(const sign of [-1,1]){
        const corner=mid.clone().addScaledVector(side,sign);
        const face=n.clone().addScaledVector(side,sign*.64).normalize();
        push(root,n,tint,1);push(sign===1?tip:corner,face,edge,1);push(sign===1?corner:tip,n,light,1);
      }
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  geometry.setAttribute('leaf',new T.Float32BufferAttribute(leaf,1));
  geometry.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  return geometry;
}

export function canopyMaterial(time:{value:number}){
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.89,side:T.DoubleSide});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.bioTime=time;
    shader.vertexShader='uniform float bioTime; attribute float leaf; varying vec4 crownPos;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      crownPos=vec4(position,leaf);
      float phase=dot(instanceMatrix[3].xz,vec2(.17,.11));
      float sway=sin(bioTime*1.38+phase)+.22*sin(bioTime*3.5+phase+position.y);
      transformed.x+=.18*smoothstep(3.,13.,position.y)*sway;
    `);
    // Stipple broad planes in local coordinates so the leaf clusters stay still
    // relative to the branches. A little transmitted light softens the backfaces.
    shader.fragmentShader='varying vec4 crownPos;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        if(crownPos.w>.5){
          vec3 p=floor(crownPos.xyz*4.3);
          vec3 h=fract(p*vec3(.1031,.103,.0973));
          h+=dot(h,h.yzx+33.33);
          float fleck=fract((h.x+h.y)*h.z);
          diffuseColor.rgb*=.76+.46*fleck;
        }
      `)
      .replace('#include <emissivemap_fragment>',`
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=diffuseColor.rgb*crownPos.w*.105;
      `);
  };
  return mat;
}
