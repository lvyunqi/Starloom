import { expect, it } from 'vitest';
import { type StorageTile, DIRS, newGame, newMachine, changeBridge, tick, getMap, type BeltTile, type Direction, type GameState } from '../src/game';
import {buildLine,preview} from '../src/game/construction';
import { doorTrack,beltRun,beltStart,endsAtMachine,entries,connections, portBudget, installSorter } from '../src/game/logistics';
import { beltOrigin,socket,socketAt,sorterPortForTarget,sorterSourceForPointer,storageBeltCell } from '../src/game/layout';
import {buildDeck} from '../src/render3d/beltKit';
import { extendStroke, type Draft } from '../src/game/stroke';
import { validateEnvelope, makeEnvelope } from '../src/save/envelope';
import { PortHints } from '../src/render3d/planning';

function belt(s: GameState,x:number,y:number,dir:Direction):BeltTile {
  return s.tiles[x+','+y] = { type:'belt',x,y,dir,items:[] };
}

it('locks an inferred sorter port once the destination is selected',()=>{
  const s=newGame();
  const machine=s.tiles['20,60']={...newMachine('smelter',20,60,'smelt_iron'),wide:true,size:2};
  const first=sorterPortForTarget(machine,{x:25,y:60});
  const moved=sorterPortForTarget(machine,{x:20,y:65},first,true);
  expect(moved).toEqual(first);
  expect(sorterPortForTarget(machine,{x:20,y:65},first,false)).not.toEqual(first);
});
it('holds a sorter channel across the unhighlighted building body and changes only to a highlighted channel',()=>{
  const machine={...newMachine('smelter',20,60,'smelt_iron'),wide:true,size:2};
  const held=socketAtPort(3,0);
  expect(sorterSourceForPointer(machine,held,undefined)).toEqual(held);
  expect(sorterSourceForPointer(machine,held,socketAtPort(3,0))).toMatchObject(held);
  expect(sorterSourceForPointer(machine,held,socketAtPort(2,1))).toMatchObject(socketAtPort(2,1));
  function socketAtPort(side:number,slot:number) { return {side,slot}; }
});
it('keeps belt chevrons the same world scale on ordinary and fine surface runs',()=>{
  const s=newGame();
  const regular=belt(s,40,60,1),fine:BeltTile={...belt(s,50,60,1),x:50.25,fine:true};
  s.tiles['50.25,60']=fine;
  const regularDeck=buildDeck(s,[regular],false),fineDeck=buildDeck(s,[fine],false);
  const scale=(deck:import('three').BufferGeometry)=> {
    const uv=deck.getAttribute('uv'),p=deck.getAttribute('position'),rows=new Map<number,number[]>();
    for(let i=0;i<uv.count;i++)if(Math.abs(uv.getX(i)-.9)<1e-5)
      rows.set(uv.getY(i),[p.getX(i),p.getY(i),p.getZ(i)]);
    const ordered=[...rows.entries()].sort((a,b)=>a[0]-b[0]);
    let distance=0;
    for(let i=1;i<ordered.length;i++)distance+=Math.hypot(...ordered[i][1].map((v,j)=>v-ordered[i-1][1][j]));
    return distance/(ordered.at(-1)![0]-ordered[0][0]);
  };
  expect(scale(regularDeck)).toBeCloseTo(scale(fineDeck),1);
  regularDeck.dispose();fineDeck.dispose();
});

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

it.each([0,1,2,3] as Direction[])('keeps the sorter side as the origin on a shared point, direction %i',dir=>{
  const s=newGame();
  s.tiles['21,61']={type:'wind',x:21,y:61};
  const [dx,dy]=DIRS[dir];
  const furnace={...newMachine('smelter',20,60,'smelt_iron'),wide:true,size:2};
  const x=20+dx*3,y=60+dy*3;
  const box=s.tiles[x+','+y]={type:'storage',x,y,wide:true,size:2,capacity:24,pulse:0,slots:{}};
  s.tiles['20,60']=furnace;
  const cell={x:20+dx,y:60+dy};
  expect(beltOrigin(s,cell)).toEqual({machine:furnace,dir,sorter:true});
  const b=belt(s,cell.x,cell.y,dir);
  expect(connections(s).outgoing.get(b)?.[0].target).toBe(box);
  expect(connections(s).outgoing.has(box)).toBe(false);
  expect(connections(s).outgoing.has(furnace)).toBe(false);
  expect(installSorter(s,'20,60',cell.x+','+cell.y).ok).toBe(true);
  furnace.outbuf.iron_ingot=1;
  for(let i=0;i<75;i++) tick(s,1/30);
  expect((box as StorageTile).slots.iron_ingot).toBe(1);
});

it('exposes three independent direct belt channels on every storage face',()=>{
  const s=newGame();
  const box=s.tiles['20,60']={type:'storage',x:20,y:60,wide:true,size:2,capacity:24,pulse:0,stacked:0,slots:{}};
  const outward:BeltTile[]=[], inward:BeltTile[]=[];
  for(const side of [0,1,2,3] as Direction[]) for(const slot of [0,1,2]) {
    const cell=storageBeltCell(box,side,slot,s)!;
    const dir=(slot===0?(side+2)%4:side) as Direction;
    const lane=belt(s,cell.x,cell.y,dir);
    if(slot===0) inward.push(lane); else outward.push(lane);
    expect(socket(box,cell).id).toBe(side+'_'+slot);
  }
  const network=connections(s);
  expect(portBudget(box)).toEqual({inputs:12,outputs:12});
  expect(network.outgoing.get(box)?.map(link=>link.target)).toHaveLength(8);
  expect(network.incoming.get(box)?.map(link=>link.source)).toHaveLength(4);
  expect(outward.every(lane=>network.outgoing.get(box)?.some(link=>link.target===lane))).toBe(true);
  expect(inward.every(lane=>network.incoming.get(box)?.some(link=>link.source===lane))).toBe(true);
});

it('shows twelve separate storage mouth guides while laying a belt',()=>{
  const s=newGame();
  s.tiles['20,60']={type:'storage',x:20,y:60,wide:true,size:2,capacity:24,pulse:0,stacked:0,slots:{}};
  const hints=new PortHints();
  hints.update(s,'belt',20,60,{x:22,y:59},undefined,0);
  const pads=hints.group.children[0] as import('three').InstancedMesh;
  expect(pads.count).toBe(12);
  const transforms=Array.from({length:12},(_,i)=>pads.instanceMatrix.array.slice(i*16+12,i*16+15).join(','));
  expect(new Set(transforms).size).toBe(12);
});

it('connects a one-cell miner-to-storage run when both building mouths share it',()=>{
  const s=newGame();
  s.kits={belt:1};
  const miner=s.tiles['20,60']=newMachine('miner',20,60);
  miner.facing=1;
  const box=s.tiles['23,60']={type:'storage',x:23,y:60,wide:true,size:2,capacity:24,pulse:0,stacked:0,slots:{}};
  const plan={type:'belt',dir:1,origin:{x:21,y:60,dir:1,feed:1},count:1} as const;
  expect(buildLine(s,plan).reason).toBe('');
  const lane=s.tiles['21,60'] as BeltTile;
  const network=connections(s);
  expect(network.outgoing.get(miner)?.map(link=>link.target)).toEqual([lane]);
  expect(network.outgoing.get(lane)?.map(link=>link.target)).toEqual([box]);
});

it.each([0,1,2,3] as Direction[])('fits a single threshold belt from an adjacent miner, direction %i',dir=>{
  const s=newGame();
  s.gridWidth=384;
  s.kits={belt:1};
  const [dx,dy]=DIRS[dir];
  const miner=s.tiles['20,60']=newMachine('miner',20,60);
  miner.facing=dir;
  const x=20+dx*2,y=60+dy*2;
  const box:StorageTile={type:'storage',x,y,wide:true,size:2,capacity:24,slots:{},pulse:0};
  s.tiles[x+','+y]=box;
  const origin={x:20+dx,y:60+dy};
  const draft={type:'belt' as const,dir,origin,count:1,path:[{...origin,dir,feed:dir}]};
  expect(preview(s,{...draft,path:[{...draft.path[0],feed:undefined,dir:(dir+1)%4 as Direction}]}).reason).toContain('占地');
  expect(preview(s,{...draft,path:[{...draft.path[0],feed:undefined,level:1}]}).reason).toContain('占地');
  expect(preview(s,{type:'belt',dir,origin:box,count:1}).reason).toContain('占地');
  expect(buildLine(s,draft).reason).toBe('');
  expect(s.kits.belt).toBe(0);
  const lane=s.tiles[origin.x+','+origin.y] as BeltTile;
  expect(connections(s).outgoing.get(miner)?.[0].target).toBe(lane);
  expect(connections(s).outgoing.get(lane)?.[0].target).toBe(box);
  expect(beltRun(s,lane).length).toBeCloseTo(.85);
  miner.outbuf.iron_ore=1;
  for(let i=0;i<30;i++) tick(s,1/30);
  expect(box.slots.iron_ore).toBe(1);
});

it.each([0,1,2,3] as Direction[])('uses the other channel for an offset close extractor, direction %i',dir=>{
  const s=newGame(); s.gridWidth=384; s.kits={belt:1};
  const [dx,dy]=DIRS[dir];
  const box=s.tiles['20,60']={type:'storage',x:20,y:60,wide:true,size:2,capacity:24,pulse:0,slots:{}};
  const origin={x:20-dx-Math.abs(dy),y:60-dy-Math.abs(dx)};
  const x=origin.x-dx,y=origin.y-dy;
  const miner=s.tiles[x+','+y]=newMachine('miner',x,y);
  miner.facing=dir;
  expect(buildLine(s,{type:'belt',origin,dir,count:1}).reason).toBe('');
  const lane=s.tiles[origin.x+','+origin.y] as BeltTile;
  expect(socket(box,lane).id).toBe((dir+2)%4+'_0');
  expect(connections(s).outgoing.get(lane)?.[0].target).toBe(box);
  expect(connections(s).incoming.get(box)).toHaveLength(1);
});

it('dispatches both lanes together and follows each separate door into the box',()=>{
  const s=newGame();
  const box=s.tiles['20,60']={type:'storage',x:20,y:60,wide:true,size:2,capacity:24,pulse:0,stacked:0,slots:{coal:2}};
  const lanes=[belt(s,22,59,1),belt(s,22,60,1)];
  tick(s,1/30);
  expect(box.slots.coal).toBe(0);
  for(const [index,lane] of lanes.entries()){
    expect(lane.items.map(i=>i.id)).toEqual(['coal']);
    const run=beltRun(s,lane);
    expect(doorTrack(lane,3,run.start,run).y).toBeCloseTo(index?60:59.5);
    expect(doorTrack(lane,3,0,run).y).toBe(lane.y);
  }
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
  s.tiles['10,12']={type:'wind',x:10,y:12};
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
  expect(s.inv).toEqual(inv);
  expect(s.drops).toMatchObject([{id:'coal',count:1,alt:8}]);
  expect(b.items[0].id).toBe('iron_ore');
});
