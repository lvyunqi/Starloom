import * as THREE from 'three';
import { offset,wrap, socket as port,socketAt,storagePad,STORAGE_SLOTS,storageBeltCell,address,mounting as socket } from '../game/layout';
import { buildDeck,elevation } from './beltKit';
import { downstream, adjacent, entries, track, connections } from '../game/logistics';
import type { BeltTile, Tile } from '../game/types';
import { TILE_ALT } from './geoKit';
import {pitch} from '../game/rings';
import { MAP_W, DIRS, type Direction, type GameState } from '../game';
import { harvest } from '../game/mining';
import { tilePoint, beltQuat, SPHERE_RADIUS } from '../geo/sphere';
import { MAP_H } from '../game/data';
type Cell={x:number;y:number};
const point=(a:Cell,h:number)=>new THREE.Vector3(...tilePoint(MAP_W-1-a.x,a.y,h));
const turn=(a:Cell,d:Direction)=>new THREE.Quaternion(...beltQuat(MAP_W-1-a.x,a.y,(4-d)%4));
export const assemblerScale=3.45;
export function mount(t:Cell & Partial<Pick<Tile,'type'|'wide'|'facing'>>,toward:Cell) {
  if(t.type!=='assembler'||!t.wide) return socket(t,toward);
  const {side,slot}=port(t,toward);
  const [dx,dy]=DIRS[side];
  // World units at the casing, independent of the 4x4 construction footprint.
  const pitch=Math.PI*(SPHERE_RADIUS+TILE_ALT)/MAP_H;
  const width=pitch*Math.sin(Math.PI*(t.y+.5)/MAP_H);
  const vent=slot===0 && side%2!==(t.facing??1)%2;
  const depth=(vent?4.82:4.1)*assemblerScale;
  return {x:wrap(t.x+(dx*depth+Math.abs(dy)*slot*10)/width),
    y:t.y+(dy*depth+Math.abs(dx)*slot*10)/pitch};
}
const steel=new THREE.MeshStandardMaterial({color:0x39485e,metalness:0.56,roughness:0.32});
const trim=new THREE.MeshStandardMaterial({color:0xe3c69a});
// The local +Z axis always points from the pickup to the delivery foot.
const film=new THREE.PlaneGeometry(1,1).rotateX(Math.PI/2);
const flow=new THREE.ShaderMaterial({
  transparent:true,depthWrite:false,side:THREE.DoubleSide,
  uniforms:{clock:{value:0}},
  vertexShader:`
    varying vec2 v;
    void main(){
      v=uv;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
  fragmentShader:`
    uniform float clock;
    varying vec2 v;
    void main(){
      float side=abs(v.x*2.-1.);
      float phase=fract(2.*v.y+side*.14-clock*1.55);
      float pulse=pow(phase,3.)*(1.-smoothstep(.9,1.,phase));
      float edge=1.-smoothstep(.72,1.,side);
      vec3 tint=mix(vec3(.015,.18,.23),vec3(.38,1.,.94),pulse);
      gl_FragColor=vec4(tint,.93*edge);
      #include <colorspace_fragment>
    }`
});
const square=new THREE.PlaneGeometry(3.8,3.8).rotateX(-Math.PI/2);
const plate=new THREE.MeshBasicMaterial({transparent:true,depthTest:false,depthWrite:false,toneMapped:false,side:THREE.DoubleSide,opacity:.86});

export class PortHints {
  group=new THREE.Group();
  private pads=new THREE.InstancedMesh(square,plate,2048);
  private key='';
  constructor() {
    this.pads.frustumCulled=false;this.pads.renderOrder=15;
    this.group.add(this.pads);
  }
  update(s:GameState,type:string,x:number,y:number,a:Cell|undefined,b:Cell|undefined,time:number) {
    flow.uniforms.clock.value=time;
    this.group.visible=type==='sorter'||type==='belt';
    if(!this.group.visible) {this.key='';return;}
    x=Math.round(x);y=Math.round(y);
    const key=JSON.stringify([type,x,y,a,b,s.stats.placed,s.stats.removed,s.sorters?.length]);
    if(key===this.key) return;
    this.key=key;
    let count=0;
    const dummy=new THREE.Object3D();
    const color=new THREE.Color();
    for(const t of Object.values(s.tiles)) {
      if(t.type==='belt'||t.type==='wind'||t.type==='solar'||Math.abs(offset(x,t.x))>18*(t.pitch??1)||Math.abs(y-t.y)>14) continue;
      const direct=(t.type==='well'||t.type==='miner'||t.type==='pump')||t.type==='storage';
      if(type==='sorter' && direct) continue;
      const selected=a && address(t)===address(a)?b:b && address(t)===address(b)?a:undefined;
      for(const [side,[dx,dy]] of DIRS.entries()) {
        if((t.type==='well'||t.type==='miner'||t.type==='pump') && side!==(t.facing??1)) continue;
        const lanes=t.type==='storage'?STORAGE_SLOTS:t.wide&&!direct&&t.type!=='smelter'?[-1,0,1]:[0];
        for(const i of lanes) {
          if(count>=this.pads.instanceMatrix.count) break;
          const p=socketAt(t,side,i);
          const outside=t.type==='storage'?storageBeltCell(t,side,i,s):null;
          const active=type==='sorter'?selected && port(t,selected).id===p.id:
            [a,b].some(c=>c && (t.type==='smelter'&&t.wide ? address(p)===address(c) :
              t.type==='storage' ? !!outside&&address(outside)===address(c) :
              wrap(p.x+dx*(t.pitch??1))===c.x && p.y+dy===c.y));
          const w=t.type==='smelter' ? .79 : 1;
          const shift=t.wide ? .3 : .61;
          const pad=t.type==='storage'?storagePad(t,side,i):{
            x:t.x+offset(t.x,p.x)*w+dx*shift*(t.pitch??1),y:t.y+(p.y-t.y)*w+dy*shift
          };
          dummy.position.copy(point(pad,2.6));
          dummy.quaternion.copy(turn(t,0));
          dummy.scale.setScalar(active?1.22:1);
          dummy.updateMatrix();
          this.pads.setMatrixAt(count,dummy.matrix);
          this.pads.setColorAt(count++,color.setHex(active?0x42ffd1:0xffffff));
        }
      }
    }
    this.pads.count=count;
    this.pads.instanceMatrix.needsUpdate=true;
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
  private cross:THREE.SpriteMaterial;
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
  update(s:GameState,tiles:Tile[],bodies:Record<string,THREE.BufferGeometry>,scale:(type:string)=>number,delta?:Cell,valid=true,stacking=false) {
    const shift=JSON.stringify([delta,valid,stacking,tiles.map(t=>t.type==='storage'?t.stacked:t.type==='belt'?[t.dir,t.bridge?.dir]:t.facing)]);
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
        body.scale.setScalar(t.type==='wind'?1:scale(t.type));
        if(stacking && t.type==='storage') {
          body.position.copy(point(t,TILE_ALT+10.3*((t.stacked??0)+1)));
        } else if(t.type==='storage') for(let i=1;i<=(t.stacked??0);i++){
          const layer=body.clone();
          layer.position.copy(point(t,TILE_ALT+10.3*i));
          this.group.add(layer);
        }
      }
      if(delta) continue;
      const mark=new THREE.Sprite(this.cross);
      mark.position.copy(point(t,t.type==='belt'?1.6+elevation(t,.5):5));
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
export function arm(root:THREE.Group,a:Cell,b:Cell,preview?:THREE.Material) {
  const start=point(a,beamHeight), end=point(b,beamHeight);
  // Short furnace spans need room for the pickup shoe over the belt.
  const gap=start.distanceTo(end);
  if(gap>0 && gap<5) {
    const belt=Number.isInteger(a.x)&&Number.isInteger(a.y)?start:end;
    const other=belt===start?end:start;
    belt.lerp(other,1-5/gap);
  }
  const pivot=new THREE.Group();
  root.add(pivot);
  pivot.position.lerpVectors(start,end,0.5);
  pivot.up.copy(pivot.position).normalize();
  pivot.lookAt(end);
  const length=start.distanceTo(end);
  mesh(pivot,block,preview??steel).scale.set(2.9,beamDepth,length);
  const depth=Math.min(1.2,length*.16);
  const postHeight=beamHeight-TILE_ALT;
  const clearance=parcelSize.width+.85;
  for(const side of [-1,1]) {
    const rail=mesh(pivot,block,preview??trim);
    rail.position.set(side*1.28,beamDepth/2+.1,0);
    rail.scale.set(.35,.32,length);
    const z=side*(length-depth)/2;
    const lintel=mesh(pivot,block,preview??steel);
    lintel.position.z=z;
    lintel.scale.set(clearance+1.1,beamDepth,depth);
    for(const sign of [-1,1]) {
      const post=mesh(pivot,block,preview??trim);
      post.position.set(sign*(clearance+.48)/2,-postHeight/2,z);
      post.scale.set(.48,postHeight,depth*.78);
    }
  }
  const strip=mesh(pivot,film,flow);
  strip.scale.set(2.2,1,Math.max(length*.68,length-2.8));
  strip.position.y=beamDepth/2+.04;
  strip.renderOrder=14;
  return {pivot,length};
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
  update(s:GameState,cells:(Cell & {dir:Direction})[],type:string,geo:THREE.BufferGeometry|undefined,scale:number,ok:boolean,focus:number|null,links:{from:string;to:string}[],end?:Cell|null) {
    const key=JSON.stringify([s.seed,cells,type,ok,end,focus,links,s.stats.placed,s.stats.removed]);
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
      const mark=(p:Cell)=>{
        const m=mesh(this.group,rim,ok?this.gold:this.edge);
        m.position.copy(point(p,3));m.quaternion.copy(turn(p,0));m.scale.setScalar(.45);
      };
      for(const b of belts) {
        const n=adjacent(temp,b,b.dir);
        const link=n?.type==='belt' && downstream(b,n);
        if(link && s.tiles[address(link)] && link.dir!==(b.dir+2)%4) {affected.add(link);mark(link);}
        const network=connections(temp);
        if(network.incoming.get(b)?.some(l=>!l.sorter) || network.outgoing.get(b)?.some(l=>!l.sorter)) mark(b);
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
      for(const b of belts) {
        const mid=track(b,entries(temp,b)[0],0.5);
        const arrow=mesh(this.group,triangle,this.edge);
        arrow.position.copy(point(mid,2+elevation(b,.5)));
        arrow.up.copy(arrow.position).normalize();
        arrow.lookAt(point({x:mid.x+mid.dx*.1*(b.pitch??1),y:mid.y+mid.dy*.1},2+elevation(b,.5)));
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
        mesh(base,rim,this.edge);
        if(end && (a.x!==end.x||a.y!==end.y)) {
          const src=s.tiles[address(a)]??a,dst=s.tiles[address(end)]??end;
          arm(this.group,mount(src,dst),mount(dst,src),this.edge);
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
      } else if(type!=='wind' && type!=='solar') {
        if(type==='smelter'||type==='assembler'||type==='storage') {
          const half=type==='assembler'?20:10;
          for(const [x,z] of DIRS) {
            const border=mesh(base,block,this.edge);
            border.position.set(x*half,.1,z*half);
            border.scale.set(x?.26:half*2,.15,z?.26:half*2);
          }
        }
        for(const [x,z] of DIRS) for(const lane of type==='storage'?[-.45,.45]:type==='smelter'?[0]:[-1,0,1]) {
          const slot=mesh(base,block,this.edge);
          const w=type==='smelter'||type==='storage'?8:type==='assembler'?17:10;
          slot.position.set(w*x+9*lane*z,1,-w*z+9*lane*x);
          slot.scale.set(x?1:3,1,z?1:3);
        }
      }
    }
  }
}
