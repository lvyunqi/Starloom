import * as THREE from 'three';
import {upload,type SurfaceView} from './visibility';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {SPHERE_RADIUS} from '../geo/sphere';
import type {GameState,Tile} from '../game/types';

function aircraft(drone:boolean){
  const body=drone?new THREE.BoxGeometry(1.8,.9,3.4):new THREE.CylinderGeometry(1.1,1.4,6,8).rotateX(Math.PI/2);
  const fin=new THREE.BoxGeometry(drone?5:4,.25,1.15).translate(0,0,-.7);
  const tip=drone?new THREE.BoxGeometry(1,.4,1).translate(0,.52,.55):new THREE.ConeGeometry(1.12,2.6,8).rotateX(Math.PI/2).translate(0,0,4.3);
  const motor=new THREE.CylinderGeometry(.38,.56,1.8,8).rotateX(Math.PI/2).translate(drone?2:1.7,0,-1);
  const geometry=mergeGeometries([body,fin,tip,motor,motor.clone().rotateZ(Math.PI)]);
  const mesh=new THREE.InstancedMesh(geometry,new THREE.MeshStandardMaterial({
    color:0xbac7ce,metalness:.65,roughness:.35,emissive:drone?0x0a465b:0x755123
  }),256);
  mesh.frustumCulled=false;
  mesh.count=0;
  return mesh;
}

// Draw only the atmospheric portions of interplanetary routes. The controller
// uses the saved job clock so pausing or loading cannot desynchronise travel.
export class FleetView {
  private drone=aircraft(true);
  private rocket=aircraft(false);
  private pose=new THREE.Object3D();
  private a=new THREE.Vector3();
  private b=new THREE.Vector3();
  private axis=new THREE.Vector3();
  private direction=new THREE.Vector3();
  private normal=new THREE.Vector3();
  constructor(scene:THREE.Scene,private point:(x:number,y:number)=>readonly number[]){
    scene.add(this.drone,this.rocket);
  }
  update(s:GameState,view:SurfaceView){
    this.drone.count=this.rocket.count=0;
    let lane=0;
    const fly=(owner:Tile,other:Tile|undefined,left:number,total:number)=>{
      const mesh=other?this.drone:this.rocket;
      if(!owner||mesh.count>=mesh.instanceMatrix.count)return;
      const start=total-left,returning=left<total/2;
      if(!other&&Math.min(left,start)>4)return;
      const {pose,a,b,normal,axis,direction}=this;
      const height=(t:Tile)=>t.type==='relay'?51:35;
      a.fromArray(this.point(owner.x,owner.y));
      const shift=(lane++%9)-4;
      if(other){
        b.fromArray(this.point(other.x,other.y));
        const fraction=Math.min(start,left)*2/total;
        axis.crossVectors(a,b);
        if(axis.lengthSq()<1e-10)axis.set(0,1,0).cross(a);
        axis.normalize();
        normal.copy(a).applyAxisAngle(axis,a.angleTo(b)*fraction);
        const rise=Math.sin(Math.PI*fraction);
        pose.position.copy(normal).multiplyScalar(SPHERE_RADIUS+THREE.MathUtils.lerp(height(owner),height(other),fraction)+rise*(18+lane%5*3));
        pose.position.addScaledVector(axis,shift*1.8*rise);
        direction.crossVectors(axis,normal).multiplyScalar(returning?-1:1);
        pose.up.copy(normal);
      }else{
        const seconds=Math.min(left,start);
        axis.set(0,1,0).cross(a).normalize();
        pose.position.copy(a).multiplyScalar(SPHERE_RADIUS+height(owner)+seconds*seconds*15).addScaledVector(axis,shift*2.5);
        direction.copy(a);
        pose.up.copy(axis);
      }
      if(!view.sees(pose.position,6)) return;
      pose.lookAt(direction.add(pose.position));
      pose.updateMatrix();
      mesh.setMatrixAt(mesh.count++,pose.matrix);
    };
    for(const f of s.freight??[])fly(s.tiles[f.owner],f.range==='local'?s.tiles[f.from===f.owner?f.to:f.from]:undefined,f.left,f.total);
    for(const j of [s.scouting,s.deploying])if(j)fly(s.tiles[j.owner],undefined,j.left,j.total);
    for(const mesh of [this.drone,this.rocket])upload(mesh.instanceMatrix,mesh.count);
  }
}
