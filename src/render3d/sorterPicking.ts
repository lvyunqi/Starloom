import * as THREE from 'three';
import type { Sorter } from '../game/types';
import type { arm } from './planning';

type Carrier = ReturnType<typeof arm>;
type View = { camera: THREE.Camera; width: number; height: number };

// Use the actual beam transform, including the extended pickup shoe on short
// runs. The two tile centres can both be far from the visible arm.
function project(view:View,pivot:THREE.Group,z=0) {
  const p=new THREE.Vector3(0,0,z).applyMatrix4(pivot.matrixWorld).project(view.camera);
  return {px:(1+p.x)*view.width*.5,py:(1-p.y)*view.height*.5,visible:Math.abs(p.z)<=1};
}

export function pickSorter(view:View,arms:ReadonlyMap<Sorter,Carrier>,ray:THREE.Raycaster,
  px:number,py:number,tileDistance?:number) {
  let exact:Sorter|undefined,near:Sorter|undefined;
  let depth=tileDistance??ray.far,margin=9;
  for(const [sorter,{pivot,length,startHeight,endHeight}] of arms) {
    // Reject distant beams before testing their individual rails and posts.
    const radius=length*.5+7+Math.abs(startHeight-endHeight);
    if(ray.ray.distanceSqToPoint(pivot.position)<=radius*radius) {
      const hit=ray.intersectObject(pivot,true)[0];
      if(hit&&hit.distance<depth){depth=hit.distance;exact=sorter;}
    }
    // Never steal a hit on an actual building, belt or nearer arm. Only
    // expand the touch target in empty space around the projected beam.
    if(exact||tileDistance!==undefined||ray.ray.origin.distanceTo(pivot.position)>ray.far)continue;
    const a=project(view,pivot,-length*.5),b=project(view,pivot,length*.5);
    if(!a.visible||!b.visible)continue;
    const dx=b.px-a.px,dy=b.py-a.py;
    const t=THREE.MathUtils.clamp(((px-a.px)*dx+(py-a.py)*dy)/(dx*dx+dy*dy||1),0,1);
    const distance=Math.hypot(px-a.px-t*dx,py-a.py-t*dy);
    if(distance<margin){near=sorter;margin=distance;}
  }
  return exact??near;
}

export function* sorterCenters(view:View,arms:ReadonlyMap<Sorter,Carrier>) {
  for(const [sorter,{pivot}] of arms) {
    const p=project(view,pivot);
    if(p.visible)yield {sorter,px:p.px,py:p.py};
  }
}

const selected=new THREE.MeshBasicMaterial({color:0x51ffc1,toneMapped:false});
const removing=new THREE.MeshBasicMaterial({color:0xff304b,toneMapped:false});
// Change only the selected instance. The direction film and its power
// warning have their own animation and must stay live.
export class SorterMarks {
  constructor(private cross:THREE.SpriteMaterial){}
  private marks:THREE.Sprite[]=[];
  private previous?:Sorter;
  private removal?:readonly Sorter[];
  private originals=new Map<THREE.Mesh,THREE.Material>();
  clear(){
    for(const [piece,material] of this.originals)piece.material=material;
    this.originals.clear();
    for(const mark of this.marks)mark.removeFromParent();
    this.marks.length=0;
    this.previous=undefined;
    this.removal=undefined;
  }
  update(arms:ReadonlyMap<Sorter,Carrier>,focus?:Sorter,remove?:readonly Sorter[]){
    if(this.previous===focus&&this.removal===remove)return;
    this.clear();
    this.previous=focus;
    this.removal=remove;
    const paint=(sorter:Sorter,material:THREE.Material)=>{
      const arm=arms.get(sorter);
      if(!arm)return;
      for(const piece of arm.pivot.children) {
        if(!(piece instanceof THREE.Mesh)||piece.material.transparent)continue;
        this.originals.set(piece,piece.material);
        piece.material=material;
      }
    };
    if(focus&&!remove?.includes(focus))paint(focus,selected);
    for(const sorter of remove??[]){
      const carrier=arms.get(sorter);
      if(!carrier)continue;
      paint(sorter,removing);
      const mark=new THREE.Sprite(this.cross);
      mark.scale.setScalar(4.5);
      mark.renderOrder=16;
      mark.raycast=()=>{};
      carrier.pivot.add(mark);
      this.marks.push(mark);
    }
  }
}
