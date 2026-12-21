import {describe,it,expect} from 'vitest';
import {newGame,newMachine,TECHS,RECIPES,BUILDINGS,collectOutputs,setRecipe,handcraft,tick,removeLabFloor,upgradeIndustry,type BeltTile} from '../src/game';
import {workshop,enqueue} from '../src/game/inventory';
import {expandWorld} from '../src/game/worldUpgrade';
import {blocked,span} from '../src/game/layout';
import {buildFloor,topFloor} from '../src/game/labs';
import {powerReport} from '../src/game/powerGrid';
import {installSorter,portBudget,sorterSpan} from '../src/game/logistics';
import {makeEnvelope,validateEnvelope} from '../src/save/envelope';

function factory(){
  const s=newGame();
  expandWorld(s);
  s.done=TECHS.map(t=>t.id);
  s.kits={lab:8,sorter:8};
  const root=Object.assign(newMachine('lab',20,60,'blue_matrix'),{type:'lab' as const,size:4,wide:true});
  s.tiles={'20,60':root};
  for(const x of [19,20,21,22])s.tiles[x+',63']={type:'wind',x,y:63};
  return {s,root};
}
function belt(x:number,y:number):BeltTile{return {type:'belt',dir:1,items:[],x,y};}

describe('matrix production and stacked research stations',()=>{
  it('restricts all matrices to laboratories and refunds legacy orders once',()=>{
    const {s}=factory();
    s.inv={coil:5,circuit:5};
    for(const id of ['blue_matrix','red_matrix','yellow_matrix','purple_matrix','green_matrix'] as const){
      expect(RECIPES[id].building).toBe('lab');
      expect(handcraft(s,id).ok).toBe(false);
      expect(enqueue(s,id)).not.toBe('');
    }
    s.jobs=[{id:'blue_matrix',left:1,duration:2.4}];
    expect(validateEnvelope(makeEnvelope(s)).ok).toBe(true);
    workshop(s);workshop(s);
    expect(s.jobs).toEqual([]);
    expect(s.inv).toEqual({coil:6,circuit:6});
  });
  it('uses twelve ports per floor and stops at the researched limit',()=>{
    const {s,root}=factory();
    expect(span('lab')).toBe(4);
    expect(portBudget(root).inputs).toBe(12);
    s.done=['matrix_lab'];
    expect(buildFloor(s,root)).toBe(false);
    s.done.push('lab_stack');
    for(let i=0;i<3;i++)expect(buildFloor(s,root)).toBe(true);
    expect(buildFloor(s,root)).toBe(false);
    s.done.push('lab_array');
    for(let i=0;i<4;i++)expect(buildFloor(s,root)).toBe(true);
    expect(buildFloor(s,root)).toBe(false);
    expect(portBudget(root)).toEqual({inputs:96,outputs:96});
    expect(s.kits!.lab).toBe(1);
  });
  it('meters, produces and collects each floor independently',()=>{
    const {s,root}=factory();
    const demand=powerReport(s).total.demand;
    expect(buildFloor(s,root)).toBe(true);
    expect(powerReport(s).total.demand-demand).toBe(BUILDINGS.lab.power);
    const upper=root.floors![0];
    for(const t of [root,upper])t.inbuf={coil:1,circuit:1};
    for(let i=0;i<80;i++)tick(s,.05);
    expect(upper.outbuf.blue_matrix).toBe(1);
    expect(collectOutputs(s,20,60,1).collected).toBe(1);
    expect(root.outbuf.blue_matrix).toBe(1);
    expect(removeLabFloor(s,root,1).ok).toBe(true);
    expect(topFloor(root)).toBe(0);
    expect(s.kits!.lab).toBe(8);
  });
  it('feeds past a full lower buffer, saves live upper connections and guards removal',()=>{
    const {s,root}=factory();
    buildFloor(s,root);
    root.inbuf.coil=24;
    s.tiles['20,56']=belt(20,56);
    s.tiles['19,56']={type:'pole',x:19,y:56};
    expect(installSorter(s,'20,56','20,60',0,0,undefined,{side:0,slot:0})).toEqual({ok:true});
    s.sorters![0].cargo={id:'coil',progress:.9};
    for(let i=0;i<10;i++)tick(s,.05);
    expect(root.floors![0].inbuf.coil).toBe(1);
    expect(installSorter(s,'20,56','20,60',0,1,undefined,{side:0,slot:0})).toEqual({ok:true});
    expect(validateEnvelope(JSON.parse(JSON.stringify(makeEnvelope(s))))).toMatchObject({ok:true});
    root.floors![0].inbuf.coil=25;
    expect(validateEnvelope(makeEnvelope(s)).ok).toBe(false);
    root.floors![0].inbuf.coil=1;
    expect(removeLabFloor(s,root,0).ok).toBe(false);
    expect(removeLabFloor(s,root,1).ok).toBe(true);
    expect(s.sorters).toHaveLength(1);
  });
});

describe('equipment assembly and placement',()=>{
  it('assembles and unpacks a complete building',()=>{
    const {s}=factory();
    const t=s.tiles['20,60']=newMachine('assembler',20,60);
    expect(setRecipe(s,20,60,'kit_lab').ok).toBe(true);
    t.inbuf={...BUILDINGS.lab.cost};
    for(let i=0;i<90;i++)tick(s,.05);
    expect(t.outbuf.kit_lab).toBe(1);
    expect(collectOutputs(s,20,60).collected).toBe(1);
    expect(s.kits!.lab).toBe(9);
  });
  for(const type of ['assembler','smelter','belt','sorter'] as const)it('replaces '+type+' I directly with III without refund',()=>{
    const {s}=factory();
    const t=s.tiles['18,60']=type==='assembler'||type==='smelter'?newMachine(type,18,60):belt(18,60);
    s.sorters=[{from:'18,60',to:'20,60',cargo:{id:'coil',progress:.4}}];
    const index=type==='sorter'?0:undefined;
    const kits={...s.kits};
    expect(upgradeIndustry(s,t,index,3).ok).toBe(false);
    const id=`${type}_3` as const;
    s.inv[id]=1;
    expect(upgradeIndustry(s,t,index,3).ok).toBe(true);
    expect((type==='sorter'?s.sorters[0]:t).tier).toBe(3);
    expect(s.inv[id]).toBe(0);
    expect(s.kits).toEqual(kits);
    expect(s.sorters[0].cargo?.id).toBe('coil');
  });
  it('keeps the edge lane between adjacent furnaces and blocks a lane inside',()=>{
    const {s}=factory();
    s.tiles['10,56']={...newMachine('smelter',10,56),wide:true,size:2};
    s.tiles['8,55']={...belt(8,55),fine:true};
    expect(blocked(s,{x:8,y:56},2,'smelter')).toBe(false);
    s.tiles['8,55.25']={...belt(8,55.25),fine:true};
    expect(blocked(s,{x:8,y:56},2,'smelter')).toBe(true);
  });
  it('keeps the selected side port aligned on both paths across a belt seam',()=>{
    const {s}=factory();
    const t=s.tiles['20,60']={...newMachine('smelter',20,60),wide:true,size:2};
    const b=s.tiles['20,63']=belt(20,63);
    s.tiles['19,63']=belt(19,63);
    const p={side:2,slot:-1} as const;
    expect(sorterSpan(s,t,b,p).end.x).toBeCloseTo(19.5);
    expect(sorterSpan(s,b,t,undefined,p).start.x).toBeCloseTo(19.5);
  });
});
