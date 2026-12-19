import * as THREE from 'three';
import {VisibleRanges,type SurfaceView} from './visibility';
import {linkPath,PlasmaLinks} from './plasmaLinks';
import {field,linked,gridNode,type PowerStats,powerReport,type Site} from '../game/powerGrid';
import {PowerAlerts,housingHeight} from './powerAlerts';
import {wrap,type Point} from '../game/layout';
import {pitch} from '../game/rings';
import {MAP_W} from '../game/data';
import {tilePoint,type Vec3} from '../geo/sphere';
import type {GameState,Tile,BuildingId,Sorter} from '../game/types';

const ground=(p:Point,h=.66)=>tilePoint(MAP_W-1-p.x,p.y,h);
const shortage=(r:PowerStats)=>r.demand>r.supply;
const paleYellow=0xffeb99;
const amber=0xffdf83,red=0xff453d,cyan=0x67edff;

// One vertex-coloured draw per layer, including long lines crossing the date seam.
class Batch {
  vertices:number[]=[];
  colors:number[]=[];
  private indices:number[]=[];
  private spans:{start:number}[]=[];
  private ranges?:VisibleRanges<{start:number}>;
  mesh:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>;
  constructor(opacity:number,order:number){
    this.mesh=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({
      transparent:true,opacity,side:THREE.DoubleSide,vertexColors:true,depthWrite:false,toneMapped:false
    }));
    this.mesh.renderOrder=order;
  }
  begin(){this.spans.push({start:this.indices.length/3});}
  quad(a:Vec3,b:Vec3,c:Vec3,d:Vec3,color:number){
    const rgb=new THREE.Color(color);
    const k=this.vertices.length/3;
    this.vertices.push(...a,...b,...c,...d);
    this.indices.push(k,k+1,k+2,k,k+2,k+3);
    for(let i=0;i<4;i++)this.colors.push(rgb.r,rgb.g,rgb.b);
  }
  cull(view?:SurfaceView){
    if(view&&this.ranges?.update(view)) this.mesh.visible=this.mesh.geometry.drawRange.count>0;
  }
  flush(view?:SurfaceView){
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.vertices,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3));
    geo.setIndex(this.indices);
    this.ranges=new VisibleRanges(geo,this.spans);
    this.mesh.geometry.dispose();this.mesh.geometry=geo;
    this.mesh.visible=!!this.vertices.length;
    this.vertices=[];this.colors=[];this.indices=[];this.spans=[];
    this.cull(view);
  }
}

export class PowerOverlay {
  group=new THREE.Group();
  private rim=new Batch(.64,5);
  private fill=new Batch(.085,4);
  private wires=new PlasmaLinks();
  private previewWires=new Batch(.98,6);
  private alerts=new PowerAlerts();
  private network?:Map<Tile,PowerStats>;
  private batches=[this.rim,this.fill,this.previewWires];
  private last='';
  private state?:GameState;
  visibleFields:Tile[]=[];
  constructor(){
    this.group.add(this.fill.mesh,this.rim.mesh,this.wires.mesh,this.previewWires.mesh,this.alerts.mesh);
  }
  private ring(s:GameState,n:Site,color:number,highlight:boolean){
    this.rim.begin();this.fill.begin();
    const r=field(n.type),count=Math.max(40,r*12);
    const point=(a:number,d:number)=>{
      const y=n.y+Math.sin(a)*d;
      return ground({x:n.x+Math.cos(a)*d*Math.max(pitch(n.y,s.geology?.rings),pitch(Math.round(y),s.geology?.rings)),y});
    };
    for(let i=0;i<count;i++){
      const a=2*Math.PI*i/count,b=2*Math.PI*(i+1)/count;
      this.rim.quad(point(a,r),point(b,r),point(b,r-(highlight?.105:.065)),point(a,r-(highlight?.105:.065)),color);
      for(let d=0;d<r;d+=2){
        const outer=Math.min(r,d+2);
        this.fill.quad(point(a,d),point(b,d),point(b,outer),point(a,outer),color===paleYellow?paleYellow:0x4d9ed0);
      }
    }
  }
  private previewLink(a:Site,b:Site){
    this.previewWires.begin();
    const {steps,point:pt}=linkPath(a,b);
    for(let i=0;i<steps;i++){
      const u=i/steps,v=(i+.62)/steps,w=.065;
      this.previewWires.quad(pt(u,w),pt(v,w),pt(v,-w),pt(u,-w),cyan);
    }
  }
  update(s:GameState,time:number,type:string,cells:Point[],edit:Tile[],delta:Point,selected:Tile|undefined,valid:boolean,grid=powerReport(s),view?:SurfaceView,
    height=390,carriers?:ReadonlyMap<Sorter,{pivot:THREE.Group}>){
    const moving=selected?[]:edit.filter(gridNode);
    const ghosts:Site[]=moving.map(t=>({...t,x:wrap(t.x+delta.x),y:t.y+delta.y}));
    if(type&&type!=='sorter'&&type!=='bridge'){
      for(const p of cells){
        const n={x:p.x,y:p.y,type:type as BuildingId};
        if(gridNode(n))ghosts.push(n);
      }
    }
    const focus=selected?grid.byTile.get(selected):undefined;
    const mask=new Set(moving);
    const previewing=ghosts.length>0;
    this.wires.update(time,grid.edges,mask,view);
    this.alerts.animate(time,height,view);
    for(const batch of this.batches) batch.cull(view);
    const key=[s.stats.placed,s.stats.removed,selected?.x,selected?.y,selected?.type,type,valid,...ghosts.map(t=>t.x+','+t.y),shortage(grid.offline),...grid.regions.map(shortage)].join('/');
    if(this.state===s&&this.last===key&&this.network===grid.byTile)return;
    const candidate=(n:Tile)=>{
      const r=grid.byTile.get(n);
      return !!r&&(shortage(r)||!!focus&&r===focus||previewing);
    };
    const existing=grid.nodes.filter(n=>!mask.has(n)&&candidate(n));
    // Only installed tiles are pickable. Preview ghosts are rendered below,
    // but should never intercept a click intended for the planet.
    this.visibleFields=existing;
    this.network=grid.byTile;this.last=key;this.state=s;
    const palette=(n:Tile)=>{
      const r=grid.byTile.get(n)!;
      return shortage(r)?paleYellow:focus===r?cyan:amber;
    };
    const anchors:Vec3[]=[];
    for(const [t,r] of grid.byTile)if(shortage(r)&&!mask.has(t)){
      anchors.push(ground(t,housingHeight(t)));
    }
    for(const [arm,r] of grid.bySorter)if(shortage(r)){
      const centre=carriers?.get(arm)?.pivot.position;
      if(centre)anchors.push(centre.toArray());
    }
    this.alerts.reset(anchors,view);
    for(const n of existing)this.ring(s,n,palette(n),!!type||grid.byTile.get(n)===focus);
    const prior:Site[]=[...existing];
    for(const n of ghosts){
      this.ring(s,n,valid?cyan:red,true);
      if(valid)for(const other of prior)if(linked(s,n,other))this.previewLink(n,other);
      prior.push(n);
    }
    for(const batch of this.batches)batch.flush(view);
  }
}
