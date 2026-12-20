import {expect,it} from 'vitest';
import {Color,InstancedMesh,Mesh,Raycaster,Vector3} from 'three';
import {ITEMS} from '../src/game/data';
import {newGame,newMachine} from '../src/game/sim';
import {powerReport} from '../src/game/powerGrid';
import {getBuildingKit} from '../src/render3d/geoKit';
import {PowerLights} from '../src/render3d/powerLights';
import {matrixTint} from '../src/render3d/researchLight';
import {floorAltitude,LAB_HEIGHT} from '../src/render3d/storey';
import {STOREY_HEIGHT} from '../src/game/layout';

it('keeps all 12 openings recessed and aligns the bearing surfaces with the next floor',()=>{
  const body=getBuildingKit().bodies.lab;
  const mesh=new Mesh(body);
  body.computeBoundingBox();
  expect(body.boundingBox!.min.y).toBeCloseTo(0);
  expect(body.boundingBox!.max.y*2).toBeCloseTo(LAB_HEIGHT);
  const yAxis=new Vector3(0,1,0);
  for(let face=0;face<4;face++){
    const direction=new Vector3(0,0,-1).applyAxisAngle(yAxis,face*Math.PI/2);
    const depth=(x:number)=>{
      const origin=new Vector3(x,1.5,12).applyAxisAngle(yAxis,face*Math.PI/2);
      return new Raycaster(origin,direction).intersectObject(mesh)[0]?.distance;
    };
    for(const slot of [-1,0,1])expect(depth(slot*2*Math.PI)).toBeGreaterThan(4);
    for(const pier of [-Math.PI,Math.PI])expect(depth(pier)).toBeCloseTo(12-1.72*2*Math.PI);
  }
  expect(floorAltitude({type:'lab'},7)).toBeCloseTo(7*LAB_HEIGHT);
  expect(floorAltitude({type:'storage'},7)).toBeCloseTo(7*STOREY_HEIGHT);
  expect(floorAltitude({type:'belt'},3)).toBe(18);
});

it('tints the full research assembly by visible storey, including after culling and an outage',()=>{
  const s=newGame(),lights=new PowerLights(),tint=new Color();
  const root=s.tiles['20,67']=newMachine('lab',20,67,'blue_matrix');
  const upper=newMachine('lab',20,67,'purple_matrix');
  root.floors=[upper];
  s.tiles['20,68']={type:'wind',x:20,y:68};
  root.working=upper.working=true;
  const mesh=new InstancedMesh(lights.glazing,lights.glass,2);
  lights.bind(mesh,[{x:20,y:67},{x:20,y:67,storey:1}],s);
  const read=(i:number)=>{mesh.getColorAt(i,tint);return tint.getHexString();};
  lights.update(powerReport(s),1);
  expect(read(0)).toBe(ITEMS.blue_matrix.color.slice(1));
  expect(read(1)).toBe(ITEMS.purple_matrix.color.slice(1));
  const version=mesh.instanceColor!.version;
  lights.update(powerReport(s),2);
  expect(mesh.instanceColor!.version).toBe(version);
  upper.working=false;
  lights.update(powerReport(s),3);
  expect(read(1)).toBe('000000');
  expect(read(0)).not.toBe('000000');
  mesh.count=1;mesh.userData.sources=[1];
  upper.working=true;
  lights.update(powerReport(s),4,true);
  expect(read(0)).toBe(ITEMS.purple_matrix.color.slice(1));
  delete s.tiles['20,68'];
  lights.update(powerReport(s),5);
  expect(read(0)).toBe('000000');
  for(const id of ['blue_matrix','red_matrix','yellow_matrix','purple_matrix','green_matrix'] as const){
    root.recipe=id;
    expect(matrixTint(root,false,tint).getHexString()).toBe(ITEMS[id].color.slice(1));
  }
  root.recipe=null;
  expect(matrixTint(root,false,tint).getHex()).toBe(0);
});
