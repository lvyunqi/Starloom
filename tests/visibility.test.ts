import {expect,it} from 'vitest';
import * as T from 'three';
import {SPHERE_RADIUS as R} from '../src/geo/sphere';
import {SurfaceView,InstanceWindow,VisibleRanges} from '../src/render3d/visibility';
import {PowerLights} from '../src/render3d/powerLights';
import {powerReport} from '../src/game/powerGrid';
import {newGame} from '../src/game/sim';

function cameraAt(view:SurfaceView,z:number) {
  const c=new T.PerspectiveCamera(50,1,1,6000);
  c.position.z=z;
  c.lookAt(0,0,0);
  c.updateMatrixWorld();
  view.update(c);
  return c;
}

it('culls the far surface even inside the frustum but preserves elevated objects beyond the limb',()=>{
  const view=new SurfaceView();
  const camera=cameraAt(view,3*R);
  expect(view.sees(new T.Vector3(0,0,-R),8)).toBe(false);
  expect(view.sees(new T.Vector3(0,0,R),8)).toBe(true);
  expect(view.sees(new T.Vector3(R,0,0),2)).toBe(false);
  expect(view.sees(new T.Vector3(R,0,0),70)).toBe(true);
  expect(view.sees(new T.Vector3(R+80,0,0),4)).toBe(true);
  const first=view.revision;
  view.update(camera);
  expect(view.revision).toBe(first);
  camera.aspect=.2;camera.updateProjectionMatrix();
  view.update(camera);
  expect(view.sees(new T.Vector3(R+80,0,0),4)).toBe(false);
});

it('remaps picking, phase and power flags when opposite machines share a draw slot',()=>{
  const view=new SurfaceView(),s=newGame(),lights=new PowerLights();
  const dark=s.tiles['50,60']={type:'pole',x:50,y:60};
  const live=s.tiles['100,60']={type:'pole',x:100,y:60};
  s.tiles['101,60']={type:'wind',x:101,y:60};
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),lights.material,2);
  lights.bind(mesh,[dark,live],s);
  mesh.setMatrixAt(0,new T.Matrix4().makeTranslation(0,0,-R));
  mesh.setMatrixAt(1,new T.Matrix4().makeTranslation(0,0,R));
  const batch=new InstanceWindow(mesh);
  const report=powerReport(s);
  for(const index of [1,0,1]) {
    cameraAt(view,(index?1:-1)*(R+80));
    lights.update(report,1,batch.update(view));
    expect(mesh.count).toBe(1);
    expect(mesh.userData.sources).toEqual([index]);
    expect(mesh.instanceColor!.getX(0)).toBe(1-index);
    expect(mesh.instanceColor!.getZ(0)).toBeCloseTo((([dark,live][index].x*.7+18)%6.28));
    const version=mesh.instanceMatrix.version;
    expect(batch.update(view)).toBe(false);
    expect(mesh.instanceMatrix.version).toBe(version);
  }
});

it('keeps a crossing span, restores compressed face ownership and never rewrites an unchanged view',()=>{
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute([
    -1,0,-R, 1,0,-R, 0,1,-R,
    -100,0,R, 100,0,R, 0,1,R,
  ],3));
  geo.setIndex([0,1,2,3,4,5]);
  const spans=new VisibleRanges(geo,[{start:0,id:'back'},{start:1,id:'front'}]);
  const view=new SurfaceView();
  for(const id of ['front','back','front']) {
    cameraAt(view,(id==='front'?1:-1)*(R+90));
    expect(spans.update(view)).toBe(true);
    expect(spans.faces).toEqual([{start:0,id}]);
    expect(geo.drawRange.count).toBe(3);
    expect(geo.index!.getX(0)).toBe(id==='front'?3:0);
    expect(spans.update(view)).toBe(false);
  }
});
