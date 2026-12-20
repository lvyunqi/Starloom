import {MACHINE_IN_CAP,RECIPES,INDUSTRY_RECIPE_TIER,ITEMS,MACHINE_OUT_CAP} from './data';
import type {GameState,ItemId,MachineTile,StorageTile,Tile} from './types';

export type Stack=StorageTile|(MachineTile & {type:'lab'});
export function stackable(t?:Tile):t is Stack{return t?.type==='lab'||t?.type==='storage';}
export const topFloor=(t:Tile)=>t.type==='lab'?t.floors?.length??0:t.type==='storage'?t.stacked??0:0;
export function floorAt(t:Tile,level=0){
  return level && t?.type==='lab'?t.floors?.[level-1]:t;
}
export function stackLimit(s:GameState,t:Stack){
  return t.type==='storage'||s.done.includes('lab_array')?8:s.done.includes('lab_stack')?4:1;
}
export function buildFloor(s:GameState,t:Stack){
  if(s.tiles[t.x+','+t.y]!==t||!s.kits?.[t.type]||topFloor(t)+1>=stackLimit(s,t))return false;
  if(t.type==='storage'){
    (t.upper??=[]).push({});
    t.stacked=t.upper.length;
    t.capacity+=24;
  }else{
    const {floors,...base}=t;
    // A floor is a new station, never a copy of a paid upgrade or inventory.
    const recipe=t.recipe&&!INDUSTRY_RECIPE_TIER[t.recipe]?t.recipe:null;
    (t.floors??=[]).push({...base,tier:1,recipe,working:false,progress:0,inbuf:{},outbuf:{}});
  }
  s.kits[t.type]!--;
  s.stats.placed++;
  return true;
}
export function labReceiver(root:MachineTile,id:ItemId,level=0){
  for(let i=level;i<=(root.floors?.length??0);i++){
    const t=i?root.floors![i-1]:root;
    if(t.recipe&&RECIPES[t.recipe]?.in[id]&&(t.inbuf[id]??0)<MACHINE_IN_CAP)return t;
  }
}
export function validFloors(root:MachineTile){
  if(root.floors===undefined)return true;
  if(root.type!=='lab'||!Array.isArray(root.floors)||root.floors.length>7)return false;
  for(const t of root.floors){
    if(!t||t.type!=='lab'||t.floors!==undefined||![1,2,3].includes(t.tier??1)||
      t.recipe!==null&&RECIPES[t.recipe]?.building!=='lab'||!Number.isFinite(t.progress)||t.progress<0||t.progress>=1)return false;
    for(const bin of [t.inbuf,t.outbuf])if(!bin||typeof bin!=='object'||Array.isArray(bin)||
      Object.entries(bin).some(([k,n])=>!Object.hasOwn(ITEMS,k)||!Number.isSafeInteger(n)||n<0||n>(bin===t.inbuf?MACHINE_IN_CAP:MACHINE_OUT_CAP)))return false;
    Object.assign(t,{x:root.x,y:root.y,pitch:root.pitch,size:root.size,wide:root.wide,facing:root.facing});
  }
  return true;
}
