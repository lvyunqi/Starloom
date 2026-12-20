import type {BuildingDef,BuildingId,Fabricated,GameState,Inventory,ItemDef,ItemId,Kit,Recipe,RecipeId,Series,Tech,TechId} from './types';

export const series=['smelter','assembler','belt','sorter'] as const;
export function replacement(type:Kit,tier:number):Fabricated|undefined {
  if((tier!==2&&tier!==3)||!series.some(id=>id===type))return;
  return `${type as Series}_${tier}`;
}
export function gradeTech(type:Kit,tier:2|3):TechId {
  if(type==='smelter')return `forge_${tier}`;
  if(type==='assembler')return `automation_${tier}`;
  if(type==='belt'||type==='sorter')return `logistics_${tier}`;
  return `industrial_${tier}`;
}

export function registerEquipment(buildings:Record<BuildingId,BuildingDef>,items:Record<ItemId,ItemDef>,
  recipes:Record<RecipeId,Recipe>,tech:Tech[],tiers:Partial<Record<RecipeId,2|3>>) {
  const kits={...buildings,sorter:{name:'分拣器',cost:{gear:1,iron_ingot:1}}};
  function register(id:Fabricated,name:string,cost:Inventory,time:number,level:1|2|3,grade=1){
    items[id]={name,kind:'part',color:['','#94dcac','#55dbff','#ffbd64'][grade],
      desc:grade===1?'装配成品 · 收取后可建造':'整机替换 · 消耗一件成品，保留原位置与物料'};
    recipes[id]={name,building:'assembler',time,in:cost,out:{[id]:1}};
    if(level>1)tiers[id]=level as 2|3;
  }
  for(const type of Object.keys(kits) as Kit[]){
    const {name,cost}=kits[type];
    const level=['relay','spaceRelay','fusionPlant','launchpad','ejector'].includes(type)?3:
      ['tower','nuclear','exchange'].includes(type)?2:1;
    const time=type==='belt'||type==='sorter'?1:level*3;
    const recipe=`kit_${type}` as const;
    register(recipe,name,cost,time,level);
    const unlock=tech.find(t=>type!=='sorter'&&t.unlocks.buildings?.includes(type))??tech.find(t=>t.id==='assembly')!;
    (unlock.unlocks.recipes??=[]).push(recipe);
  }
  for(const type of series){
    const small=type==='belt'||type==='sorter';
    const {cost,name}=kits[type];
    register(`${type}_2`,name+' II',{...cost,steel:small?1:4,circuit:(('circuit' in cost?cost.circuit:0)??0)+(small?1:3),coil:small?1:2},small?1.5:5,1,2);
    register(`${type}_3`,name+' III',{...cost,alloy:small?1:4,processor:small?1:2,diamond:small?1:3},small?2:8,2,3);
  }
}

// Cargo remains a physical item until collected. Base equipment then goes
// directly into the same stock as backpack-built equipment.
export function unpack(s:GameState,id:ItemId,n:number){
  if(id.startsWith('kit_')){
    const type=id.slice(4) as Kit;
    const kits=s.kits??={};
    kits[type]=(kits[type]??0)+n;
  }else s.inv[id]=(s.inv[id]??0)+n;
}
export const bagKey=(id:string)=>id.startsWith('kit_')?id.slice(4):id;
export function recovered(type:Kit,tier?:number){return replacement(type,tier??1)??type;}
export function returnDevice(s:GameState,type:Kit,tier?:number,count=1){
  const item=replacement(type,tier??1);
  if(item)unpack(s,item,count);
  else if(s.kits)s.kits[type]=(s.kits[type]??0)+count;
}
