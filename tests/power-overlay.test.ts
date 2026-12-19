import {it,expect} from 'vitest';
import * as T from 'three';
import {newGame,newMachine} from '../src/game/sim';
import {powerReport} from '../src/game/powerGrid';
import {PowerOverlay} from '../src/render3d/powerOverlay';
import {PowerAlerts,warningOpacity} from '../src/render3d/powerAlerts';
import {SurfaceView} from '../src/render3d/visibility';
import {SPHERE_RADIUS} from '../src/geo/sphere';

it('shows a pale yellow field strictly above local capacity, including total blackouts',()=>{
  const s=newGame(), overlay=new PowerOverlay();
  const wind=s.tiles['20,70']={type:'wind' as const,x:20,y:70};
  s.tiles['21,70']=newMachine('smelter',21,70);
  s.tiles['11,70']={type:'wind',x:11,y:70};
  const grid=powerReport(s),region=grid.byTile.get(wind)!;
  const update=(supply:number,selected=false)=>{
    region.supply=supply;
    region.eff=Math.min(1,supply/region.demand);
    overlay.update(s,0,'',[],[],{x:0,y:0},selected?wind:undefined,true,grid);
  };
  update(180);
  expect(overlay.visibleFields).toEqual([]);
  for(const supply of [179.99,80,0]){
    update(supply,supply===80);
    expect(overlay.visibleFields).toEqual([wind]);
    expect(overlay.group.children.some(m=>m.renderOrder===5)).toBe(false);
    const mesh=overlay.group.children.find(m=>m.renderOrder===4) as T.Mesh;
    const rgb=mesh.geometry.getAttribute('color');
    expect(new T.Color(rgb.getX(0),rgb.getY(0),rgb.getZ(0)).getHex()).toBe(0xffeb99);
  }
  update(180);
  expect(overlay.visibleFields).toEqual([]);
  expect(overlay.group.children.find(m=>m.renderOrder===9)?.visible).toBe(false);
});
it('pulses once per second without rebuilding geometry and culls opposite-side anchors',()=>{
  const a=new PowerAlerts(),view=new SurfaceView(),camera=new T.PerspectiveCamera(45,2,.5,3000);
  camera.position.z=SPHERE_RADIUS+100;
  camera.updateMatrixWorld();view.update(camera);
  a.reset([[0,0,SPHERE_RADIUS+8],[0,0,-SPHERE_RADIUS-8]],view);
  const geo=a.mesh.geometry;
  expect(geo.drawRange.count).toBe(12);
  a.animate(.5,390,view);
  expect(a.mesh.material.uniforms.pulse.value).toBeLessThan(.1);
  a.animate(1,390,view);
  expect(a.mesh.material.uniforms.pulse.value).toBeCloseTo(warningOpacity(0));
  expect(warningOpacity(0)).toBeGreaterThan(.65);
  expect(a.mesh.geometry).toBe(geo);
});
