import {STOREY_HEIGHT} from '../game/layout';
import {topFloor} from '../game/labs';
import * as T from 'three';
import {upload,type SurfaceView} from './visibility';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {glyph} from '../cargoIcon';
import {equipment,isKit,type CargoId} from '../game/inventory';
import {ITEMS,MAP_W,RECIPES} from '../game/data';
import {tilePoint} from '../geo/sphere';
import type {ItemId,Tile} from '../game/types';
import {parcelSize} from './planning';

const raw=new Set<ItemId>(['iron_ore','copper_ore','stone','coal','titanium_ore','lodestone','prism_ore']);
const ids=[...Object.keys(ITEMS),...Object.keys(equipment)] as CargoId[];
const columns=Math.ceil(Math.sqrt(ids.length));
const cells=new Map(ids.map((id,i)=>[id,i]));
const capacity=800;

// One shared atlas for parcel labels and floating recipe projections.
// Rasterize the existing inventory artwork once, without network access.
function artwork() {
  const canvas=document.createElement('canvas'),size=96;
  canvas.width=canvas.height=columns*size;
  const ctx=canvas.getContext('2d')!;
  const atlas=new T.CanvasTexture(canvas);
  atlas.colorSpace=T.SRGBColorSpace;
  ids.forEach((id,i)=>{
    const x=i%columns*size,y=Math.floor(i/columns)*size;
    ctx.fillStyle='#08131f';ctx.strokeStyle='#85d5db';ctx.lineWidth=3;
    ctx.beginPath();ctx.arc(x+48,y+48,44,0,Math.PI*2);ctx.fill();ctx.stroke();
    const img=new Image();
    img.onload=()=>{ctx.drawImage(img,x+8,y+8,80,80);atlas.needsUpdate=true;};
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(glyph(id).replace('<svg ','<svg width="96" height="96" '));
  });
  return atlas;
}

function badgeBatch(atlas:T.Texture,top:boolean) {
  const geo=new T.PlaneGeometry(1,1);
  if(top) geo.scale(2.62,2.62,1).rotateX(-Math.PI/2).translate(0,parcelSize.height/2+.034,0);
  const cell=new T.InstancedBufferAttribute(new Float32Array(capacity*2),2).setUsage(T.DynamicDrawUsage);
  geo.setAttribute('atlasCell',cell);
  const mat=new T.MeshBasicMaterial({map:atlas,transparent:true,depthWrite:false,toneMapped:false});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec2 atlasCell;\n'+shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n vMapUv=(vMapUv+atlasCell)/'+columns+'.0;');
  };
  const mesh=new T.InstancedMesh(geo,mat,capacity);
  mesh.frustumCulled=false;mesh.count=0;mesh.renderOrder=3;
  return {mesh,put(id:CargoId,m:T.Matrix4) {
    const k=cells.get(id);
    if(k===undefined||mesh.count>=capacity) return;
    cell.setXY(mesh.count,k%columns,columns-1-Math.floor(k/columns));
    mesh.setMatrixAt(mesh.count++,m);
  },flush(){upload(cell,mesh.count);upload(mesh.instanceMatrix,mesh.count);}};
}

function chunks() {
  const geo=mergeGeometries([
    new T.DodecahedronGeometry(1).scale(.95,.79,1.01).rotateY(.32).translate(-.27,0,.08),
    new T.IcosahedronGeometry(.68).rotateZ(.64).translate(.57,-.16,-.49),
    new T.IcosahedronGeometry(.56).translate(.57,-.23,.62)
  ]);
  return new T.InstancedMesh(geo,new T.MeshStandardMaterial({flatShading:true,metalness:.31,roughness:.57}),capacity);
}

export class CargoView {
  private atlas=artwork();
  private labels=badgeBatch(this.atlas,true);
  private recipes=badgeBatch(this.atlas,false);
  private rocks=chunks();
  private packages=new T.InstancedMesh(new T.BoxGeometry(parcelSize.width,parcelSize.height,parcelSize.depth),
    new T.MeshStandardMaterial({emissive:0x202020,metalness:.32,roughness:.4}),capacity);
  private color=new T.Color();
  private badge=new T.Object3D();
  private machines:{base:T.Vector3;id:ItemId}[]=[];
  constructor(scene:T.Scene) {
    for(const m of [this.rocks,this.packages,this.labels.mesh,this.recipes.mesh]) {
      m.frustumCulled=false;m.count=0;m.instanceMatrix.setUsage(T.DynamicDrawUsage);scene.add(m);
    }
  }
  sync(tiles:Tile[]) {
    this.machines=[];
    for(const root of tiles) {
      const t=root.type==='lab'?root.floors?.at(-1)??root:root;
      if((t.type!=='smelter'&&t.type!=='assembler'&&t.type!=='lab')||!t.recipe) continue;
      const id=Object.keys(RECIPES[t.recipe].out)[0] as ItemId;
      const base=new T.Vector3(...tilePoint(MAP_W-1-t.x,t.y,t.type==='lab'?14+topFloor(root)*STOREY_HEIGHT:t.type==='assembler'?23:19));
      this.machines.push({base,id});
    }
  }
  project(camera:T.Camera,time:number,view:SurfaceView) {
    const batch=this.recipes,b=this.badge;
    batch.mesh.count=0;
    for(const {base,id} of this.machines) {
      if(!view.sees(base,8)) continue;
      const distance=camera.position.distanceTo(base);
      if(distance>290 || base.dot(camera.position)<base.lengthSq()) continue;
      b.position.copy(base).setLength(base.length()+.42*Math.sin(time*2.1));
      b.quaternion.copy(camera.quaternion);
      b.scale.setScalar(Math.max(6,Math.min(10,distance*.054)));
      b.updateMatrix();batch.put(id,b.matrix);
    }
    batch.flush();
  }
  clear(){this.rocks.count=this.packages.count=this.labels.mesh.count=0;}
  put(id:CargoId,m:T.Matrix4,loose=false) {
    const batch=!loose&&!isKit(id)&&raw.has(id)?this.rocks:this.packages;
    if(batch.count>=capacity) return;
    if(batch===this.packages) this.labels.put(id,m);
    batch.setMatrixAt(batch.count,m);
    batch.setColorAt(batch.count++,this.color.set(isKit(id)?'#61bfd1':ITEMS[id].color));
  }
  flush() {
    this.labels.flush();
    for(const batch of [this.packages,this.rocks]) {
      upload(batch.instanceMatrix,batch.count);
      if(batch.instanceColor) upload(batch.instanceColor,batch.count);
    }
  }
}
