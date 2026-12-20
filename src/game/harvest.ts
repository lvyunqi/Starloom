import {MAP_W} from './data';
import {distance,spill,offset} from './drops';
import {forest,footprint,type Plant} from './forest';
import {stow} from './inventory';
import {span,type Point} from './layout';
import {extractAt} from './mining';
import {record} from './production';
import type {GameState,GeneratedMap,ItemId,Tile} from './types';

export type Target=Point & {id:ItemId;tree?:number;height:number};
export const inReach=(p:Point,t:Target)=>distance(p,t)<=78;
export function treeTarget(p:Plant):Target {
  return {x:p.x,y:p.y,tree:p.k,id:'wood',height:3*p.scale};
}
export function oreTarget(m:GeneratedMap,p:Point):Target|undefined {
  const i=p.y*MAP_W+p.x,id=m.res[i];
  if(id&&id!=='oil'&&m.amounts?.[i]!==0)return {...p,id,height:1.7};
}
function fell(s:GameState,p:Plant) {
  if(s.felled?.[p.k])return 0;
  (s.felled??={})[p.k]=true;
  s._treeRevision=(s._treeRevision??0)+1;
  return Math.round(p.scale*3)+1;
}
function yieldItems(s:GameState,p:Point,id:ItemId,count:number){
  record(s,'made',id,count);
  const left=count-stow(s,id,count);
  if(left)spill(s,id,left,p);
  return {count,left};
}
export function harvestByHand(s:GameState,m:GeneratedMap,p:Point,t:Target){
  if(!inReach(p,t))return;
  if(t.tree!==undefined){
    const plant=forest(m).byId.get(t.tree);
    if(!plant||plant.x!==t.x||plant.y!==t.y)return;
    const n=fell(s,plant);
    if(n)return yieldItems(s,plant,'wood',n);
  }else if(oreTarget(m,t)?.id===t.id&&extractAt(s,m,t.x,t.y,t.id))return yieldItems(s,t,t.id,1);
}
export function clearTrees(s:GameState,m:GeneratedMap,t:Tile) {
  const {byCell}=forest(m);
  footprint(t,(x,y)=>{
    for(const p of byCell.get(y*MAP_W+x)??[]){
      const n=fell(s,p);
      if(n)yieldItems(s,offset(t,p.spin,span(t.type)*7+5),'wood',n);
    }
  });
}
