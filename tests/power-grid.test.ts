import {it,expect} from 'vitest';
import {newGame,newMachine,advance,unlocked} from '../src/game/sim';
import {field,fieldAt,powerReport,loadRatio,reach,setMechPosition} from '../src/game/powerGrid';
import {MAP_W} from '../src/game/data';
import {span} from '../src/game/layout';
import {enqueue} from '../src/game/inventory';
import {installSorter} from '../src/game/logistics';
import {validateEnvelope,makeEnvelope} from '../src/save/envelope';
import {powerHeaderState} from '../src/powerHud';

it('meters only local spare power into a moving mech after production',()=>{
  const s=newGame();
  s.tiles['10,70']={type:'wind',x:10,y:70};
  s.tiles['20,70']={type:'pole',x:20,y:70};
  s.tiles['22,70']=newMachine('smelter',22,70);
  s.tiles['50,70']={type:'wind',x:50,y:70};
  setMechPosition(s,19.8,71.4,5);
  expect(powerReport(s).mechKW).toBeCloseTo(30);
  expect(powerReport(s).total.demand).toBeCloseTo(210);
  expect(s.charge).toBe(60);
  advance(s,1);
  expect(s.charge).toBeCloseTo(60.03);
  s.tiles['18,70']=newMachine('smelter',18,70);
  expect(powerReport(s,1).mechKW).toBe(0);
  expect(s.charge).toBeCloseTo(60.03);
  setMechPosition(s,50,72.51,0);
  expect(powerReport(s,1).mechKW).toBe(0);
  setMechPosition(s,50,72.5,5.01);
  expect(powerReport(s,1).mechKW).toBe(0);
  setMechPosition(s,50,72.5,0);
  expect(powerReport(s,1).mechKW).toBe(210);
  expect(s.charge).toBeCloseTo(60.24);
});

it('caps grid intake at 600 kW and the remaining capacity across the seam',()=>{
  const s=newGame();
  for(const x of [0,1,2])s.tiles[x+',70']={type:'wind',x,y:70};
  setMechPosition(s,MAP_W-1,70.1,0);
  expect(powerReport(s,1).mechKW).toBe(600);
  expect(s.charge).toBeCloseTo(60.6);
  s.charge=119.98;
  expect(powerReport(s,1).total.demand).toBeCloseTo(20);
  expect(s.charge).toBe(120);
  expect(powerReport(s,1).mechKW).toBe(0);
});

it('never discharges a grid battery to recharge the pilot',()=>{
  const s=newGame();
  const b=s.tiles['10,70']=newMachine('exchange',10,70,'discharge');
  b.inbuf.battery_charge=1;
  setMechPosition(s,12,70,0);
  expect(powerReport(s,1).mechKW).toBe(0);
  expect(b.inbuf.battery_charge).toBe(1);
});

it('keeps demand local even when global generation exceeds total demand',()=>{
  const s=newGame();
  s.tiles['10,70']={type:'wind',x:10,y:70};
  s.tiles['11,70']={type:'wind',x:11,y:70};
  const powered=s.tiles['14,70']=newMachine('smelter',14,70,'smelt_iron');
  const dark=s.tiles['4,71']=newMachine('smelter',4,71,'smelt_iron');
  powered.inbuf.iron_ore=dark.inbuf.iron_ore=5;
  const grid=powerReport(s);
  expect(grid.total.supply).toBeGreaterThan(grid.total.demand);
  expect(grid.total.eff).toBe(.5);
  expect(powerHeaderState(grid)).toBe('warn');
  expect(grid.byTile.get(dark)).toBe(grid.offline);
  expect(fieldAt(s,{x:13.5,y:70},grid.nodes)).toBe(s.tiles['11,70']);
  advance(s,.25);
  expect(powered.progress).toBeGreaterThan(0);
  expect(dark.progress).toBe(0);
});

it('includes a cell touching the wind field but excludes the next diagonal cell',()=>{
  const s=newGame();
  const wind=s.tiles['10,70']={type:'wind' as const,x:10,y:70};
  const touching=s.tiles['13,70']=newMachine('miner',13,70);
  const outside=s.tiles['13,71']=newMachine('miner',13,71);
  const grid=powerReport(s);
  expect(grid.byTile.get(touching)).toBe(grid.byTile.get(wind));
  expect(grid.byTile.get(outside)).toBe(grid.offline);
});

it('powers a large building when only part of its footprint enters a field',()=>{
  const s=newGame();
  s.tiles['10,70']={type:'wind',x:10,y:70};
  const assembler=s.tiles['14,70']=newMachine('assembler',14,70);
  const grid=powerReport(s);
  expect(grid.byTile.get(assembler)).not.toBe(grid.offline);
  expect(grid.byTile.get(assembler)?.demand).toBeGreaterThan(0);
});

it('keeps the top-bar indicator red only when total generation is below total demand',()=>{
  const s=newGame();
  s.tiles['14,70']=newMachine('assembler',14,70);
  expect(powerHeaderState(powerReport(s))).toBe('bad');
});

it('colors the top-bar circuit indicator by the tightest powered local grid',()=>{
  const s=newGame();
  s.tiles['10,70']={type:'wind',x:10,y:70};
  s.tiles['12,70']=newMachine('smelter',12,70,'smelt_iron');
  expect(powerHeaderState(powerReport(s))).toBe('warn');
  s.tiles['11,70']={type:'wind',x:11,y:70};
  expect(powerHeaderState(powerReport(s))).toBe('good');
});

it('connects across the seam at five cells, without merging overlapping fields',()=>{
  const s=newGame();
  s.tiles['2,70']={type:'wind',x:2,y:70};
  const n=s.tiles[(MAP_W-3)+',70']={type:'pole',x:MAP_W-3,y:70};
  expect(powerReport(s).regions).toHaveLength(1);
  n.x--;
  expect(powerReport(s).regions).toHaveLength(1);
  expect(field('wind')).toBe(2.5);
  expect(reach('wind')).toBe(5);
  for(const type of ['pole','pylon'] as const)expect(field(type)).toBe(3);
  expect(field('spaceRelay')).toBe(15);
  expect(reach('pole')).toBe(15);
  expect(reach('pylon')).toBe(reach('pole')*2);
  expect(reach('spaceRelay')).toBe(15);
  expect(field('solar')).toBe(1);
  for(const type of ['thermal','nuclear','fusionPlant'] as const)expect(field(type)).toBe(2);
});

it('recalculates distant service when a passive relay moves or is removed',()=>{
  const s=newGame();
  s.tiles['10,70']={type:'wind',x:10,y:70};
  const n=s.tiles['40,70']={type:'pylon',x:40,y:70};
  const t=s.tiles['43,70']=newMachine('smelter',43,70,'smelt_iron');
  expect(powerReport(s).byTile.get(t)).toMatchObject({eff:1,demand:180});
  n.x++;
  expect(powerReport(s).byTile.get(t)?.eff).toBe(0);
  n.x--;
  expect(powerReport(s).byTile.get(t)?.eff).toBe(1);
  delete s.tiles['40,70'];
  expect(powerReport(s).byTile.get(t)?.eff).toBe(0);
});

it('charges the space relay once and reports overload separately from uncovered consumers',()=>{
  const s=newGame();
  s.tiles['10,70']={type:'wind',x:10,y:70};
  s.tiles['40,70']={type:'spaceRelay',x:40,y:70};
  expect(span('spaceRelay')).toBe(2);
  expect(powerReport(s).total.demand).toBe(90);
  const a=s.tiles['55,70']=newMachine('smelter',55,70);
  s.tiles['25,70']=newMachine('smelter',25,70);
  const b=s.tiles['56,70']=newMachine('smelter',56,70);
  const grid=powerReport(s);
  expect(grid.byTile.get(b)).not.toBe(grid.offline);
  expect(grid.byTile.get(a)?.demand).toBe(630);
  const relayRegion=grid.regions.find(r=>r.nodes.some(n=>n.type==='spaceRelay'))!;
  expect(loadRatio(relayRegion)).toBeGreaterThan(2);
});

it('stops both sorter pickup and suspended cargo when its circuit drops',()=>{
  const s=newGame();s.kits={sorter:1};
  const t=s.tiles['6,40']=newMachine('smelter',6,40,'smelt_iron');
  t.outbuf.iron_ingot=2;
  s.tiles['7,40']={type:'belt',x:7,y:40,dir:1,items:[]};
  expect(installSorter(s,'6,40','7,40').ok).toBe(true);
  advance(s,.25);
  expect(t.outbuf.iron_ingot).toBe(2);
  s.tiles['10,40']={type:'wind',x:10,y:40};
  advance(s,.25);
  expect(t.outbuf.iron_ingot).toBe(2);
  expect(powerReport(s).bySorter.get(s.sorters![0])?.eff).toBe(0);
  delete s.tiles['10,40'];
  s.tiles['9,40']={type:'wind',x:9,y:40};
  advance(s,.25);
  const arm=s.sorters![0],progress=arm.cargo?.progress;
  expect(progress).toBeGreaterThan(0);
  delete s.tiles['9,40'];
  advance(s,.5);
  expect(arm.cargo?.progress).toBe(progress);
});

it('reads battery supply without spending a charge and isolates distant dischargers',()=>{
  const s=newGame();
  const b=s.tiles['10,70']=newMachine('exchange',10,70,'discharge');
  b.inbuf.battery_charge=1;
  s.tiles['12,70']=newMachine('smelter',12,70);
  s.tiles['22,70']=newMachine('smelter',22,70);
  expect(powerReport(s).total.eff).toBe(.5);
  expect(b.inbuf.battery_charge).toBe(1);
  powerReport(s,.1);
  expect(b.inbuf.battery_charge).toBe(0);
  expect(b.progress).toBeGreaterThan(0);
  b.recipe='battery_charge';
  expect(powerReport(s).nodes).toHaveLength(0);
});

it('gates advanced relays by research and persists built poles and kits',()=>{
  const s=newGame();
  expect(unlocked(s).buildings.has('pole')).toBe(true);
  expect(unlocked(s).buildings.has('pylon')).toBe(false);
  expect(unlocked(s).buildings.has('spaceRelay')).toBe(false);
  s.inv.iron_ingot=2;s.inv.coil=1;s.kits={};
  expect(enqueue(s,'pole')).toBe('');
  advance(s,2);
  expect(s.kits.pole).toBe(1);
  s.done.push('battery_engineering','magnetic_confinement');
  s.kits={pole:2,pylon:1,spaceRelay:1};
  for(const [i,type] of (['pole','pylon','spaceRelay'] as const).entries()){
    expect(unlocked(s).buildings.has(type)).toBe(true);
    const x=10+5*i;
    s.tiles[x+',70']={x,y:70,type};
  }
  const saved=validateEnvelope(makeEnvelope(s));
  expect(saved.env?.game.kits).toMatchObject(s.kits);
  expect(powerReport(saved.env!.game).nodes).toHaveLength(3);
});
