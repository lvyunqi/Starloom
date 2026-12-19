import * as T from 'three';
import {hipHeight,legPose,thigh,shin,type Gait} from './robotMotion';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface RobotModel {
  group:T.Group; body:T.Group; legL:T.Group; legR:T.Group; armL:T.Group; armR:T.Group;
  head:T.Group; antenna:T.Mesh; glow:T.Sprite; jet:T.Group;
  knees:T.Group[]; ankles:T.Group[]; elbows:T.Group[]; wings:T.Group[];
}

function halo() {
  const c=document.createElement('canvas');c.width=c.height=64;
  const ctx=c.getContext('2d')!,g=ctx.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'#c7efff');g.addColorStop(.2,'#62cae570');g.addColorStop(1,'#00000000');
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
  return new T.CanvasTexture(c);
}

/** Original engineer silhouette. +Z is forward, feet rest at y=0. */
export function buildRobot():RobotModel {
  const group=new T.Group(),body=new T.Group();group.add(body);
  const armor=new T.MeshStandardMaterial({color:0xd8e2dc,metalness:.65,roughness:.34,flatShading:true});
  const frame=new T.MeshStandardMaterial({color:0x182631,metalness:.78,roughness:.43});
  const gold=new T.MeshStandardMaterial({color:0xbb9251,metalness:.8,roughness:.3,flatShading:true});
  const light=new T.MeshBasicMaterial({color:0x8fe1e7,toneMapped:false});
  function plumeMaterial(color:number,core=false){
    return new T.ShaderMaterial({
      transparent:true,depthWrite:false,side:T.FrontSide,blending:T.AdditiveBlending,toneMapped:false,
      uniforms:{time:{value:0},intensity:{value:0},color:{value:new T.Color(color)}},
      vertexShader:`
        varying vec2 vUv;
        varying float facing;
        void main(){
          vUv=uv;
          vec4 view=modelViewMatrix*vec4(position,1.);
          facing=dot(normalize(normalMatrix*normal),normalize(-view.xyz));
          gl_Position=projectionMatrix*view;
        }`,
      fragmentShader:`
        varying vec2 vUv; varying float facing; uniform float time; uniform float intensity; uniform vec3 color;
        void main(){
          float ring=abs(facing);
          float sheath=smoothstep(.0,.8,ring);
          float base=1.0-smoothstep(.18,1.0,vUv.y);
          float pulse=.84+.16*sin(vUv.y*31.0-time*13.0+sin(vUv.x*6.2831853-time*2.2)*1.4);
          float core=${core?'1.0-smoothstep(.04,.64,vUv.y)':'smoothstep(.08,.48,vUv.y)'};
          float alpha=sheath*base*pulse*intensity*(.65+.35*core);
          vec3 tint=mix(color,vec3(.9,.98,1.0),core*${core?'0.9':'0.09'});
          gl_FragColor=vec4(tint,alpha);
        }`,
    });
  }
  const mats=[armor,frame,gold,light];
  const batches=new Map<T.Group,T.BufferGeometry[][]>();
  function part(parent:T.Group,g:T.BufferGeometry,material:number,x:number,y:number,z:number,rx=0,ry=0,rz=0){
    g.rotateX(rx);g.rotateY(ry);g.rotateZ(rz);g.translate(x,y,z);
    const buckets=batches.get(parent)??mats.map(()=>[]);buckets[material].push(g);batches.set(parent,buckets);
  }
  function plate(p:T.Group,m:number,w:number,h:number,d:number,x:number,y:number,z:number,rz=0,rx=0) {
    // Tapered octagonal armor avoids the rounded toy-like primitive silhouette.
    const g=new T.CylinderGeometry(1,.83,1,4,1);
    g.rotateY(Math.PI/4);g.scale(w/Math.SQRT2,h,d/Math.SQRT2);
    part(p,g,m,x,y,z,rx,0,rz);
  }
  function bar(p:T.Group,m:number,w:number,h:number,d:number,x:number,y:number,z:number) {
    part(p,new T.BoxGeometry(w,h,d),m,x,y,z);
  }
  function joint(p:T.Group,x:number,y:number,z:number,r=.25) {
    part(p,new T.CylinderGeometry(r,r,.7,10),1,x,y,z,0,0,Math.PI/2);
    part(p,new T.CylinderGeometry(r*.55,r*.55,.73,8),2,x,y,z,0,0,Math.PI/2);
  }
  bar(body,1,1.4,.6,.86,0,3.55,0);
  plate(body,0,1.52,.75,1.1,0,3.5,.1);
  bar(body,1,.82,.83,.74,0,4.15,0);
  for(let i=0;i<3;i++)bar(body,2,.8,.08,.09,0,3.93+i*.2,.42);
  plate(body,1,2.2,1.6,1.25,0,5.25,0);
  for(const side of [-1,1]){
    plate(body,0,1.1,1.42,.64,side*.68,5.37,.49,-side*.19);
    plate(body,2,.44,.58,.23,side*.8,5.61,.88,-side*.2);
    bar(body,3,.53,.07,.04,side*.64,5.34,.86);
    plate(body,0,.65,.97,.8,side*.93,3.35,0,-side*.19);
    // Layered clavicle and shoulder plates with exposed dark joints.
    joint(body,side*1.44,5.83,0,.37);
    plate(body,0,1.07,.64,1.48,side*1.77,6.13,0,-side*.22);
    plate(body,2,.85,.17,1.42,side*1.85,6.39,0,-side*.22);
  }
  plate(body,1,.39,.61,.28,0,5.23,.85);
  bar(body,3,.11,.42,.06,0,5.24,1.01);
  bar(body,1,1.34,1.66,.56,0,5.4,-.88);
  plate(body,0,.66,1.94,.46,0,5.45,-1.16);
  for(let i=0;i<5;i++)bar(body,2,.44,.055,.08,0,4.91+i*.23,-1.44);

  const wings:T.Group[]=[],jet=new T.Group();body.add(jet);
  const flareMap=halo();
  for(const side of [-1,1]){
    const wing=new T.Group();wing.position.set(side*.82,5.85,-1.02);body.add(wing);wings.push(wing);
    plate(wing,1,.59,2.6,.73,side*.3,.15,-.1,-side*.15);
    plate(wing,0,.48,2.31,.51,side*.36,.28,-.46,-side*.15);
    plate(wing,2,.17,2.04,.56,side*.6,.27,-.5,-side*.15);
    bar(wing,3,.09,1.25,.05,side*.33,.43,-.75);
    // Nozzle and flame origin are co-located, so thrust scaling never detaches them.
    part(body,new T.CylinderGeometry(.28,.4,.68,8,1,true),1,side*.89,4.45,-1.19);
    part(body,new T.CylinderGeometry(.31,.32,.12,8,1,true),3,side*.89,4.14,-1.19);
    const plume=new T.Group();plume.position.set(side*.89,4.08,-1.19);jet.add(plume);
    const flare=new T.Sprite(new T.SpriteMaterial({map:flareMap,color:0x71daff,transparent:true,
      depthWrite:false,blending:T.AdditiveBlending,toneMapped:false}));
    flare.position.y=-.22;
    plume.add(flare);
    for(const [r,h,color,core] of [[.62,6.1,0x226aff,false],[.36,4.3,0x55dfff,false],[.19,2.8,0xb9faff,true]] as const){
      const g=new T.ConeGeometry(r,h,16,20,true);
      g.rotateZ(Math.PI);g.translate(0,-h/2,0);
      const material=plumeMaterial(color,core);
      const mesh=new T.Mesh(g,material);
      mesh.userData.plumeMaterial=material;
      plume.add(mesh);
    }
  }
  jet.visible=false;
  const head=new T.Group();head.position.set(0,6.35,0);body.add(head);
  part(head,new T.CylinderGeometry(.23,.3,.48,8),1,0,.07,0);
  plate(head,0,1.02,.93,.96,0,.65,.02);
  plate(head,1,.92,.33,.43,0,.68,.51);
  bar(head,3,.72,.065,.055,0,.71,.75);
  plate(head,0,.42,.4,.44,0,.35,.59);
  plate(head,2,.17,.62,.3,0,1.08,.05);
  const antenna=new T.Mesh(new T.OctahedronGeometry(.07),light);antenna.position.set(.57,1.33,-.16);head.add(antenna);
  bar(head,1,.045,.78,.05,.57,.98,-.16);

  const elbows:T.Group[]=[],knees:T.Group[]=[],ankles:T.Group[]=[];
  function arm(side:number){
    const p=new T.Group();p.position.set(side*1.6,5.75,0);body.add(p);
    plate(p,1,.5,.95,.57,0,-.57,0);
    plate(p,0,.52,.73,.69,side*.09,-.54,.03);
    joint(p,0,-1.16,0);
    const elbow=new T.Group();elbow.position.y=-1.16;p.add(elbow);elbows.push(elbow);
    plate(elbow,0,.71,1.15,.79,0,-.6,.03,-side*.05);
    plate(elbow,2,.2,.72,.22,side*.32,-.53,.4);
    bar(elbow,3,.09,.4,.05,0,-.55,.46);
    plate(elbow,1,.45,.43,.58,0,-1.33,.11);
    for(let i=0;i<3;i++)bar(elbow,2,.095,.24,.08,-.14+i*.14,-1.39,.43);
    return p;
  }
  const armL=arm(-1),armR=arm(1);
  function leg(side:number){
    const p=new T.Group();p.position.set(side*.59,hipHeight,0);group.add(p);
    joint(p,0,0,0,.3);
    plate(p,1,.53,1.45,.62,0,-.7,0);
    plate(p,0,.78,1.2,.83,0,-.67,.12);
    joint(p,0,-1.43,0,.29);
    const knee=new T.Group();knee.position.y=-thigh;p.add(knee);knees.push(knee);
    plate(knee,2,.68,.5,.49,0,-.03,.49);
    plate(knee,0,.76,1.5,.88,0,-.79,.08);
    plate(knee,1,.52,1.1,.58,0,-.85,-.41);
    bar(knee,3,.08,.68,.05,0,-.72,.56);
    const ankle=new T.Group();ankle.position.y=-shin;knee.add(ankle);ankles.push(ankle);
    plate(ankle,1,.83,.42,1.49,0,-.19,.26);
    plate(ankle,0,.79,.26,.72,0,-.25,.76);
    plate(ankle,2,.71,.12,.38,0,-.33,1.02);
    return p;
  }
  const legL=leg(-1),legR=leg(1);
  for(const [p,buckets] of batches)for(const [m,geos] of buckets.entries()){
    if(!geos.length)continue;
    const geometry=mergeGeometries(geos)!;geos.forEach(g=>g.dispose());
    const mesh=new T.Mesh(geometry,mats[m]);p.add(mesh);
  }
  const glow=new T.Sprite(new T.SpriteMaterial({map:flareMap,color:0x90e7ff,transparent:true,opacity:.07,depthWrite:false,blending:T.AdditiveBlending}));
  glow.scale.set(5,7,1);glow.position.y=4;group.add(glow);
  return {group,body,legL,legR,armL,armR,head,antenna,glow,jet,knees,ankles,elbows,wings};
}

export function poseRobot(r:RobotModel,gait:Gait,time:number,
  blend:number,tilt:number,bank:number,climb:number,throttle:number){
  const {phase,weight:walk,steer,landing}=gait;
  const mix=(a:number,b:number)=>T.MathUtils.lerp(a,b,blend);
  const swing=Math.cos(phase)*walk;
  const shift=-.115*Math.sin(phase)*walk*(1-blend);
  const lean=tilt+(.11*walk+.13*landing)*(1-blend);
  const roll=bank-.14*steer+.33*shift;
  const flare=Math.max(0,-climb);
  const tuck=.27+.17*throttle+.23*climb-.14*flare;
  const float=.09+.045*Math.sin(time*2);
  const left=legPose(phase,walk,landing),drop=left.drop;

  // Pivot the chassis about its hip sockets instead of pitching around the toes.
  r.body.rotation.set(lean,-.115*swing*(1-blend),roll,'ZXY');
  r.body.position.set(0,-hipHeight,0).applyQuaternion(r.body.quaternion);
  r.body.position.y+=hipHeight+mix(-drop,float);
  r.body.position.x+=shift;
  for(let i=0;i<2;i++){
    const side=i?1:-1,leg=i?r.legR:r.legL,arm=i?r.armR:r.armL;
    const ground=i?legPose(phase+Math.PI,walk,landing):left;
    const trail=side*(.13+.08*climb)+bank*.32;
    leg.position.set(side*.59+shift,hipHeight+mix(-drop,float),0);
    leg.rotation.set(mix(ground.hip,tilt*.84-.15+trail),0,
      mix(-shift*.34,side*(.09+.12*flare)+bank*.46));
    r.knees[i].rotation.x=mix(ground.knee,.19+tuck-trail*.56);
    r.ankles[i].rotation.x=mix(ground.ankle,.16-tilt*.38-.29*flare);
    arm.rotation.x=mix(-side*swing*.46-.04,.09+tilt*.43+.09*throttle+side*bank*.33);
    arm.rotation.z=side*mix(.12+.08*walk+.12*landing,.32+.24*flare-.11*tilt)+bank*.3;
    r.elbows[i].rotation.x=mix(-.15-.26*walk-.13*side*swing,-.43-.15*climb+.13*tilt);
    r.wings[i].rotation.z=-side*mix(.08,.5+.23*throttle+.18*flare)+bank*.52;
  }
  r.head.rotation.y=mix(.09*Math.sin(time*.6)*(1-walk)+.25*steer+.08*swing,-bank*.76);
  r.head.rotation.x=-.02-lean*.73-climb*.26;
  r.antenna.scale.setScalar(1+.1*Math.sin(time*3));
  r.glow.material.opacity=.05+.14*throttle;
  r.jet.visible=throttle>.012;
  if (!r.jet.visible) return;
  for(const [i,p] of r.jet.children.entries()){
    const flicker=1+.035*Math.sin(time*31+i)+.02*Math.sin(time*47);
    p.scale.set(1,flicker*(.36+1.25*throttle),1);
    p.rotation.x=tilt*.42-.12*climb;
    p.rotation.z=-bank*.45;
    for(const mesh of p.children){
      if (mesh instanceof T.Sprite) {
        mesh.scale.setScalar(2.6+throttle*2);
        mesh.material.opacity=.68*throttle;
      } else {
        const uniforms=mesh.userData.plumeMaterial.uniforms;
        uniforms.time.value=time+i*.13;
        uniforms.intensity.value=throttle;
      }
    }
  }
}
