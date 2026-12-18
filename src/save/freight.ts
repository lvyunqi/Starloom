import {ITEMS} from '../game/data';
import {cargoLimit,explored} from '../game/expedition';
import {isTower,specs,supplies,droneLimit,outpost,station,bayFor,type Supply} from '../game/freight';
import type {GameState,TowerTile} from '../game/types';

const integer=(v:number,max:number)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
const duration=(v:{left:number;total:number})=>Number.isFinite(v.total)&&Number.isFinite(v.left)&&v.left>0&&v.left<=v.total;
function validTower(t:TowerTile,remote:boolean){
  const spec=specs[t.type];
  if(!Array.isArray(t.bays)||t.bays.length>spec.slots||!Number.isFinite(t.energy)||t.energy<0||t.energy>spec.mj||
    !t.dock||typeof t.dock!=='object'||Array.isArray(t.dock))return false;
  if(Object.entries(t.dock).some(([k,n])=>!supplies.includes(k as Supply)||!integer(n,spec[k as Supply])))return false;
  const policies=['store','supply','demand'];
  if(t.bays.some(b=>!b||typeof b.id!=='string'||!Object.hasOwn(ITEMS,b.id)||!integer(b.cap,spec.capacity)||!b.cap||
    !integer(b.stock,b.cap)||!integer(b.incoming,b.cap-b.stock)||
    ![b.local,b.system,b.inter].every(p=>policies.includes(p))||
    t.type==='tower'&&b.inter!=='store'||b.mine!==undefined&&(typeof b.mine!=='boolean'||!remote)||
    b.minimum!==undefined&&![0,10,50,100].includes(b.minimum)))return false;
  return new Set(t.bays.map(b=>b.id)).size===t.bays.length;
}

export function validFreight(s:GameState){
  if(s.dispatchIn!==undefined&&(!Number.isFinite(s.dispatchIn)||s.dispatchIn<0||s.dispatchIn>1))return false;
  if(s.outposts!==undefined&&(!s.outposts||typeof s.outposts!=='object'||Array.isArray(s.outposts)))return false;
  if(s.freight!==undefined&&!Array.isArray(s.freight))return false;
  function destination(key:string,type:string){
    if(typeof key!=='string'||!s.galaxy)return false;
    const [x,y]=key.slice(1).split(',').map(Number);
    const p=s.galaxy.systems[x]?.planets[y];
    return key===outpost(x,y)&&p&&p.type!=='starter'&&explored(s.galaxy,x,s)&&
      (type==='relay'||type==='tower'&&x===0);
  }
  for(const [key,t] of Object.entries(s.outposts??{}))
    if(!isTower(t)||!destination(key,t.type)||outpost(t.x,t.y)!==key||!validTower(t,true))return false;
  const towers=Object.entries(s.tiles).filter((pair):pair is [string,TowerTile]=>isTower(pair[1]));
  if(towers.some(([,t])=>!validTower(t,false)))return false;
  const expected=new Map<string,number>();
  const leased=new Map<string,number>();
  function allocate(owner:string,local:boolean,inter:boolean){
    const t=s.tiles[owner],key=owner+'/'+local;
    if(!isTower(t)||inter&&t.type!=='relay')return false;
    const n=(leased.get(key)??0)+1;
    leased.set(key,n);
    return n<=(t.dock[local?'drone':'freighter']??0);
  }
  if(s.scouting&&!allocate(s.scouting.owner,false,true))return false;
  const d=s.deploying;
  if(d!==undefined&&(!d||!duration(d)||!destination(d.destination,d.kit)||s.outposts?.[d.destination]||
    !allocate(d.owner,false,!d.destination.startsWith('@0,'))))return false;
  for(const f of s.freight??[]){
    if(!f||typeof f.to!=='string'||typeof f.from!=='string'||f.to===f.from||
      (f.owner!==f.to&&f.owner!==f.from)||!duration(f))return false;
    const a=station(s,f.from),b=station(s,f.to);
    if(!a||!b||!bayFor(a,f.id)||!bayFor(b,f.id))return false;
    const remote=f.to.startsWith('@')?b:f.from.startsWith('@')?a:undefined;
    if(f.range!==(remote?remote.x?'inter':'system':'local')||!integer(f.amount,remote?cargoLimit:droneLimit)||!f.amount||
      !allocate(f.owner,!remote,f.range==='inter'))return false;
    const k=f.to+'/'+f.id;
    expected.set(k,(expected.get(k)??0)+f.amount);
  }
  return [...towers,...Object.entries(s.outposts??{})].every(([k,t])=>t.bays.every(b=>b.incoming===(expected.get(k+'/'+b.id)??0)));
}
