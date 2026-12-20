import {stackable,topFloor} from '../game/labs';
import {portless} from '../game/powerGrid';
import * as THREE from 'three';
import { offset,wrap,tripleFace,portPad,STORAGE_SLOTS,address,mounting as socket } from '../game/layout';
import {floorAltitude,floorPort} from './storey';
import { buildDeck,elevation } from './beltKit';
import { sorterSpan,sorterTile,downstream, adjacent, entries, track, connections } from '../game/logistics';
import type { BeltTile, Tile, PortRef, Dock } from '../game/types';
export type { Dock } from '../game/types';
import { TILE_ALT } from './geoKit';
import {pitch} from '../game/rings';
import { MAP_W, DIRS, type Direction, type GameState } from '../game';
import { harvest } from '../game/mining';
import { tilePoint, beltQuat } from '../geo/sphere';
import { MAP_H } from '../game/data';
type Cell={x:number;y:number};
const point=(a:Cell,h:number)=>new THREE.Vector3(...tilePoint(MAP_W-1-a.x,a.y,h));
const turn=(a:Cell,d:Direction)=>new THREE.Quaternion(...beltQuat(MAP_W-1-a.x,a.y,(4-d)%4));
export { assemblerScale } from './scale';
export const mount=socket;
// Longitude is shorter at high latitudes. Match both the model and its
// projected ports to the width of this ring, including 90 degree rotations.
export function cellScale(y:number,step:number,facing:number,type?:string):readonly [number,number,number] {
  const width=tripleFace(type)?Math.sin(Math.PI*(y+.5)/MAP_H)*step:1;
  return facing%2?[1,1,width] as const:[width,1,1] as const;
}
const steel=new THREE.MeshStandardMaterial({color:0x39485e,metalness:0.56,roughness:0.32});
const trim=new THREE.MeshStandardMaterial({color:0xe3c69a});
// The local +Z axis always points from the pickup to the delivery foot.
const film=new THREE.PlaneGeometry(1,1).rotateX(Math.PI/2);
const flow=new THREE.ShaderMaterial({
  transparent:true,depthWrite:false,side:THREE.DoubleSide,
  uniforms:{clock:{value:0},outage:{value:false}},
  vertexShader:`
    varying vec2 v;
    void main(){
      v=uv;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader:`
    uniform float clock;
    uniform bool outage;
    varying vec2 v;
    void main(){
      float side=abs(v.x*2.-1.);
      float phase=fract(2.*v.y+side*.14-clock*1.55);
      float pulse=pow(phase,3.)*(1.-smoothstep(.9,1.,phase));
      float edge=1.-smoothstep(.72,1.,side);
      vec3 tint=mix(vec3(.015,.18,.23),vec3(.38,1.,.94),pulse);
      if(outage)tint=vec3(1.,.012,.008)*(.76+.37*sin(clock*4.2));
      gl_FragColor=vec4(tint,.93*edge);
      #include <colorspace_fragment>
    }`
});
const warningFlow=flow.clone();
warningFlow.uniforms.clock=flow.uniforms.clock;
warningFlow.uniforms.outage.value=true;
const square=new THREE.PlaneGeometry(3.15,3.15).rotateX(-Math.PI/2);
const plate=new THREE.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false,side:THREE.DoubleSide,opacity:.86});

type Pad=Dock & {pad:Cell;key:string};
function dockKey(d?:Dock) {
  return d && address(d.t)+'@'+d.storey+':'+d.port.side+'_'+d.port.slot;
}

export class PortHints {
  group=new THREE.Group();
  private pads=new THREE.InstancedMesh(square,plate,2048);
  private focusMesh=new THREE.Mesh(new THREE.RingGeometry(2.5,3.05,4,1,Math.PI/4).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({color:0x66ffdf,transparent:true,depthTest:false,depthWrite:false,toneMapped:false,side:THREE.DoubleSide}));
  private key='';
  private world?:GameState;
  private entries:Pad[]=[];
  private currentFocus?:Pad;
  private previousFocus?:Pad;
  private source?:Pad;
  private changedAt=0;
  constructor() {
    this.pads.frustumCulled=false;this.pads.renderOrder=15;
    this.focusMesh.renderOrder=16;this.focusMesh.visible=false;
    this.group.add(this.pads,this.focusMesh);
  }
  pick(px:number,py:number,project:(x:number,y:number,alt:number)=>{px:number;py:number;visible:boolean}) {
    if(!this.group.visible) return;
    // A small hysteresis keeps the same channel under a resting fingertip.
    let nearest:Pad|undefined,best=14;
    for(const e of this.entries) {
      const p=project(e.pad.x,e.pad.y,2.6+floorAltitude(e.t,e.storey));
      if(!p.visible) continue;
      const d=Math.hypot(px-p.px,py-p.py);
      const score=e===this.currentFocus?d-1.3:d;
      if(d<14 && score<best) {nearest=e;best=score;}
    }
    return nearest;
  }
  update(s:GameState,type:string,x:number,y:number,a:Cell|undefined,b:Cell|undefined,time:number,source?:Dock,target?:Dock) {
    flow.uniforms.clock.value=time;
    this.group.visible=type==='sorter'||type==='belt';
    if(!this.group.visible) {
      this.key='';this.currentFocus=this.previousFocus=this.source=undefined;this.focusMesh.visible=false;
      return;
    }
    x=Math.round(x);y=Math.round(y);
    const key=[type,x,y,s.stats.placed,s.stats.removed].join('/');
    if(key!==this.key||s!==this.world) {
      this.key=key;this.world=s;
      this.entries=[];
      const marker=new THREE.Object3D();
      for(const t of Object.values(s.tiles)) {
        if(t.type==='belt'||portless(t.type)||Math.abs(offset(x,t.x))>18*(t.pitch??1)||Math.abs(y-t.y)>14) continue;
        const fixed=t.type==='well'||t.type==='miner'||t.type==='pump';
        if(type==='sorter'&&fixed) continue;
        const lanes=t.type==='storage'?STORAGE_SLOTS:t.wide&&!fixed?[-1,0,1]:[0];
        const top=topFloor(t);
        for(let storey=0;storey<=top;storey++) for(const [side,[dx,dy]] of DIRS.entries()) {
          if(fixed&&side!==(t.facing??1)) continue;
          for(const slot of lanes) {
            if(this.entries.length>=this.pads.instanceMatrix.count) break;
            const pad=floorPort(t,portPad(t,side,slot),storey);
            const dock={t,storey,port:{side,slot}};
            marker.position.copy(point(pad,2.6+floorAltitude(t,storey)));
            marker.quaternion.copy(turn(t,0));marker.updateMatrix();
            this.pads.setMatrixAt(this.entries.length,marker.matrix);
            this.entries.push({...dock,pad,key:dockKey(dock)!});
          }
        }
      }
      this.pads.count=this.entries.length;
      this.pads.instanceMatrix.needsUpdate=true;
      this.currentFocus=this.source=undefined;
      this.color();
    }
    const src=dockKey(source),dst=dockKey(target);
    if(src!==this.source?.key || (dst??src)!==this.currentFocus?.key) {
      this.source=this.entries.find(e=>e.key===src);
      const next=this.entries.find(e=>e.key===(dst??src));
      this.previousFocus=next?.t===this.currentFocus?.t?this.currentFocus:undefined;
      this.currentFocus=next;this.changedAt=time;
      this.color();
    }
    const to=this.currentFocus;
    this.focusMesh.visible=!!to;
    if(!to) return;
    const from=this.previousFocus??to;
    const u=Math.min(1,(time-this.changedAt)/.16),ease=1-(1-u)**3;
    const pos={x:wrap(from.pad.x+offset(from.pad.x,to.pad.x)*ease),y:from.pad.y+(to.pad.y-from.pad.y)*ease};
    this.focusMesh.position.copy(point(pos,2.72+floorAltitude(to.t,from.storey+(to.storey-from.storey)*ease)));
    this.focusMesh.quaternion.copy(turn(pos,0));
    this.focusMesh.scale.setScalar(1.18+.26*Math.sin(u*Math.PI)+.04*Math.sin(time*6));
  }
  private color() {
    const white=new THREE.Color(0xffffff),cyan=new THREE.Color(0x26ffd0);
    this.entries.forEach((e,i)=>this.pads.setColorAt(i,e===this.currentFocus||e===this.source?cyan:white));
    if(this.pads.instanceColor) this.pads.instanceColor.needsUpdate=true;
  }
}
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

export class RemovalPreview {
  group=new THREE.Group();
  private previous:Tile[]=[];
  private shift='';
  private deck?:THREE.BufferGeometry;
  private red=new THREE.MeshBasicMaterial({color:0xff152c,transparent:true,opacity:.56,depthTest:false,depthWrite:false});
  readonly cross:THREE.SpriteMaterial;
  constructor() {
    const cv=document.createElement('canvas');
    cv.width=cv.height=64;
    const ctx=cv.getContext('2d')!;
    ctx.lineCap='round';
    ctx.beginPath();
    ctx.moveTo(14,14); ctx.lineTo(50,50);
    ctx.moveTo(50,14); ctx.lineTo(14,50);
    ctx.strokeStyle='#360411'; ctx.lineWidth=18; ctx.stroke();
    ctx.strokeStyle='#ff3646'; ctx.lineWidth=11; ctx.stroke();
    this.cross=new THREE.SpriteMaterial({map:new THREE.CanvasTexture(cv),depthTest:false,depthWrite:false,transparent:true});
  }
  update(s:GameState,tiles:Tile[],bodies:Record<string,THREE.BufferGeometry>,scale:(type:string)=>number,delta?:Cell,valid=true,stacking=false,storey?:number) {
    const shift=JSON.stringify([delta,valid,stacking,storey,tiles.map(t=>stackable(t)?topFloor(t):t.type==='belt'?[t.dir,t.bridge?.dir]:t.facing)]);
    if(shift===this.shift && tiles.length===this.previous.length && tiles.every((t,i)=>this.previous[i]===t)) return;
    this.shift=shift;
    this.red.color.setHex(delta&&valid?0x26ff9e:0xff152c);
    this.previous=tiles.slice();
    this.group.clear();
    this.deck?.dispose();
    this.deck=undefined;
    const belts:BeltTile[]=[];
    for(const original of tiles) {
      const t=delta?{...original,x:(original.x+delta.x+MAP_W)%MAP_W,y:original.y+delta.y}:original;
      if(t.type==='belt') {
        belts.push(t);
      } else if(bodies[t.type]) {
        const body=mesh(this.group,bodies[t.type],this.red);
        body.position.copy(point(t,TILE_ALT));
        body.quaternion.copy(turn(t,t.facing??1));
        body.scale.set(...cellScale(t.y,pitch(t.y,s.geology?.rings),t.facing??1,t.type)).multiplyScalar(t.type==='wind'?1:scale(t.type));
        if(stackable(t) && (stacking||storey!==undefined)) {
          const floor=stacking?topFloor(t)+1:storey!;
          body.position.copy(point(t,TILE_ALT+floorAltitude(t,floor)));
        } else if(stackable(t)) for(let i=1;i<=topFloor(t);i++){
          const layer=body.clone();
          layer.position.copy(point(t,TILE_ALT+floorAltitude(t,i)));
          this.group.add(layer);
        }
      }
      if(delta) continue;
      const mark=new THREE.Sprite(this.cross);
      mark.position.copy(point(t,t.type==='belt'?1.6+elevation(t,.5):5+floorAltitude(t,storey)));
      mark.scale.setScalar(6);
      mark.renderOrder=16;
      this.group.add(mark);
    }
    if(belts.length) {
      this.deck=buildDeck(s,belts,false);
      mesh(this.group,this.deck,this.red);
    }
  }
}
export const parcelSize={width:2.65,height:1.65,depth:2.85};
export const beamHeight=5.05;
const beamDepth=.64;
export const suspendedY=-(beamDepth+parcelSize.height)/2-.08;
const railPaint=[trim,trim,new THREE.MeshStandardMaterial({color:0x38c9ef}),new THREE.MeshStandardMaterial({color:0xffb02e})];
export function arm(root:THREE.Group,a:Cell,b:Cell,preview?:THREE.Material,startHeight=0,endHeight=startHeight,tier=1) {
  const baseHeight=Math.max(startHeight,endHeight);
  const height=beamHeight+baseHeight;
  const start=point(a,height), end=point(b,height);
  const pivot=new THREE.Group();
  root.add(pivot);
  pivot.position.lerpVectors(start,end,0.5);
  pivot.up.copy(pivot.position).normalize();
  pivot.lookAt(end);
  const length=start.distanceTo(end);
  mesh(pivot,block,preview??steel).scale.set(2.9,beamDepth,length);
  const depth=Math.min(1.2,length*.16);
  const accent=railPaint[tier];
  if(tier>1)for(let i=1;i<=tier;i++){
    const clamp=mesh(pivot,block,preview??accent);
    clamp.position.set(0,.14,length*(i/(tier+1)-.5));
    clamp.scale.set(3.55,.84,Math.min(.62,length*.09));
  }

  const clearance=parcelSize.width+.85;
  for(const side of [-1,1]) {
    const rail=mesh(pivot,block,preview??accent);
    rail.position.set(side*1.28,beamDepth/2+.1,0);
    rail.scale.set(.35,.32,length);
    const postHeight=height-TILE_ALT-(side<0?startHeight:endHeight);
    const z=side*(length-depth)/2;
    const lintel=mesh(pivot,block,preview??steel);
    lintel.position.z=z;
    lintel.scale.set(clearance+1.1,beamDepth,depth);
    for(const sign of [-1,1]) {
      const post=mesh(pivot,block,preview??accent);
      post.position.set(sign*(clearance+.48)/2,-postHeight/2,z);
      post.scale.set(.48,postHeight,depth*.78);
    }
  }
  const strip=mesh(pivot,film,flow);
  strip.scale.set(2.2,1,Math.max(length*.68,length-2.8));
  strip.position.y=beamDepth/2+.04;
  strip.renderOrder=14;
  const setOutage=(dark:boolean)=>{strip.material=dark?warningFlow:flow;};
  return {pivot,length,baseHeight,startHeight,endHeight,setOutage};
}

export class Blueprint {
  group=new THREE.Group();
  private deck?:THREE.BufferGeometry;
  private gold=new THREE.MeshBasicMaterial({color:0xffcf54,transparent:true,depthTest:false,depthWrite:false,side:THREE.DoubleSide});
  private belt=this.gold.clone();
  private accent=this.gold.clone();
  private key='';
  private mat=new THREE.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,opacity:0.43,side:THREE.DoubleSide});
  private edge=this.mat.clone();
  private fill=this.mat.clone();
  constructor(){ this.edge.opacity=0.92; this.fill.opacity=0.14; this.mat.side=THREE.FrontSide; this.mat.opacity=0.24; this.accent.opacity=.43; this.accent.side=THREE.FrontSide; }
  update(s:GameState,cells:(Cell & {dir:Direction})[],type:string,geo:THREE.BufferGeometry|undefined,scale:number,ok:boolean,focus:number|null,links:{from:string;to:string}[],end?:Cell|null,startStorey=0,endStorey=0,startPort?:PortRef,endPort?:PortRef) {
    const key=JSON.stringify([s.seed,cells,type,ok,end,startStorey,endStorey,startPort,endPort,focus,links,s.stats.placed,s.stats.removed]);
    if(key===this.key) return;
    this.key=key;
    this.group.clear();
    this.deck?.dispose();
    this.deck=undefined;
    if(!cells.length) return;
    const color=ok?0x24ed8d:0xff3042;
    this.mat.color.setHex(color); this.fill.color.setHex(color); this.edge.color.setHex(ok?0x82ffbb:0xff5151);
    if(type==='belt') {
      const temp={...s,tiles:{...s.tiles}};
      const belts:BeltTile[]=cells.map(c=>({...c,pitch:pitch(c.y,s.geology?.rings),type:'belt',items:[]}));
      for(const b of belts) temp.tiles[b.x+','+b.y]=b;
      const affected=new Set(belts);
      const mark=(p:Cell,h=0)=>{
        const m=mesh(this.group,rim,ok?this.gold:this.edge);
        m.position.copy(point(p,3+h));m.quaternion.copy(turn(p,0));m.scale.setScalar(.45);
      };
      for(const b of belts) {
        const n=adjacent(temp,b,b.dir);
        const link=n?.type==='belt' && downstream(b,n);
        if(link && s.tiles[address(link)] && link.dir!==(b.dir+2)%4) {affected.add(link);mark(link,elevation(link,.5));}
        const network=connections(temp);
        if(network.incoming.get(b)?.some(l=>!l.sorter) || network.outgoing.get(b)?.some(l=>!l.sorter)) mark(b,elevation(b,.5));
      }
      for(const link of links) {
        const a=temp.tiles[link.from],b=temp.tiles[link.to];
        if(!a||!b) continue;
        const start=mount(a,b),finish=mount(b,a);
        arm(this.group,start,finish,this.edge);
        mark(a.type==='belt'?finish:start);
      }
      this.deck=buildDeck(temp,[...affected]);
      this.belt.color.setHex(color);
      this.belt.opacity=0.68;
      mesh(this.group,this.deck,this.belt);
      for(const [i,b] of belts.entries()) {
        if(b.fine&&i%3&&i!==belts.length-1)continue;
        const mid=track(b,entries(temp,b)[0],0.5);
        const arrow=mesh(this.group,triangle,this.edge);
        arrow.position.copy(point(mid,2+elevation(b,.5)));
        arrow.up.copy(arrow.position).normalize();
        arrow.lookAt(point({x:mid.x+mid.dx*.1*(b.pitch??1),y:mid.y+mid.dy*.1},2+elevation(b,.5)));
        if(b.fine)arrow.scale.setScalar(.68);
        arrow.renderOrder=13;
      }
      return;
    }
    for(const [i,a] of cells.entries()) {
      const base=new THREE.Group();
      this.group.add(base);
      base.position.copy(point(a,0.45));
      base.quaternion.copy(turn(a,a.dir));
      if(type==='sorter') {
        const src=sorterTile(s,address(a),startStorey);
        base.position.copy(point(a,.45+floorAltitude(src??{},startStorey)));
        mesh(base,rim,this.edge);
        if(end && (a.x!==end.x||a.y!==end.y)) {
          const dst=sorterTile(s,address(end),endStorey);
          const span=src&&dst?sorterSpan(s,src,dst,startPort,endPort):null;
          arm(this.group,
            floorPort(src??a,span?.start??mount(src??a,dst??end,startPort),startStorey),
            floorPort(dst??end,span?.end??mount(dst??end,src??a,endPort),endStorey),this.edge,
            floorAltitude(src??{},startStorey),floorAltitude(dst??{},endStorey));
        }
        continue;
      }
      if(type==='bridge') {
        const h=4;
        const deck=mesh(base,block,this.mat);
        deck.scale.set(4.5,1,20); deck.position.y=h;
        mesh(base,triangle,this.edge).position.y=h+1;
        continue;
      }
      base.scale.set(...cellScale(a.y,pitch(a.y,s.geology?.rings),a.dir,type));
      if(geo) mesh(base,geo,i===focus && ok?this.accent:this.mat).scale.setScalar(scale);
      mesh(base,rim,this.edge);
      if(i===focus) mesh(base,rim,this.gold).scale.setScalar(1.18);
      mesh(base,triangle,i===focus?this.gold:this.edge).position.set(0,1,9.2);
      if(type==='miner') {
        const fan=mesh(base,sector,this.fill);
        fan.scale.setScalar(24);
        for(const c of harvest(s._map!,{...a,facing:a.dir}).cells) {
          const mark=mesh(this.group,rim,this.edge);
          mark.scale.setScalar(.6); mark.position.copy(point(c,4)); mark.quaternion.copy(turn(c,0));
        }
        const socket=mesh(base,block,this.edge);
        socket.position.set(0,2.2,5); socket.scale.set(5,0.55,0.65);
      } else if(type==='well'||type==='pump'){
        const outlet=mesh(base,block,this.edge);
        outlet.position.set(0,2,5);outlet.scale.set(4,.5,.65);
      } else if(!portless(type as Tile['type'])) {
        if(type==='smelter'||type==='assembler'||type==='lab'||type==='storage') {
          const half=(type==='assembler'||type==='lab')?8*Math.PI:4*Math.PI;
          for(const [x,z] of DIRS) {
            const border=mesh(base,block,this.edge);
            border.position.set(x*half,.1,z*half);
            border.scale.set(x?.26:half*2,.15,z?.26:half*2);
          }
        }
        for(const [x,z] of DIRS) for(const lane of [-1,0,1]) {
          const slot=mesh(base,block,this.edge);
          const w=type==='smelter'||type==='storage'?9.5:(type==='assembler'||type==='lab')?21.7:10;
          const step=(type==='assembler'||type==='lab')?4*Math.PI:tripleFace(type)?2*Math.PI:9;
          slot.position.set(w*x+step*lane*z,2,-w*z+step*lane*x);
          slot.scale.set(x?1:3,1,z?1:3);
        }
      }
    }
  }
}
