import {returnDevice,unpack,recovered} from './fabrication';
import {fineAligned,fineBlocked} from './beltGrid';
import {isTower,busy} from './freight';
import {pitch} from './rings';
import {onShore} from './coast';
import {clearTrees} from './harvest';
import {getMap} from './sim';
import {coversDeposit} from './clearance';
import {address,blocked,wrap,span} from './layout';
import {canReturn} from './inventory';
import {harvest} from './mining';
import {invalidateLinks,paths,remainingLanes,sorterTile} from './logistics';
import type {GameState,Tile} from './types';

export function relocate(s:GameState,group:Tile[],dx:number,dy:number,commit=false) {
  const grid={...s,tiles:{...s.tiles}};
  const moved=new Map<string,string>();
  const chosen=new Set(group);
  const parts:Tile[]=[];
  const visited=new Set<string>();
  for(const t of group) {
    const k=address(t),cell=s.tiles[k];
    if(cell!==t && !(cell?.type==='belt' && t.type==='belt' && paths(cell).includes(t))) return '选区已变化';
    if(isTower(t)&&busy(s,k))return '物流塔有航班在途';
    if(visited.has(k)) continue;
    visited.add(k);
    if(cell.type==='belt') {
      const left=remainingLanes(cell,chosen);
      if(left) grid.tiles[k]=left; else delete grid.tiles[k];
      const kept=new Set(paths(cell).filter(b=>!chosen.has(b)));
      parts.push(remainingLanes(cell,kept)!);
    } else {parts.push(cell);delete grid.tiles[k];}
  }
  for(const t of parts) {
    const p={x:wrap(t.x+dx),y:t.y+dy};
    const step=pitch(p.y,s.geology?.rings);
    const fine=t.type==='belt'&&t.fine;
    if((fine?!fineAligned(p,s.geology?.rings):p.x%step||!Number.isInteger(p.y)) || (parts.length>1 && step!==(t.pitch??1))) return '选区与目标纬圈格距不符';
    if(s.gridWidth && coversDeposit(getMap(s),t.type,p.x,p.y,span(t.type))) return '矿点占用';
    const dest=grid.tiles[address(p)];
    const stack=dest?.type==='belt' && t.type==='belt' && !dest.bridge && !t.bridge;
    if(stack&&!!(dest.type==='belt'&&dest.fine)!==!!fine)return '不同格距带段重叠';
    if(!stack && (fine?fineBlocked(grid,p,t.level):blocked(grid,p,t.size??(t.wide?t.type==='smelter'?2:3:1),t.type,t.type==='belt'?t:undefined))) return '占地冲突';
    if(t.type==='pump' && (!s._map||!onShore(s._map,p.x,p.y,t.facing))) return '抽水机背面需要紧邻水域';
    if(t.type==='well' && (!s._map||!harvest(s._map,{...p,type:'well'}).ore))return '采油井必须压在未耗尽的油点上';
    if(t.type==='miner' && s._map && !harvest(s._map,{...p,facing:t.facing}).ore) return '采集范围内无矿';
    const copy={...t,...p};
    if(step>1) copy.pitch=step; else delete copy.pitch;
    if(copy.type==='lab'&&copy.floors)copy.floors=copy.floors.map(f=>({...f,...p,pitch:step}));
    if(copy.type==='belt') {
      if(copy.bridge) copy.bridge={...copy.bridge,...p,pitch:step};
      if(copy.decks) copy.decks=copy.decks.map(d=>({...d,...p,pitch:step}));
    }
    moved.set(address(t),address(p));
    if(stack && copy.type==='belt') {
      const levels=new Set<number>();
      const lanes=[...paths(dest),...paths(copy)].map(({decks,...lane})=>lane);
      for(const lane of lanes) {
        const h=lane.level??0,exit=lane.rise??h;
        if(levels.has(h)||levels.has(exit)) return '该高度已有传送带';
        levels.add(h); levels.add(exit);
      }
      const [base,...decks]=lanes.sort((a,b)=>(a.level??0)-(b.level??0));
      grid.tiles[address(p)]={...base,decks};
    } else grid.tiles[address(p)]=copy;
  }
  const destination=(k:string,h?:number)=>chosen.has(sorterTile(s,k,h)!)?moved.get(k):undefined;
  const returned=s.sorters?.filter(f=>!!destination(f.from,f.fromStorey)!==!!destination(f.to,f.toStorey))??[];
  const refund:Record<string,number>={};
  for(const arm of returned){const k=recovered('sorter',arm.tier);refund[k]=(refund[k]??0)+1;}
  for(const {cargo} of returned) if(cargo) refund[cargo.id]=(refund[cargo.id]??0)+1;
  if(returned.length && !canReturn(s,refund)) return '背包空间不足，无法回收分拣器和货物';
  if(!commit) return '';
  if(!dx&&!dy) return '位置未变';
  s.sorters=(s.sorters??[]).flatMap(f=>{
    const a=destination(f.from,f.fromStorey),b=destination(f.to,f.toStorey);
    if(a&&b) return [{...f,from:a,to:b}];
    if(!a&&!b) return [f];
    returnDevice(s,'sorter',f.tier);
    if(f.cargo) unpack(s,f.cargo.id,1);
    return [];
  });
  s.tiles=grid.tiles;
  if(s.gridWidth)for(const t of parts)clearTrees(s,getMap(s),s.tiles[wrap(t.x+dx)+','+(t.y+dy)]);
  invalidateLinks(s);
  return '';
}
