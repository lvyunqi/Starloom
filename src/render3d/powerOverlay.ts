import * as THREE from 'three';
import {field,linked,gridNode,loadRatio,powerReport,type Site} from '../game/powerGrid';
import {offset,wrap,type Point} from '../game/layout';
import {pitch} from '../game/rings';
import {MAP_W,MAP_H} from '../game/data';
import {tilePoint,type Vec3} from '../geo/sphere';
import type {GameState,Tile,BuildingId} from '../game/types';

const ground=(p:Point,h=.66)=>tilePoint(MAP_W-1-p.x,p.y,h);
const amber=0xffdf83,red=0xff453d,cyan=0x67edff;
const terminal=(t:Site)=>t.type==='spaceRelay'?19:t.type==='pylon'?19:t.type==='wind'?12:t.type==='pole'?10:5;

// One vertex-coloured draw per layer, including long lines crossing the date seam.
class Batch {
  vertices:number[]=[];
  colors:number[]=[];
  mesh:THREE.Mesh<THREE.BufferGeometry,THREE.MeshBasicMaterial>;
  constructor(opacity:number,order:number){
    this.mesh=new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({
      transparent:true,opacity,side:THREE.DoubleSide,vertexColors:true,depthWrite:false,toneMapped:false
    }));
    this.mesh.renderOrder=order;
  }
  quad(a:Vec3,b:Vec3,c:Vec3,d:Vec3,color:number){
    const rgb=new THREE.Color(color);
    this.vertices.push(...a,...b,...c,...a,...c,...d);
    for(let i=0;i<6;i++)this.colors.push(rgb.r,rgb.g,rgb.b);
  }
  flush(){
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(this.vertices,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(this.colors,3));
    this.mesh.geometry.dispose();this.mesh.geometry=geo;
    this.mesh.visible=!!this.vertices.length;
    this.vertices=[];this.colors=[];
  }
}

export class PowerOverlay {
  group=new THREE.Group();
  private rim=new Batch(.78,5);
  private fill=new Batch(.085,4);
  // Installed circuit links stay visible as a very quiet, blue dashed pulse.
  // Preview links use their own brighter batch so the two states never fight
  // over one material opacity.
  private wires=new Batch(.18,6);
  private previewWires=new Batch(.98,6);
  private alerts=new Batch(1,7);
  private last='';
  private next=0;
  private state?:GameState;
  visibleFields:Tile[]=[];
  constructor(){
    this.group.add(this.fill.mesh,this.rim.mesh,this.wires.mesh,this.previewWires.mesh,this.alerts.mesh);
  }
  private ring(s:GameState,n:Site,color:number,highlight:boolean){
    const r=field(n.type),count=Math.max(40,r*12);
    const point=(a:number,d:number)=>{
      const y=n.y+Math.sin(a)*d;
      return ground({x:n.x+Math.cos(a)*d*Math.max(pitch(n.y,s.geology?.rings),pitch(Math.round(y),s.geology?.rings)),y});
    };
    for(let i=0;i<count;i++){
      const a=2*Math.PI*i/count,b=2*Math.PI*(i+1)/count;
      this.rim.quad(point(a,r),point(b,r),point(b,r-(highlight?.105:.065)),point(a,r-(highlight?.105:.065)),color);
      // A visible field always has a soft blue ground wash. Overload colour
      // remains on the rim and alert marker, keeping the fill readable.
      for(let d=0;d<r;d+=2){
        const outer=Math.min(r,d+2);
        this.fill.quad(point(a,d),point(b,d),point(b,outer),point(a,outer),0x4d9ed0);
      }
    }
  }
  private wire(a:Site,b:Site,preview:boolean){
    const dx=offset(a.x,b.x),dy=b.y-a.y;
    const len=Math.hypot(dx,dy);
    if(!len)return;
    const steps=Math.ceil(len*1.8);
    const pt=(f:number,side:number)=>ground({x:a.x+dx*f-side*dy/len,y:a.y+dy*f+side*dx/len},
      terminal(a)*(1-f)+terminal(b)*f+1.6*Math.sin(f*Math.PI));
    for(let i=0;i<steps;i++){
      const u=i/steps,v=(i+.62)/steps,w=preview?.065:.039;
      (preview?this.previewWires:this.wires).quad(pt(u,w),pt(v,w),pt(v,-w),pt(u,-w),preview?cyan:0x62b9df);
    }
  }
  private bolt(p:Point,height:number,scale=1){
    const v=(x:number,z:number)=>ground({x:p.x+x*scale,y:p.y+z*scale},height);
    // The warning is a transparent emissive glyph. A solid backing plate made
    // it look like a floating brown tile on top of the building.
    this.alerts.quad(v(.02,-.39),v(.23,-.39),v(-.01,.05),v(-.23,.05),0xffdc32);
    this.alerts.quad(v(-.06,-.05),v(.23,-.05),v(-.18,.4),v(-.05,.05),0xffdc32);
  }
  private markerHeight(t:Tile){
    if(t.type==='spaceRelay')return 6.8;
    if(t.type==='pylon')return 5.2;
    if(t.type==='pole')return 4.2;
    if(t.type==='wind')return 5.8;
    return 4.6;
  }
  get pulseOpacity(){return this.wires.mesh.material.opacity;}
  private pulse(time:number){
    // Slow enough to read as a circuit heartbeat, subtle enough not to become
    // another HUD element. Preview lines remain bright and steady.
    this.wires.mesh.material.opacity=.12+.07*(.5+.5*Math.sin(time*2.4));
    this.alerts.mesh.material.opacity=.72+.28*(.5+.5*Math.sin(time*3.1));
  }
  update(s:GameState,time:number,type:string,cells:Point[],edit:Tile[],delta:Point,selected:Tile|undefined,valid:boolean){
    const moving=selected?[]:edit.filter(gridNode);
    const ghosts:Site[]=moving.map(t=>({...t,x:wrap(t.x+delta.x),y:t.y+delta.y}));
    if(type&&type!=='sorter'&&type!=='bridge'){
      for(const p of cells){
        const n={x:p.x,y:p.y,type:type as BuildingId};
        if(gridNode(n))ghosts.push(n);
      }
    }
    const grid=powerReport(s);
    const focus=selected?grid.byTile.get(selected):undefined;
    const mask=new Set(moving);
    const previewing=ghosts.length>0;
    const key=[s.stats.placed,s.stats.removed,selected?.x,selected?.y,selected?.type,type,valid,...ghosts.map(t=>t.x+','+t.y),...grid.regions.map(r=>r.eff.toFixed(4))].join('/');
    const candidate=(n:Tile)=>{
      const r=grid.byTile.get(n);
      return !!r&&(r.eff<1||!!focus&&r===focus||previewing);
    };
    const existing=grid.nodes.filter(n=>!mask.has(n)&&candidate(n));
    // Only installed tiles are pickable. Preview ghosts are rendered below,
    // but should never intercept a click intended for the planet.
    this.visibleFields=existing;
    this.pulse(time);
    if(this.state===s&&this.last===key&&time<this.next)return;
    if(this.state!==s)this.group.userData.signature='';
    this.next=time+.2;this.last=key;this.state=s;
    const palette=(n:Tile)=>{
      const r=grid.byTile.get(n)!;
      return loadRatio(r)>=2?red:focus===r?cyan:r.eff<1?0xff9949:amber;
    };
    const stamp=[key,...existing.map(n=>[n.type,n.x,n.y,palette(n),grid.byTile.get(n)!.eff<1].join(','))];
    const alerts:Tile[]=[];
    for(const [t,r] of grid.byTile)if(r.eff<1&&!mask.has(t)){
      alerts.push(t);stamp.push(t.type+','+t.x+','+t.y);
    }
    const darkArms:Point[]=[];
    for(const [arm,r] of grid.bySorter)if(r.eff<1){
      const a=s.tiles[arm.from],b=s.tiles[arm.to];
      if(!a||!b)continue;
      const p={x:wrap(a.x+offset(a.x,b.x)/2),y:(a.y+b.y)/2};
      darkArms.push(p);stamp.push('arm'+p.x+','+p.y);
    }
    const sig=stamp.join('|');
    if(this.group.userData.signature===sig)return;
    this.group.userData.signature=sig;
    for(const n of existing)this.ring(s,n,palette(n),!!type||grid.byTile.get(n)===focus);
    for(const [a,b] of grid.edges){
      if(!mask.has(a)&&!mask.has(b))this.wire(a,b,false);
    }
    const prior:Site[]=[...existing];
    for(const n of ghosts){
      this.ring(s,n,valid?cyan:red,true);
      if(valid)for(const other of prior)if(linked(s,n,other))this.wire(n,other,true);
      prior.push(n);
    }
    for(const n of alerts){
      const d=field(n.type)-.45;
      if(gridNode(n))this.bolt({x:n.x,y:n.y+(n.y+d>=MAP_H-1?-d:d)},this.markerHeight(n));
      else this.bolt(n,this.markerHeight(n));
    }
    for(const p of darkArms)this.bolt(p,5.4,.78);
    for(const batch of [this.rim,this.fill,this.wires,this.previewWires,this.alerts])batch.flush();
  }
}
