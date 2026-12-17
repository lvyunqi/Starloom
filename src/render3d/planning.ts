import * as THREE from 'three';
import { MAP_W, DIRS, type Direction, type GameState } from '../game';
import { harvest } from '../game/mining';
import { tilePoint, beltQuat } from '../geo/sphere';
type Cell={x:number;y:number};
const point=(a:Cell,h:number)=>new THREE.Vector3(...tilePoint(MAP_W-1-a.x,a.y,h));
const turn=(a:Cell,d:Direction)=>new THREE.Quaternion(...beltQuat(MAP_W-1-a.x,a.y,(4-d)%4));
const steel=new THREE.MeshStandardMaterial({color:0x39485e,metalness:0.56,roughness:0.32});
const trim=new THREE.MeshStandardMaterial({color:0xe3c69a});
const lamp=new THREE.MeshBasicMaterial({color:0xffbb42});
const block=new THREE.BoxGeometry();
const triangle=new THREE.ConeGeometry(1.65,3,4).rotateX(Math.PI/2);
const rim=new THREE.RingGeometry(6,6.6,32).rotateX(-Math.PI/2);
const sector=new THREE.CircleGeometry(1,40,-Math.PI/4,Math.PI/2).rotateX(Math.PI/2).rotateY(Math.PI/2);
function mesh(parent:THREE.Object3D,geo:THREE.BufferGeometry,material:THREE.Material) {
  const m=new THREE.Mesh(geo,material);
  parent.add(m);
  if(material.transparent) m.renderOrder=12;
  return m;
}
export function arm(root:THREE.Group,a:Cell,b:Cell,preview?:THREE.Material) {
  const start=point(a,3.6), end=point(b,3.6);
  const pivot=new THREE.Group();
  root.add(pivot);
  pivot.position.lerpVectors(start,end,0.5);
  pivot.up.copy(pivot.position).normalize();
  pivot.lookAt(end);
  const length=start.distanceTo(end);
  mesh(pivot,block,preview??steel).scale.set(2.9,0.8,length);
  for(const side of [-1,1]) {
    const rail=mesh(pivot,block,preview??trim);
    rail.position.set(side*1.28,0.55,0);
    rail.scale.set(0.35,0.45,length);
    const foot=mesh(pivot,block,preview??trim);
    foot.position.set(0,-1,side*(length/2-0.8));
    foot.scale.set(3.7,3,1.45);
  }
  for(const z of [-2,2]) mesh(pivot,triangle,preview??lamp).position.set(0,0.85,z);
}

export class Blueprint {
  group=new THREE.Group();
  private key='';
  private mat=new THREE.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,opacity:0.43,side:THREE.DoubleSide});
  private edge=this.mat.clone();
  private fill=this.mat.clone();
  constructor(){ this.edge.opacity=0.92; this.fill.opacity=0.14; this.mat.side=THREE.FrontSide; this.mat.opacity=0.24; }
  update(s:GameState,cells:(Cell & {dir:Direction})[],type:string,geo:THREE.BufferGeometry|undefined,scale:number,ok:boolean,end?:Cell|null) {
    const key=JSON.stringify([s.seed,cells,type,ok,end]);
    if(key===this.key) return;
    this.key=key;
    this.group.clear();
    const color=ok?0x299cff:0xff3042;
    this.mat.color.setHex(color); this.fill.color.setHex(color); this.edge.color.setHex(ok?0x74eaff:0xff5151);
    for(const a of cells) {
      const base=new THREE.Group();
      this.group.add(base);
      base.position.copy(point(a,0.45));
      base.quaternion.copy(turn(a,a.dir));
      if(type==='sorter') {
        mesh(base,rim,this.edge);
        if(end && (a.x!==end.x||a.y!==end.y)) arm(this.group,a,end,this.mat);
        continue;
      }
      if(type==='belt'||type==='bridge') {
        const h=type==='bridge'?4:0.7;
        const deck=mesh(base,block,this.mat);
        deck.scale.set(4.5,1,20); deck.position.y=h;
        mesh(base,triangle,this.edge).position.y=h+1;
        continue;
      }
      if(geo) mesh(base,geo,this.mat).scale.setScalar(scale);
      mesh(base,rim,this.edge);
      mesh(base,triangle,this.edge).position.set(0,1,9.2);
      if(type==='miner') {
        const fan=mesh(base,sector,this.fill);
        fan.scale.setScalar(65);
        for(const c of harvest(s._map!,{...a,facing:a.dir}).cells) {
          const mark=mesh(this.group,rim,this.edge);
          mark.position.copy(point(c,4)); mark.quaternion.copy(turn(c,0));
        }
        const socket=mesh(base,block,this.edge);
        socket.position.set(0,2.2,9); socket.scale.set(5,0.55,0.65);
      } else if(type!=='wind' && type!=='solar') {
        for(const [x,z] of DIRS) {
          const socket=mesh(base,block,this.edge);
          socket.position.set(6*x,1,-6*z);
          socket.scale.set(x?0.75:3,1,z?0.75:3);
        }
      }
    }
  }
}
