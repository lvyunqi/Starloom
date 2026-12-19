import {planetDistanceAU} from './astronomy';
import {BUILDINGS,ITEMS,MAP_W,MAP_H} from './data';
import {cargoLimit,explored,tripFuel,tripSeconds,warpAUPerSecond} from './expedition';
import {hasWater} from './galaxy';
import {BAG,bag,fits} from './inventory';
import {record} from './production';
import type {Bay,GameState,ItemId,Range,Tile,TowerTile} from './types';

export const specs={
  tower:{slots:3,capacity:3000,mj:300,drone:25,freighter:6,rod:20,warp:0},
  relay:{slots:5,capacity:10000,mj:1200,drone:50,freighter:12,rod:80,warp:160}
};
export const launchMJ={local:2,system:60,inter:180};
export const droneLimit=50;
export const supplies=['drone','freighter','rod','warp'] as const;
export type Supply=typeof supplies[number];
export const isTower=(t?:Tile):t is TowerTile=>t?.type==='tower'||t?.type==='relay';
export const outpost=(system:number,planet:number)=>'@'+system+','+planet;
export const station=(s:GameState,key:string)=>{
  const t=key.startsWith('@')?s.outposts?.[key]:s.tiles[key];
  return isTower(t)?t:undefined;
};
export const newTower=(type:TowerTile['type'],x:number,y:number):TowerTile=>({type,x,y,energy:0,bays:[],dock:{}});
export const bayFor=(t:TowerTile,id:ItemId)=>t.bays.find(b=>b.id===id);
export const room=(b:Bay)=>b.cap-b.stock-b.incoming;
export function configure(t:TowerTile,index:number,id:ItemId|undefined,cap:number){
  const prev=t.bays[index],spec=specs[t.type];
  if(!Number.isInteger(index)||index<0||index>t.bays.length||index>=spec.slots)return false;
  if(prev&&(prev.stock+prev.incoming>cap||prev.id!==id&&prev.stock+prev.incoming>0))return false;
  if(!id){t.bays.splice(index,1);return true;}
  if(!Object.hasOwn(ITEMS,id)||!Number.isInteger(cap)||cap<1||cap>spec.capacity)return false;
  if(prev?.id===id){prev.cap=cap;return true;}
  if(bayFor(t,id))return false;
  t.bays[index]={id,stock:0,cap,incoming:0,local:'store',system:'store',inter:'store'};
  return true;
}
export function towerStock(t:TowerTile){
  const stock={...t.dock};
  for(const b of t.bays)stock[b.id]=(stock[b.id]??0)+b.stock;
  return stock;
}
export function busy(s:GameState,key:string){
  return s.scouting?.owner===key||s.deploying?.owner===key||s.freight?.some(f=>f.from===key||f.to===key);
}
export function running(s:GameState,key:string,drone:boolean){
  const n=s.freight?.filter(f=>f.owner===key&&(f.range==='local')===drone).length??0;
  return drone?n:n+Number(s.scouting?.owner===key)+Number(s.deploying?.owner===key);
}
export function transferTower(s:GameState,key:string,id:ItemId,deposit:boolean,dock:boolean){
  const t=station(s,key);
  if(!t||key.startsWith('@'))return 0;
  const bay=bayFor(t,id);
  if(dock?!supplies.includes(id as Supply):!bay)return 0;
  const limit=dock?specs[t.type][id as Supply]:bay!.cap-bay!.incoming;
  const stock=dock?t.dock[id]??0:bay!.stock;
  const active=dock&&(id==='freighter'||id==='drone')?running(s,key,id==='drone'):0;
  let n=deposit?Math.min(limit-stock,s.inv[id]??0):Math.min(stock-active,100);
  if(!deposit)while(n>0&&!fits(bag(s),id,n,BAG))n--;
  if(n<=0)return 0;
  const diff=deposit?n:-n;
  if(dock)t.dock[id]=stock+diff;else bay!.stock+=diff;
  s.inv[id]=(s.inv[id]??0)-diff;
  return n;
}

export function flightBlock(s:GameState,key:string,range:Range){
  const t=station(s,key);
  if(!t||key.startsWith('@'))return '需要地表物流塔';
  const drone=range==='local';
  if(range==='inter'&&(t.type!=='relay'||!s.done.includes('warp_engineering')))return '需星际物流塔';
  if(!drone&&!s.done.includes('fusion_propulsion'))return '需聚变推进总成';
  if((t.dock[drone?'drone':'freighter']??0)<=running(s,key,drone))return drone?'无空闲运输机':'无空闲货运火箭';
  if(!drone&&!t.dock.rod)return '塔内缺聚变棒';
  if(range==='inter'&&(t.dock.warp??0)<tripFuel.warp)return '塔内缺曲率芯 ×2';
  if(t.energy+1e-9<launchMJ[range])return '塔内储能不足 '+launchMJ[range]+' MJ';
  return '';
}

function launch(s:GameState,owner:string,range:Range){
  const t=station(s,owner)!;
  t.energy=Math.max(0,t.energy-launchMJ[range]);
  if(range!=='local'){
    t.dock.rod!-=tripFuel.rod;
    record(s,'used','rod',tripFuel.rod);
    s.events.push({kind:'rocket',x:t.x,y:t.y});
  }
  if(range==='inter'){t.dock.warp!-=tripFuel.warp;record(s,'used','warp',tripFuel.warp);}
}

function mission(s:GameState,i:number,j?:number,kit?:TowerTile['type']){
  const g=s.galaxy,sys=g?.systems[i],scout=j===undefined,range=i?'inter':'system';
  if(!g||!sys||sys.starType==='black_hole'||scout===explored(g,i,s))return;
  if(!scout&&(!sys.planets[j]||sys.planets[j].type==='starter'||s.outposts?.[outpost(i,j)]||i&&kit!=='relay'))return;
  const bases=Object.keys(s.tiles).filter(k=>isTower(s.tiles[k])&&(!i||s.tiles[k].type==='relay'));
  const owner=bases.find(k=>!flightBlock(s,k,range))??bases[0];
  const reason=(scout?s.scouting:s.deploying)?'任务进行中':!owner?(i?'需要地表星际物流塔':'需要地表物流塔'):
    kit&&!s.kits?.[kit]?'背包缺'+BUILDINGS[kit].name:flightBlock(s,owner,range);
  return {owner,reason,time:scout?tripSeconds(sys):planetRoute(s,i,j!).seconds,system:sys.id};
}
export const scoutPlan=(s:GameState,i:number)=>mission(s,i);
export function scout(s:GameState,i:number){
  const p=mission(s,i);
  if(!p||p.reason)return false;
  launch(s,p.owner,'inter');
  s.scouting={owner:p.owner,system:p.system,left:p.time,total:p.time};
  return true;
}
export function deploy(s:GameState,i:number,j:number,kit:TowerTile['type']){
  if(kit!=='tower'&&kit!=='relay')return '塔型无效';
  const p=mission(s,i,j,kit);
  if(!p||p.reason)return p?.reason||'无法部署到此星球';
  launch(s,p.owner,i?'inter':'system');
  s.kits![kit]!--;
  s.deploying={owner:p.owner,destination:outpost(i,j),kit,total:p.time,left:p.time};
  return '';
}
export const droneSpeed=12,systemSpeed=.25;
export function planetRoute(s:GameState,i:number,j:number){
  const systems=s.galaxy!.systems;
  const distance=planetDistanceAU(systems[0],systems[i],j,s.time);
  const speed=i?warpAUPerSecond:systemSpeed;
  return {distance,speed,seconds:(i?20:8)+Math.ceil(2*distance/speed)};
}
export function localSeconds(a:TowerTile,b:TowerTile){
  const lat=(y:number)=>Math.PI*((y+.5)/MAP_H-.5);
  const u=lat(a.y),v=lat(b.y),lon=(a.x-b.x)*2*Math.PI/MAP_W;
  const angle=Math.acos(Math.max(-1,Math.min(1,Math.sin(u)*Math.sin(v)+Math.cos(u)*Math.cos(v)*Math.cos(lon))));
  return 2+Math.ceil(2*angle*MAP_W/(2*Math.PI*droneSpeed)-1e-9);
}
export function fleetRate(type:TowerTile['type'],range:Range,seconds:number,vehicles?:number,availableKW=Infinity){
  const spec=specs[type],local=range==='local',load=local?droneLimit:cargoLimit;
  const slots=local?spec.drone:range==='inter'&&type==='tower'?0:spec.freighter;
  const n=Math.min(slots,vehicles??slots);
  const fleet=n*60/seconds;
  const power=Math.min(BUILDINGS[type].power,Math.max(0,availableKW))*.06/launchMJ[range];
  const trips=Math.min(fleet,power);
  return {load,slots,fleet,power,trips,rate:trips*load,burst:Math.min(n,Math.floor(spec.mj/launchMJ[range]))*load,
    rods:local?0:trips,cores:range==='inter'?trips*2:0};
}

export function resourceAt(s:GameState,t:TowerTile,id:ItemId){
  const p=s.galaxy?.systems[t.x]?.planets[t.y];
  return p?(id==='water'&&hasWater(p)?Infinity:p.resources[id]??0):0;
}

// A ground fleet can push or fetch. The destination reserves space at launch.
// Remote terminals have a passive loading dock, not a second free fleet.
function match(s:GameState,from:string,to:string,a:Bay,b:Bay,range:Range){
  if(a[range]!=='supply'||b[range]!=='demand'||room(b)<=0)return;
  const source=station(s,from)!,target=station(s,to)!;
  if(range==='inter'&&(source.type!=='relay'||target.type!=='relay'))return;
  const remote=from.startsWith('@')?source:to.startsWith('@')?target:undefined;
  const reserve=remote===source&&a.mine?resourceAt(s,source,a.id):0;
  const limit=Math.min(range==='local'?droneLimit:cargoLimit,room(b),a.cap);
  const amount=Math.min(limit,a.stock+reserve);
  if(!amount||(amount<Math.ceil(limit*(a.minimum??100)/100)&&!a.mine))return;
  const owner=[from,to].find(key=>!key.startsWith('@')&&!flightBlock(s,key,range));
  if(!owner)return;
  const seconds=remote?planetRoute(s,remote.x,remote.y).seconds:localSeconds(source,target);
  const mined=Math.max(0,amount-a.stock);
  if(mined){
    if(a.id!=='water')s.galaxy!.systems[source.x].planets[source.y].resources[a.id]!-=mined;
    record(s,'made',a.id,mined);
  }
  launch(s,owner,range);
  a.stock-=amount-mined;
  b.incoming+=amount;
  (s.freight??=[]).push({from,to,owner,id:a.id,amount,range,total:seconds,left:seconds});
  return true;
}

export function advanceFreight(s:GameState,dt:number){
  const scan=s.scouting,build=s.deploying;
  if(scan&&(scan.left-=dt)<=1e-9){
    (s.visitedSystems??=[]).push(scan.system);
    delete s.scouting;
  }
  if(build&&(build.left-=dt)<=1e-9){
    const [i,j]=build.destination.slice(1).split(',').map(Number);
    (s.outposts??={})[build.destination]=newTower(build.kit,i,j);
    delete s.deploying;
  }
  const jobs=s.freight??[];
  for(let i=jobs.length-1;i>=0;i--){
    const f=jobs[i];
    if((f.left-=dt)>1e-9)continue;
    const dest=station(s,f.to)!,bay=bayFor(dest,f.id)!;
    bay.stock+=f.amount;
    bay.incoming-=f.amount;
    s.stats.delivered+=f.amount;
    record(s,'stored',f.id,f.amount);
    jobs.splice(i,1);
  }
  s.dispatchIn=(s.dispatchIn??0)-dt;
  if(s.dispatchIn>1e-9)return;
  s.dispatchIn=1;
  const home=Object.keys(s.tiles).filter(k=>isTower(s.tiles[k]));
  if(!home.length)return;
  const keys=home.concat(Object.keys(s.outposts??{}));
  // Rotate priority once per second to avoid monopolising a limited fleet.
  const offset=Math.floor(s.time+1e-6)%keys.length;
  const ordered=keys.slice(offset).concat(keys.slice(0,offset));
  const requests=new Map<ItemId,{key:string;bay:Bay}[]>();
  for(const key of ordered)for(const bay of station(s,key)!.bays){
    if(room(bay)<=0||![bay.local,bay.system,bay.inter].includes('demand'))continue;
    const rows=requests.get(bay.id)??[];
    rows.push({key,bay});requests.set(bay.id,rows);
  }
  const lanes:(()=>boolean|undefined)[]=[];
  for(const from of ordered){
    const source=station(s,from)!;
    const k=Math.floor(s.time+1e-6);
    for(let n=0;n<source.bays.length;n++){
      const a=source.bays[(n+k)%source.bays.length];
      if(!a.stock&&!a.mine)continue;
      for(const {key:to,bay:b} of requests.get(a.id)??[]){
        if(from===to||from.startsWith('@')&&to.startsWith('@'))continue;
        const remote=from.startsWith('@')?source:to.startsWith('@')?station(s,to):undefined;
        const range=remote?remote.x?'inter':'system':'local';
        if(a[range]==='supply'&&b[range]==='demand')lanes.push(()=>match(s,from,to,a,b,range));
      }
    }
  }
  // One departure per lane per round. Repeat until a resource is exhausted.
  let ready=lanes;
  while(ready.length)ready=ready.filter(send=>send());
}
