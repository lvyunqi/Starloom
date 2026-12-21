import {describe,expect,it} from 'vitest';
import {newGame,newMachine,getMap,tick,place,handcraft,setRecipe,serialize,loadFromJSON} from '../src/game/sim';
import {generateGalaxy} from '../src/game/galaxy';
import {requirements} from '../src/game/expedition';
import {advanceFreight,deploy,scout,configure,newTower,outpost} from '../src/game/freight';
import {enqueue} from '../src/game/inventory';
import {expandWorld} from '../src/game/layout';
import {harvest} from '../src/game/mining';
import {installSorter,detachSorter,portBudget} from '../src/game/logistics';
import {diagnose} from '../src/game/production';
import {BUILDINGS,MAP_W,TECHS,RECIPES} from '../src/game/data';
import {getBuildingKit} from '../src/render3d/geoKit';
import {survey} from '../src/survey';

describe('oil to red science',()=>{
  it('manufactures four distinct machines and keeps crude out of the solid miner',()=>{
    const s=newGame();
    expandWorld(s,undefined,true);
    const map=getMap(s),p=map.patches.find(v=>v.type==='oil')!;
    const i=p.y*MAP_W+p.x,before=map.amounts![i];
    expect(harvest(map,p).ore).not.toBe('oil');
    expect(place(s,'well',p.x,p.y).ok).toBe(false);
    s.done=['assembly','matrix_lab','petroleum'];
    expect(place(s,'well',17,68).ok).toBe(false);
    expect(place(s,'well',p.x,p.y).ok).toBe(true);
    s.tiles[p.x+','+(p.y+2)]={type:'wind',x:p.x,y:p.y+2};
    tick(s,1);
    expect(map.amounts![i]).toBe(before-1);
    expect(loadFromJSON(serialize(s)).state?.tiles[p.x+','+p.y].type).toBe('well');
    s.done=TECHS.map(t=>t.id);
    const kit=getBuildingKit();
    for(const id of ['well','refinery','chemical','separator'] as const){
      s.inv={...BUILDINGS[id].cost};
      expect(enqueue(s,id)).toBeFalsy();
      expect(kit.bodies[id].attributes.position.count).toBeGreaterThan(100);
      expect(kit.lights[id]).toBeDefined();
    }
    expect(handcraft(s,'red_matrix').ok).toBe(false);
    expect(enqueue(s,'hydrogen')).toBeTruthy();
  });
  it('keeps co-products separate, including when the first outlet is dismantled',()=>{
    const s=newGame();
    s.done=['petroleum'];
    const r=s.tiles['10,10']=newMachine('refinery',10,10,'naphtha');
    s.galaxy!.systems[0].planets[0].windPercent=200;
    for(const x of [8,9,10,11])s.tiles[x+',8']={type:'wind',x,y:8};
    r.inbuf={oil:8};
    expect(portBudget(r)).toEqual({inputs:1,outputs:2});
    for(const x of [9,11]){
      s.tiles[x+',10']={type:'belt',x,y:10,dir:1,items:[]};
      expect(installSorter(s,'10,10',x+',10').ok).toBe(true);
    }
    tick(s,4);
    expect(s.sorters!.map(f=>f.cargo?.id)).toEqual(['naphtha','hydrogen']);
    expect(r.inbuf.oil).toBe(6);
    expect(r.outbuf.naphtha).toBe(1);
    expect(detachSorter(s,0)).toBe(true);
    tick(s,4);
    expect(s.sorters![0].cargo?.id).toBe('hydrogen');
    expect(r.outbuf.naphtha).toBe(3);
    r.outbuf={hydrogen:14};
    expect(diagnose(r,getMap(s),1).label).toContain('氢气');
    tick(s,4);
    expect(r.inbuf.oil).toBe(4);
    expect(setRecipe(s,10,10,'cracking').ok).toBe(true);
    expect(setRecipe(s,10,10,'hydrogen').ok).toBe(false);
  });
  it('can sustain red research on crude and coal without a chemical plant or separator',()=>{
    const s=newGame();
    s.galaxy!.systems[0].planets[0].windPercent=200;
    for(let i=9;i<13;i++)s.tiles[i+',8']={type:'wind',x:i,y:8};
    s.tiles['7,11']={type:'pole',x:7,y:11};
    const refine=s.tiles['10,10']=newMachine('refinery',10,10,'naphtha');
    const crack=s.tiles['11,10']=newMachine('refinery',11,10,'cracking');
    const second=s.tiles['13,10']=newMachine('lab',13,10,'red_matrix');
    s.tiles['12,9']={type:'belt',x:12,y:9,dir:0,items:[]};
    const lab=s.tiles['10,11']=newMachine('lab',10,11,'red_matrix');
    const furnace=s.tiles['9,11']=newMachine('smelter',9,11,'smelt_graphite');
    refine.inbuf.oil=12;
    furnace.inbuf.coal=12;
    // Each lab receives one matched stream of graphite and hydrogen.
    for(const [from,to] of [['10,10','11,10'],['10,10','10,11'],['9,11','10,11'],
      ['11,10','13,10'],['11,10','12,9'],['12,9','13,10']])
      expect(installSorter(s,from,to).ok,from+' to '+to).toBe(true);
    for(let i=0;i<600;i++)tick(s,.1);
    expect(refine.inbuf.oil).toBe(0);
    expect(crack.inbuf.naphtha).toBe(0);
    expect(lab.outbuf.red_matrix).toBe(3);
    expect(second.outbuf.red_matrix).toBe(3);
  });
});

describe('extrasolar resources',()=>{
  it('provides two separate viable destinations for every galaxy size and seed sampled',()=>{
    for(const galaxySize of ['compact','standard','vast'] as const)for(let seed=0;seed<60;seed++){
      const g=generateGalaxy(seed,{galaxySize,resourceMultiplier:.25});
      const total={lodestone:0,prism_ore:0};
      for(const system of g.systems)for(const planet of system.planets){
        for(const id of ['lodestone','prism_ore'] as const)if(planet.resources[id]){
          expect(system.id).not.toBe('home');
          expect(system.starType).toBe(id==='lodestone'?'radio':'blue_giant');
          expect(id==='lodestone'?planet.type==='barren':['lava','desert'].includes(planet.type)).toBe(true);
          total[id]+=planet.resources[id]!;
        }
      }
      expect(total.lodestone).toBeGreaterThanOrEqual(380);
      expect(total.prism_ore).toBeGreaterThanOrEqual(972);
    }
  });
  it('requires exploration before revealing and transporting reserves, and none for the first warp drive',()=>{
    const s=newGame(),g=s.galaxy!;
    const bill=requirements({warp:2,rod:1,green_matrix:6,solar_sail:100});
    expect(bill.raw.lodestone).toBeUndefined();
    expect(bill.raw.prism_ore).toBeUndefined();
    s.done=['fusion_propulsion','warp_engineering'];
    s.inv={};s.kits={relay:2};
    const tower=s.tiles['50,70']=newTower('relay',50,70);
    tower.dock={freighter:1,warp:12,rod:6};tower.energy=1200;
    for(const ore of ['lodestone','prism_ore'] as const){
      const i=g.systems.findIndex(st=>st.planets.some(p=>p.resources[ore]));
      const j=g.systems[i].planets.findIndex(p=>p.resources[ore]);
      const resource=g.systems[i].planets[j].resources;
      const n=resource[ore]!;
      expect(survey(g,i,j,s)).not.toContain(ore==='lodestone'?'天然磁石':'辉光晶矿');
      expect(deploy(s,i,j,'relay')).toBeTruthy();
      expect(scout(s,i)).toBe(true);
      advanceFreight(s,100);
      expect(deploy(s,i,j,'relay')).toBe('');
      advanceFreight(s,100);
      const site=s.outposts![outpost(i,j)];
      configure(site,0,ore,600);site.bays[0].inter='supply';site.bays[0].mine=true;
      configure(tower,tower.bays.length,ore,600);tower.bays.at(-1)!.inter='demand';
      advanceFreight(s,1);
      advanceFreight(s,100);
      expect(tower.bays.at(-1)!.stock).toBe(600);
      expect(resource[ore]).toBe(n-600);
    }
    expect(RECIPES.node.in.flux_core).toBe(2);
    expect(RECIPES.cell.in.spectral).toBe(1);
  });
});
