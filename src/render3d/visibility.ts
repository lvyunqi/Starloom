import * as T from 'three';
import { SPHERE_RADIUS } from '../geo/sphere';

// The planet is an opaque occluder. Test the entire bounding sphere against
// both the tangent cone and its contact plane, including elevated silhouettes.
export class SurfaceView {
  private frustum=new T.Frustum();
  private projection=new T.Matrix4();
  private clip=new T.Matrix4();
  private eye=new T.Vector3();
  private rotation=new T.Quaternion();
  private axis=new T.Vector3();
  private distance=0;
  private sin=0;
  private cos=0;
  private contact=0;
  revision=0;

  update(camera:T.Camera) {
    if(this.revision && this.eye.distanceToSquared(camera.position)<.64 &&
       Math.abs(this.rotation.dot(camera.quaternion))>.9999995 &&
       this.projection.equals(camera.projectionMatrix)) return;
    this.revision++;
    this.eye.copy(camera.position);
    this.rotation.copy(camera.quaternion);
    this.projection.copy(camera.projectionMatrix);
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(this.projection,camera.matrixWorldInverse));
    this.distance=this.eye.length();
    this.axis.copy(this.eye).normalize();
    this.sin=(SPHERE_RADIUS-3)/this.distance;
    this.cos=Math.sqrt(Math.max(0,1-this.sin*this.sin));
    this.contact=this.distance*this.cos*this.cos;
  }

  sees(p:T.Vector3,radius:number) {
    // Cover sub-threshold camera movement between visibility updates.
    const distanceSq=this.eye.distanceToSquared(p);
    const r=radius+1.5+.003*Math.sqrt(distanceSq);
    for(const plane of this.frustum.planes) if(plane.distanceToPoint(p)<-r) return false;
    const z=this.distance-this.axis.dot(p);
    if(this.sin>=1 || z-r<=this.contact) return true;
    const clearance=z*this.sin-r;
    return clearance<=0 || clearance*clearance<=Math.max(0,distanceSq-z*z)*this.cos*this.cos;
  }
}

// Upload only the used prefix of an instance or index buffer.
export function upload(attribute:T.BufferAttribute,count:number) {
  attribute.clearUpdateRanges();
  if(!count) return;
  attribute.addUpdateRange(0,count*attribute.itemSize);
  attribute.needsUpdate=true;
}

// Slots in the compact draw buffer map back to original simulation objects.
// Keep the source matrices separate so panning never loses a hidden instance.
export class InstanceWindow {
  readonly poses:T.Matrix4[]=[];
  readonly indices:number[]=[];
  private bounds:T.Sphere[]=[];
  private revision=-1;
  constructor(readonly mesh:T.InstancedMesh,padding=0) {
    if(!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    for(let i=0;i<mesh.count;i++) {
      const m=new T.Matrix4();
      mesh.getMatrixAt(i,m);
      this.poses.push(m);
      const sphere=mesh.geometry.boundingSphere!.clone().applyMatrix4(m);
      sphere.radius+=padding;
      this.bounds.push(sphere);
    }
    mesh.frustumCulled=false;
    mesh.userData.sources=this.indices;
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  }

  update(view:SurfaceView) {
    if(this.revision===view.revision) return false;
    this.revision=view.revision;
    const {indices,mesh}=this;
    let count=0,dirty=false;
    for(let i=0;i<this.bounds.length;i++) {
      const b=this.bounds[i];
      if(!view.sees(b.center,b.radius)) continue;
      if(indices[count]!==i) {
        mesh.setMatrixAt(count,this.poses[i]);
        indices[count]=i;
        dirty=true;
      }
      count++;
    }
    if(!dirty && count===mesh.count) return false;
    mesh.count=indices.length=count;
    mesh.boundingSphere=null;
    mesh.boundingBox=null;
    if(dirty) upload(mesh.instanceMatrix,count);
    return true;
  }
}

// Preserve one draw call for a merged deck or plasma network. Each range
// encloses all its vertices, so a long span can cross the viewport even when
// neither endpoint is visible. Offsets are triangle numbers for ray picking.
export class VisibleRanges<A extends {start:number}> {
  private source:T.TypedArray;
  private bounds:T.Sphere[]=[];
  private revision=-1;
  private shown:number[]=[];
  readonly faces:A[]=[];
  constructor(private geometry:T.BufferGeometry,private ranges:A[],private padding=0) {
    const index=geometry.index!;
    this.source=index.array.slice();
    index.setUsage(T.DynamicDrawUsage);
    const pos=geometry.getAttribute('position'),box=new T.Box3(),v=new T.Vector3();
    for(let i=0;i<ranges.length;i++) {
      box.makeEmpty();
      const end=this.end(i);
      for(let j=ranges[i].start*3;j<end;j++) box.expandByPoint(v.fromBufferAttribute(pos,this.source[j]));
      this.bounds.push(box.getBoundingSphere(new T.Sphere()));
    }
  }

  private end(i:number) {
    return i+1<this.ranges.length?this.ranges[i+1].start*3:this.source.length;
  }

  update(view:SurfaceView) {
    if(this.revision===view.revision) return false;
    this.revision=view.revision;
    let n=0,dirty=false;
    for(let i=0;i<this.bounds.length;i++) {
      const b=this.bounds[i];
      if(!view.sees(b.center,b.radius+this.padding)) continue;
      if(this.shown[n]!==i) dirty=true;
      this.shown[n++]=i;
    }
    if(!dirty && this.shown.length===n && this.geometry.drawRange.count!==Infinity) return false;
    this.shown.length=n;
    this.faces.length=0;
    const index=this.geometry.index!;
    let count=0;
    for(const i of this.shown) {
      const start=this.ranges[i].start*3,end=this.end(i);
      this.faces.push({...this.ranges[i],start:count/3});
      index.array.set(this.source.subarray(start,end),count);
      count+=end-start;
    }
    this.geometry.setDrawRange(0,count);
    upload(index,count);
    return true;
  }
}
