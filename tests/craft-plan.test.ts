import {it,expect} from 'vitest';
import {newGame,loadFromJSON,serialize} from '../src/game/sim';
import {workshop,enqueue,work,cancelJob,cancelLatest} from '../src/game/inventory';
import {planCraft,validJobs,ORDER_LIMIT} from '../src/game/craftPlan';
import {TECHS} from '../src/game/data';
import type {Inventory} from '../src/game/types';
import {makeEnvelope,validateEnvelope} from '../src/save/envelope';

function game(inv:Inventory) {
  const s=newGame();
  workshop(s);
  s.inv=inv;
  s.done=['assembly','matrix_lab'];
  return s;
}

it('reserves only missing components, shares stock between branches and crafts in sequence',()=>{
  const s=game({iron_ingot:1,iron_ore:1,magnet:2,copper_ingot:1,copper_ore:2});
  const plan=planCraft(s,'blue_matrix');
  expect(plan).toMatchObject({parts:5,cost:s.inv});
  expect(enqueue(s,'blue_matrix')).toBe('');
  expect(s.jobs!.map(j=>j.id)).toEqual(['copper_ingot','coil','iron_ingot','copper_ingot','circuit','blue_matrix']);
  expect(Object.values(s.inv).every(n=>!n)).toBe(true);
  work(s,6.8);
  expect(s.jobs).toMatchObject([{id:'blue_matrix',left:2.4}]);
  expect(s.inv.circuit).toBeUndefined();
  expect(s.inv.coil).toBeUndefined();
  work(s,2.4);
  expect(s.inv.blue_matrix).toBe(1);
  expect(s.jobs).toEqual([]);
});

it('does not reserve anything on a late shortage, missing research or industrial prerequisite',()=>{
  const s=game({iron_ore:6,copper_ore:2});
  const before=JSON.stringify(s);
  expect(enqueue(s,'blue_matrix')).toContain('铜矿');
  expect(JSON.stringify(s)).toBe(before);
  s.done=[];
  expect(enqueue(s,'belt')).toContain('自动装配');
  expect(s.inv.iron_ore).toBe(6);
  s.done=TECHS.map(t=>t.id);
  expect(enqueue(s,'spaceRelay')).toBeTruthy();
  expect(enqueue(s,'rocket')).toContain('工业设备');
  expect(s.jobs).toEqual([]);
});

it('refunds completed parts once and unfinished inputs after saving in the middle of a batch',()=>{
  const s=game({iron_ore:8});
  expect(enqueue(s,'storage')).toBe('');
  work(s,3.1);
  const save=makeEnvelope(s);
  expect(validateEnvelope(save).ok).toBe(true);
  const restored=save.game;
  expect(restored.jobs![0]).toMatchObject({id:'iron_ingot',parts:4});
  expect(restored.jobs![0].left).toBeCloseTo(.5);
  expect(cancelJob(restored,1)).toBe(true);
  expect(restored.inv).toEqual({iron_ore:6,iron_ingot:2});
  const resumed=loadFromJSON(serialize(s)).state!;
  work(resumed,10);
  expect(resumed.kits?.storage).toBe(1);
  expect(resumed.jobs).toEqual([]);
});

it('cancels only the latest matching order, preserving earlier progress and unrelated orders',()=>{
  const s=game({iron_ore:5});
  for(const id of ['belt','iron_ingot','belt'] as const) expect(enqueue(s,id)).toBe('');
  work(s,2.6);
  const active={...s.jobs![0]};
  expect(active.id).toBe('gear');
  expect(cancelLatest(s,'belt')).toBe(true);
  expect(s.jobs![0]).toEqual(active);
  expect(s.inv.iron_ore).toBe(2);
  work(s,5);
  expect(s.kits?.belt).toBe(1);
  expect(s.inv.iron_ingot).toBe(1);
});

it('keeps intermediates out of bag slots and pauses a finished order until it fits',()=>{
  const s=game({iron_ore:2});
  enqueue(s,'belt');
  s.inv={coal:4000};
  work(s,10);
  expect(s.jobs).toMatchObject([{id:'belt',left:0}]);
  expect(s.kits!.belt).toBeUndefined();
  const before=JSON.stringify(s);
  expect(cancelJob(s,0)).toBe(false);
  expect(JSON.stringify(s)).toBe(before);
  s.inv.coal=3900;
  work(s,.1);
  expect(s.kits!.belt).toBe(1);
  expect(s.jobs).toEqual([]);
});

it('counts target orders instead of units for long chains and preserves the limit',()=>{
  const s=game({iron_ore:58,copper_ore:14});
  s.done.push('petroleum');
  expect(enqueue(s,'refinery')).toBe('');
  expect(s.jobs!.reduce((n,j)=>n+(j.parts??1),0)).toBeGreaterThan(64);
  expect(validJobs(s.jobs)).toBe(true);
  expect(cancelJob(s,0)).toBe(true);
  expect(s.inv).toEqual({iron_ore:58,copper_ore:14});
  s.inv={iron_ore:2*(ORDER_LIMIT+1)};
  for(let i=0;i<ORDER_LIMIT;i++) expect(enqueue(s,'belt')).toBe('');
  expect(enqueue(s,'belt')).toContain('队列已满');
  expect(s.inv.iron_ore).toBe(2);
});

it('accepts older standalone jobs and rejects dangling or excess automatic outputs',()=>{
  const s=game({});
  const job={id:'iron_ingot',left:1,duration:1.2} as const;
  s.jobs=[job];
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
  s.jobs=[{...job,parts:1}];
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(false);
  s.jobs=[{...job,parts:2},{id:'gear',left:1,duration:1}];
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(false);
  expect(loadFromJSON(serialize(s)).ok).toBe(false);
});
