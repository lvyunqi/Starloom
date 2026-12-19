import * as THREE from 'three';
import {InstanceWindow,upload,type SurfaceView} from './visibility';
import { MAP_W, MAP_H, type MachineTile, type GameState } from '../game';
import { harvest } from '../game/mining';
import { tilePoint, tileQuat } from '../geo/sphere';

const band = new THREE.TorusGeometry(3.8,0.5,6,32).rotateX(Math.PI/2);
const arc = new THREE.TorusGeometry(3.8,0.28,5,9,Math.PI*0.62).rotateX(Math.PI/2);
const chip = new THREE.OctahedronGeometry(0.52);
const steel = new THREE.MeshStandardMaterial({color:0xb7ccdd,metalness:0.62,roughness:0.32,emissive:0x233347});
const amber = new THREE.MeshBasicMaterial({color:0xffc358});
const dust = new THREE.MeshBasicMaterial({color:0xd5faff});
const turn = new THREE.Matrix4(), work = new THREE.Matrix4();

export class OreMarkers extends THREE.Group {
  private sites: { base:THREE.Matrix4; owners:MachineTile[] }[]=[];
  private sweeps?:THREE.InstancedMesh;
  private chips?:THREE.InstancedMesh;
  private hoops?:InstanceWindow;

  rebuild(s:GameState) {
    for(const child of this.children) (child as THREE.InstancedMesh).dispose();
    this.clear();
    const sites = new Map<number,typeof this.sites[number]>();
    for(const t of Object.values(s.tiles)) {
      if(t.type!=='miner') continue;
      for(const {x,y} of harvest(s._map!,t).cells) {
        const key=y*MAP_W+x;
        if(!sites.has(key)) {
          const lon=MAP_W-1-x;
          const base=new THREE.Matrix4().compose(new THREE.Vector3(...tilePoint(lon,y,3.9)),
            new THREE.Quaternion(...tileQuat(lon,y)),new THREE.Vector3(Math.sin((y+0.5)*Math.PI/MAP_H),1,1));
          sites.set(key,{base,owners:[]});
        }
        sites.get(key)!.owners.push(t);
      }
    }
    this.sites=[...sites.values()];
    const count=this.sites.length;
    const hoops=new THREE.InstancedMesh(band,steel,count);
    this.sweeps=new THREE.InstancedMesh(arc,amber,count);
    this.chips=new THREE.InstancedMesh(chip,dust,count*2);
    this.sites.forEach(({base},i)=>hoops.setMatrixAt(i,base));
    this.hoops=new InstanceWindow(hoops,5);
    this.sweeps.frustumCulled=this.chips.frustumCulled=false;
    this.add(hoops,this.sweeps,this.chips);
  }

  animate(time:number,view:SurfaceView) {
    if(!this.sweeps || !this.chips || !this.hoops) return;
    this.hoops.update(view);
    let n=0;
    for(const i of this.hoops.indices){
      const {base,owners}=this.sites[i];
      if(!owners.some(t=>t.working)) continue;
      const phase=time*2.4+i*1.77;
      work.copy(base).multiply(turn.makeRotationY(phase)).multiply(turn.makeTranslation(0,0.54,0));
      this.sweeps.setMatrixAt(n,work);
      for(let j=0;j<2;j++) {
        const p=(time*1.4+i*0.38+j*0.5)%1;
        work.copy(base).multiply(turn.makeRotationY(phase+j*3)).multiply(turn.makeTranslation(4*(1-p),0.3+p*4,0));
        work.multiply(turn.makeScale(1-p,1-p,1-p));
        this.chips.setMatrixAt(2*n+j,work);
      }
      n++;
    }
    this.sweeps.count=n; this.chips.count=n*2;
    upload(this.sweeps.instanceMatrix,n);
    upload(this.chips.instanceMatrix,2*n);
  }
}
