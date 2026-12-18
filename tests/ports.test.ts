import { expect, it } from 'vitest';
import { newGame, newMachine, changeBridge, tick, getMap, type BeltTile, type Direction, type GameState } from '../src/game';
import {buildLine,preview} from '../src/game/construction';
import { beltStart,endsAtMachine,entries,connections, portBudget, installSorter } from '../src/game/logistics';
import { extendStroke, type Draft } from '../src/game/stroke';
import { validateEnvelope, makeEnvelope } from '../src/save/envelope';

function belt(s: GameState,x:number,y:number,dir:Direction):BeltTile {
  return s.tiles[x+','+y] = { type:'belt',x,y,dir,items:[] };
}

it('redirects a loaded straight lane only on confirmation and leaves its old downstream intact',()=>{
  const s=newGame(); s.kits={belt:1};
  const upstream=belt(s,5,20,1), turn=belt(s,6,20,1), downstream=belt(s,7,20,1);
  upstream.items.push({id:'iron_ore',p:1});
  turn.items.push({id:'coal',p:1,from:3},{id:'coal',p:.5,from:3});
  downstream.items.push({id:'copper_ore',p:.1});
  const path:Draft[]=[{x:6,y:20,dir:1,reroute:true}];
  expect(extendStroke(path,{x:6,y:18},true,1,s)).toBe('');
  const plan={type:'belt',dir:0,origin:path[0],path,reuse:true,count:path.length} as const;
  expect(buildLine(s,plan).reason).toContain('还缺');
  expect(s.tiles['6,19']).toBeUndefined();
  s.kits.belt=2;
  expect(preview(s,plan).reason).toBe('');
  expect(turn.dir).toBe(1);
  expect(buildLine(s,plan).reason).toBe('');
  expect(turn.dir).toBe(0);
  expect(entries(s,turn)).toEqual([3]);
  expect(s.kits.belt).toBe(0);
  for(let i=0;i<30;i++) tick(s,.1);
  const moved=[turn,s.tiles['6,19'],s.tiles['6,18']] as BeltTile[];
  expect(moved.flatMap(t=>t.items.map(i=>i.id)).sort()).toEqual(['coal','coal','iron_ore']);
  expect(moved[2].items[0].id).toBe('coal');
  expect(downstream.items.map(i=>i.id)).toEqual(['copper_ore']);
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
});

it('only turns the selected flat layer and never routes into its own input',()=>{
  const s=newGame(); s.kits={belt:1};
  const a=belt(s,5,20,1), b=belt(s,6,20,1);
  const upper=(t:BeltTile):BeltTile=>({...t,level:1,items:[]});
  a.decks=[upper(a)]; b.decks=[upper(b)];
  const path:Draft[]=[{x:6,y:20,dir:3,level:1,reroute:true},{x:6,y:21,dir:2,level:1}];
  const plan={type:'belt',dir:2,origin:path[0],path,reuse:true,count:2} as const;
  expect(buildLine(s,plan).reason).toContain('逆向');
  path[0].dir=2;
  expect(buildLine(s,plan).reason).toBe('');
  expect(b.dir).toBe(1);
  expect(b.decks[0].dir).toBe(2);
  b.rise=1;
  expect(beltStart(s,b)).toBeUndefined();
});

it('turns an existing outlet without charging it again or replacing its cargo',()=>{
  const s=newGame(); s.kits={belt:1};
  const m=s.tiles['5,20']=newMachine('miner',5,20);
  const first=belt(s,6,20,1);
  first.items.push({id:'coal',p:.2});
  const path=[{x:6,y:20,dir:2 as const,feed:1 as const},{x:6,y:21,dir:2 as const}];
  const plan={type:'belt',dir:2,origin:path[0],path,reuse:true,count:2} as const;
  expect(preview(s,plan).reason).toBe('');
  expect(first.dir).toBe(1);
  expect(buildLine(s,plan).reason).toBe('');
  expect(entries(s,first)).toEqual([3]);
  expect(first.dir).toBe(2);
  expect(first.items[0].id).toBe('coal');
  expect(connections(s).outgoing.get(m)?.[0].target).toBe(first);
  expect(s.kits.belt).toBe(0);
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
});
it('keeps a crate elbow connected and stops at the outer furnace intersection',()=>{
  const s=newGame();
  const box=s.tiles['4,20']={type:'storage',wide:true,x:4,y:20,capacity:24,pulse:0,stacked:0,slots:{coal:1}};
  const b=belt(s,6,20,2);b.feed=1;
  const approach=belt(s,6,21,2);
  const input=belt(s,6,22,2);
  s.tiles['6,23']={...newMachine('smelter',6,23,'smelt_iron'),wide:true,size:2};
  expect(connections(s).outgoing.get(box)?.[0].target).toBe(b);
  expect(entries(s,b)).toEqual([3]);
  expect(endsAtMachine(s,approach,2)).toBe(false);
  expect(endsAtMachine(s,input,2)).toBe(true);
  expect(connections(s).outgoing.has(input)).toBe(false);
});

it('reserves just one physical exit for the miner',()=>{
  const s = newGame();
  const miner = s.tiles['17,20'] = newMachine('miner',17,20);
  miner.outbuf.iron_ore = 3;
  getMap(s);
  const a = belt(s,18,20,1), b = belt(s,17,21,2);
  tick(s,0.1); tick(s,0.1);
  expect(connections(s).outgoing.get(miner)).toHaveLength(1);
  expect(a.items.length+b.items.length).toBe(1);
});

it('admits three different ingredients and distributes a three-port assembler output',()=>{
  const s = newGame();
  const t = s.tiles['10,10'] = newMachine('assembler',10,10,'sail');
  expect(portBudget(t)).toEqual({inputs:3,outputs:3});
  belt(s,10,9,2).items.push({id:'graphene',p:1});
  belt(s,10,11,0).items.push({id:'glass',p:1});
  belt(s,9,10,1).items.push({id:'circuit',p:1});
  const exits = [belt(s,11,10,1),belt(s,11,9,1),belt(s,11,11,1)];
  for(const a of ['10,9','10,11','9,10']) expect(installSorter(s,a,'10,10').ok).toBe(true);
  for(const b of ['11,10','11,9','11,11']) expect(installSorter(s,'10,10',b).ok).toBe(true);
  t.outbuf.solar_sail = 3;
  for(let i=0;i<3;i++) tick(s,0.1);
  expect(s.sorters?.filter(f=>f.cargo)).toHaveLength(6);
  for(let i=0;i<4;i++) tick(s,0.1);
  expect(exits.reduce((sum,b)=>sum+b.items.length,0)+s.sorters!.filter(f=>f.from==='10,10' && f.cargo).length).toBe(3);
  tick(s,.1);
  expect(t.inbuf).toEqual({graphene:1,glass:1,circuit:1});
  expect(exits.map(b=>b.items.length)).toEqual([1,1,1]);
});

it('carries independent traffic across a bridge and refunds only the upper deck',()=>{
  const s = newGame(), b = belt(s,5,5,1);
  const inv = {...s.inv};
  expect(changeBridge(s,b,'add').ok).toBe(true);
  belt(s,4,5,1).items.push({id:'iron_ore',p:1});
  belt(s,5,4,2).items.push({id:'coal',p:1});
  tick(s,0.1);
  expect(b.items[0].id).toBe('iron_ore');
  expect(b.bridge?.items[0].id).toBe('coal');
  expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
  changeBridge(s,b,'remove');
  expect(s.inv).toEqual({...inv,coal:(inv.coal ?? 0)+1});
  expect(b.items[0].id).toBe('iron_ore');
});
