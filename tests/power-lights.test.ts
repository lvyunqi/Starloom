import {expect,it} from 'vitest';
import {BoxGeometry,Group,InstancedMesh,Scene} from 'three';
import {newGame,newMachine} from '../src/game/sim';
import {powerReport} from '../src/game/powerGrid';
import {circuitReadout} from '../src/powerHud';
import {PowerLights,inactiveProducer,unpowered} from '../src/render3d/powerLights';
import {arm} from '../src/render3d/planning';

it('reports zero supply on an idle disconnected pole, and zero load on a live one',()=>{
  const s = newGame();
  const pole = s.tiles['12,70'] = {type:'pole',x:12,y:70};
  const region = () => powerReport(s).byTile.get(pole)!;
  expect(region().eff).toBe(1);
  expect(unpowered(region())).toBe(true);
  expect(circuitReadout(region())).toMatchObject({dark:true,load:'—',arc:0});
  s.tiles['16,70']={type:'wind',x:16,y:70};
  expect(circuitReadout(region())).toMatchObject({dark:false,load:'0%',arc:0});
  s.tiles['11,70']=newMachine('refinery',11,70);
  expect(circuitReadout(region())).toMatchObject({dark:false,overload:true,arc:100,balance:'缺口'});
  expect(unpowered(region())).toBe(false);
  expect(unpowered(undefined)).toBe(false);
});

it('updates same-model lamps independently on loss and restoration without per-frame uploads',()=>{
  const s=newGame();
  const a=s.tiles['11,70']=newMachine('smelter',11,70);
  const b=s.tiles['80,70']=newMachine('smelter',80,70);
  a.working=true;b.working=true;
  s.tiles['10,70']={type:'wind',x:10,y:70};
  const lights=new PowerLights();
  const mesh=new InstancedMesh(new BoxGeometry(),lights.material,2);
  lights.bind(mesh,[a,b],s);
  const flags=mesh.instanceColor!;
  const status=()=>[flags.getX(0),flags.getX(1)];
  lights.update(powerReport(s),1);
  expect(status()).toEqual([0,1]);
  const version=flags.version;
  lights.update(powerReport(s),2);
  expect(flags.version).toBe(version);
  delete s.tiles['10,70'];
  s.tiles['81,70']={type:'wind',x:81,y:70};
  lights.update(powerReport(s),2.01);
  expect(status()).toEqual([1,0]);
  expect(lights.material.uniforms.clock.value).toBe(2.01);
});

it('lights idle production machines red even when their local grid has spare power',()=>{
  const s=newGame();
  const machine=s.tiles['11,70']=newMachine('assembler',11,70,'gear');
  s.tiles['10,70']={type:'wind',x:10,y:70};
  const lights=new PowerLights(),mesh=new InstancedMesh(new BoxGeometry(),lights.material,1);
  lights.bind(mesh,[machine],s);
  lights.update(powerReport(s),1);
  expect(unpowered(powerReport(s).byTile.get(machine))).toBe(false);
  expect(inactiveProducer(machine)).toBe(true);
  expect(mesh.instanceColor!.getX(0)).toBe(1);
  machine.working=true;
  lights.update(powerReport(s),1.13);
  expect(inactiveProducer(machine)).toBe(false);
  expect(mesh.instanceColor!.getX(0)).toBe(0);
});

it('shares mast coronas and removes the batch when rebuilding the scene',()=>{
  const s=newGame(),lights=new PowerLights(),scene=new Scene();
  for(const [x,type] of [[10,'pole'],[80,'pylon'],[135,'spaceRelay']] as const) {
    const t=s.tiles[x+',70']={x,y:70,type};
    lights.bind(new InstancedMesh(new BoxGeometry(),lights.material,1),[t],s);
  }
  s.tiles['12,70']={type:'wind',x:12,y:70};
  lights.mountHalos(scene);
  lights.update(powerReport(s),1);
  expect(scene.children).toHaveLength(1);
  const halo=scene.children[0] as InstancedMesh;
  expect(halo.count).toBe(3);
  expect([0,1,2].map(i=>halo.instanceColor!.getX(i))).toEqual([0,1,1]);
  lights.reset();
  expect(scene.children).toHaveLength(0);
});

it('switches only the unpowered sorter film to warning mode',()=>{
  const build=()=>arm(new Group(),{x:10,y:70},{x:11,y:70});
  const a=build(),b=build();
  const film=(item:ReturnType<typeof arm>)=>item.pivot.children.at(-1) as import('three').Mesh;
  a.setOutage(true);
  expect(film(a).material).not.toBe(film(b).material);
  a.setOutage(false);
  expect(film(a).material).toBe(film(b).material);
});
