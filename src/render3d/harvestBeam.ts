import * as T from 'three';
import type {RobotModel} from './robot';

const down=new T.Vector3(0,-1,0),up=new T.Vector3(0,1,0);
const light=(color:number,opacity:number)=>new T.MeshBasicMaterial({
  color,opacity,transparent:true,blending:T.AdditiveBlending,depthWrite:false,toneMapped:false
});

// All geometry is reused. The beam starts at the moving palm, even during windup.
export class HarvestBeam {
  private group=new T.Group();
  private shaft=new T.Group();
  private halo=new T.Mesh(new T.IcosahedronGeometry(1,1),light(0x36dcff,.32));
  private spark=new T.InstancedMesh(new T.OctahedronGeometry(.24),light(0xffdc8c,.96),18);
  private mote=new T.Object3D();
  private aim=new T.Quaternion();
  private v=new T.Vector3();
  private origin=new T.Vector3();
  private weight=0;
  constructor(){
    const tube=new T.CylinderGeometry(1,1,1,8,1,true).translate(0,.5,0);
    for(const [radius,color,alpha] of [[.09,0xfaffff,1],[.23,0x51edff,.6],[.48,0x169fff,.18]]){
      const mesh=new T.Mesh(tube,light(color,alpha));
      mesh.scale.set(radius,1,radius);
      this.shaft.add(mesh);
    }
    this.spark.frustumCulled=false;
    this.group.add(this.shaft,this.halo,this.spark);
  }
  update(scene:T.Scene,r:RobotModel,end:T.Vector3|undefined,dt:number,time:number){
    this.group.visible=false;
    this.weight+=((end?1:0)-this.weight)*(1-Math.exp(-14*dt));
    if(!end&&this.weight<.01)return;
    if(end){
      this.v.copy(end);
      r.armR.parent!.worldToLocal(this.v).sub(r.armR.position).normalize();
      this.aim.setFromUnitVectors(down,this.v);
    }
    r.armR.quaternion.slerp(this.aim,this.weight);
    r.elbows[1].rotation.x*=1-this.weight;
    if(!end||this.weight<.85)return;
    if(!this.group.parent)scene.add(this.group);
    this.group.visible=true;
    r.elbows[1].localToWorld(this.origin.set(0,-1.56,.13));
    this.v.subVectors(end,this.origin);
    const pulse=1+.16*Math.sin(time*34)+.08*Math.cos(time*57);
    this.shaft.position.copy(this.origin);
    this.shaft.scale.set(pulse,this.v.length(),pulse);
    this.shaft.quaternion.setFromUnitVectors(up,this.v.normalize());
    this.halo.position.copy(end).setLength(end.length()+1.25);
    this.halo.scale.setScalar(1.7*pulse);
    this.spark.position.copy(this.halo.position);
    this.spark.quaternion.setFromUnitVectors(up,this.v.copy(end).normalize());
    for(let i=0;i<this.spark.count;i++){
      const age=(i*.63+time*(2+i%4*.43))%1,a=i*2.4,d=age*(1+i%5);
      this.mote.position.set(Math.sin(a)*d,age*(8-7*age),Math.cos(a)*d);
      this.mote.scale.setScalar(1.5*(1-age));
      this.mote.updateMatrix();
      this.spark.setMatrixAt(i,this.mote.matrix);
    }
    this.spark.instanceMatrix.needsUpdate=true;
  }
}
