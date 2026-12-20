import {describe,expect,it} from 'vitest';
import {newGame,getMap,handcraft,place,setRecipe,upgradeIndustry,unlocked,tick} from '../src/game/sim';
import {enqueue} from '../src/game/inventory';
import {portBudget} from '../src/game/logistics';
import {reserves} from '../src/game/deposits';
import type {TechId} from '../src/game/types';
import {BUILDINGS,START_INV,RECIPES,INDUSTRY_RECIPE_TIER,INDUSTRY_UPGRADE_COST,TECHS,TECH_REQUIRES} from '../src/game/data';
import {positions} from '../src/technology';
import {worldSurface} from '../src/render3d/launchShaders';

describe('research branches and surface terminator',()=>{
  it('lays out the research nodes without collisions and keeps prerequisites earlier',()=>{
    expect(TECHS).toHaveLength(54);
    const rows=Array.from(new Set(Array.from(positions.values(),p=>p.y))).sort((a,b)=>a-b);
    expect(rows.length).toBeGreaterThanOrEqual(5);
    for(let i=1;i<rows.length;i++)expect(rows[i]-rows[i-1]).toBeGreaterThanOrEqual(120);
    for(let i=0;i<TECHS.length;i++){
      const pos=positions.get(TECHS[i].id)!;
      expect(pos.group).toBeGreaterThanOrEqual(0);
      for(const id of TECH_REQUIRES[TECHS[i].id])expect(positions.get(id)!.x+130).toBeLessThan(pos.x);
      expect(TECH_REQUIRES[TECHS[i].id].every(id=>TECHS.slice(0,i).some(t=>t.id===id)),TECHS[i].id).toBe(true);
      for(const other of TECHS.slice(i+1)){
        const q=positions.get(other.id)!;
        expect(Math.abs(q.x-pos.x)>=130||Math.abs(q.y-pos.y)>=58,[TECHS[i].id,other.id].join(' / ')).toBe(true);
      }
    }
  });

  it('can pay for each node with only its own ancestors and available machine tiers',()=>{
    for(const t of TECHS){
      const s=newGame();
      function add(id:TechId){
        if(s.done.includes(id))return;
        TECH_REQUIRES[id].forEach(add);
        s.done.push(id);
      }
      TECH_REQUIRES[t.id].forEach(add);
      const available=unlocked(s);
      const have=new Set([...Object.keys(reserves).filter(k=>k!=='oil'),...Object.keys(START_INV)]);
      let tier=1;
      for(let i=0;i<=available.recipes.size+2;i++){
        if(available.buildings.has('well')&&Object.keys(BUILDINGS.well.cost).every(k=>have.has(k)))have.add('oil');
        if(available.buildings.has('relay')&&Object.keys(BUILDINGS.relay.cost).every(k=>have.has(k))&&
           s.done.includes('warp_engineering')&&have.has('warp')&&have.has('rod')&&have.has('freighter')){
          have.add('lodestone');have.add('prism_ore');
        }
        for(const next of [2,3] as const){
          if(tier===next-1&&s.done.includes(next===2?'industrial_2':'industrial_3')&&
             Object.keys(INDUSTRY_UPGRADE_COST[next]).every(k=>have.has(k)))tier=next;
        }
        for(const id of available.recipes){
          const r=RECIPES[id];
          if(available.buildings.has(r.building)&&Object.keys(BUILDINGS[r.building].cost).every(k=>have.has(k))&&tier>=(INDUSTRY_RECIPE_TIER[id]??1)&&Object.keys(r.in).every(k=>have.has(k)))
            Object.keys(r.out).forEach(k=>have.add(k));
        }
      }
      for(const k of Object.keys(t.cost))expect(have.has(k),t.id+' needs '+k).toBe(true);
      for(const b of t.unlocks.buildings??[])for(const k of Object.keys(BUILDINGS[b].cost))
        expect(have.has(k)||t.unlocks.recipes?.some(id=>Object.hasOwn(RECIPES[id].out,k)),b+' needs '+k).toBe(true);
    }
  });

  it('requires a tier III assembly line for rockets even with copied recipes',()=>{
    const s=newGame();
    s.done=TECHS.map(t=>t.id);
    s.inv={assembler_2:1,assembler_3:1,node:1,drive:1,rod:2,fairing:1,steel:2,circuit:12,coil:1,alloy:2,processor:1,diamond:2,iron_ingot:100,gear:20};
    expect(handcraft(s,'rocket').ok).toBe(false);
    expect(enqueue(s,'rocket')).toBeTruthy();
    expect(place(s,'assembler',20,20,{recipe:'rocket'}).ok).toBe(true);
    const m=Object.values(s.tiles).find(t=>t.type==='assembler')!;
    if(m.type!=='assembler')throw Error();
    expect(m.recipe).toBeNull();
    expect(upgradeIndustry(s,m).ok).toBe(true);
    expect(setRecipe(s,20,20,'rocket').ok).toBe(false);
    expect(upgradeIndustry(s,m).ok).toBe(true);
    expect(setRecipe(s,20,20,'rocket').ok).toBe(true);
    expect(portBudget(m).inputs).toBe(4);
    s.galaxy!.systems[0].planets[0].windPercent=200;
    for(let x=16;x<27;x++)s.tiles[x+',23']={type:'wind',x,y:23};
    m.inbuf={...RECIPES.rocket.in};
    tick(s,4.5);
    expect(m.outbuf.rocket).toBe(1);
  });

  it('keeps legacy recipe and logistics access through repeated loads',()=>{
    const s=newGame();
    delete s.researchVersion;
    s.done=['orbital','industrial_3'];
    getMap(s);
    expect(unlocked(s).recipes.has('rocket')).toBe(true);
    expect(s.done).toContain('logistics_3');
    const before=[...s.done];
    delete s._map;
    getMap(s);
    expect(s.done).toEqual(before);
  });

  it('honours legacy research already paid for without granting it early',()=>{
    const s=newGame();
    delete s.researchVersion;
    s.active={id:'chemistry',remaining:1,total:30};
    getMap(s);
    expect(unlocked(s).recipes.has('battery_pack')).toBe(false);
    tick(s,1.1);
    expect(unlocked(s).recipes.has('battery_pack')).toBe(true);
  });

  it('uses a compact daylight transition across the spherical surface',()=>{
    expect(worldSurface).toContain('float daylight=smoothstep(-.12,.10,day)');
    expect(worldSurface).not.toContain('smoothstep(-.08,.7,day)');
  });
});
