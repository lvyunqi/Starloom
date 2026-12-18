import catalog from '../../resources/catalog.json';
import { ITEMS, RECIPES, MACHINE_IN_CAP, MACHINE_OUT_CAP } from '../game/data';

export const site='https://lvyunqi.github.io/Starloom/';
const textureNames=['planet_albedo','clouds'] as const;
type Texture=typeof textureNames[number];
const urls:Partial<Record<Texture,string>>={};
export const textureUrl=(id:Texture)=>urls[id]??'./textures/'+id+'.png';
export type Pack={code:number;minBuild:number;format:number;size:number;sha256:string;notes:string};
type Stored={pack:Pack;bytes:Uint8Array<ArrayBuffer>};
const limit=16*1024*1024;

function ensure(ok:unknown):asserts ok {
  if(!ok) throw Error('资源包校验失败，已保留原有资源。');
}
const integer=(x:number)=>Number.isSafeInteger(x)&&x>0&&x<=2147483647;
export function parsePack(p:Pack) {
  ensure(p && integer(p.code) && integer(p.minBuild) && integer(p.format) &&
    integer(p.size) && p.size<=limit && typeof p.notes==='string' && p.notes.length<=1000 &&
    typeof p.sha256==='string' && /^[a-f0-9]{64}$/.test(p.sha256));
  return p;
}
export function compatible(pack:Pack,build:number) {
  return pack.format===1 && build>=pack.minBuild;
}

// Remote data may adjust existing values, never add keys or change production routes.
function sameKeys(value:object,base:object) {
  ensure(value && typeof value==='object' && !Array.isArray(value) &&
    Object.keys(value).length===Object.keys(base).length &&
    Object.keys(base).every(k=>Object.prototype.hasOwnProperty.call(value,k)));
}
function plain(s:string,max:number) {
  ensure(typeof s==='string' && s.trim() && s.length<=max && !/[<>&"'`\x00-\x1f]/.test(s));
}
export function validateCatalog(data:typeof catalog) {
  sameKeys(data,catalog);
  sameKeys(data.items,catalog.items);
  sameKeys(data.recipes,catalog.recipes);
  for(const id of Object.keys(catalog.items) as (keyof typeof catalog.items)[]) {
    const item=data.items[id],base=catalog.items[id];
    sameKeys(item,base);
    plain(item.name,32);
    plain(item.desc,256);
    ensure(item.kind===base.kind && typeof item.color==='string' && /^#[a-fA-F0-9]{6}$/.test(item.color));
  }
  for(const id of Object.keys(catalog.recipes) as (keyof typeof catalog.recipes)[]) {
    const r=data.recipes[id],base=catalog.recipes[id];
    sameKeys(r,base);
    plain(r.name,32);
    ensure(r.building===base.building && Number.isFinite(r.time) && r.time>=.1 && r.time<=3600);
    if('stage' in base) ensure('stage' in r && r.stage===base.stage);
    sameKeys(r.in,base.in);
    sameKeys(r.out,base.out);
    // Outlet indices are persisted. Never silently swap the two oil products.
    ensure(Object.keys(r.out).join()===Object.keys(base.out).join());
    if(id==='battery_charge'||id==='discharge'){
      ensure(r.time===base.time && Object.values(r.in)[0]===1 && Object.values(r.out)[0]===1);
    }
    for(const n of Object.values(r.in)) ensure(integer(n)&&n<=MACHINE_IN_CAP);
    const outputs:number[]=Object.values(r.out);
    ensure(outputs.every(integer) && outputs.reduce((sum,n)=>sum+n,0)<=MACHINE_OUT_CAP);
  }
  return data;
}

export async function verifyPack({bytes,pack}:Stored,build:number) {
  ensure(compatible(parsePack(pack),build) && bytes instanceof Uint8Array && bytes.length===pack.size);
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  ensure(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')===pack.sha256);
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  let offset=0;
  function next() {
    ensure(offset+4<=bytes.length);
    const n=view.getUint32(offset);
    offset+=4;
    ensure(n>0 && offset+n<=bytes.length);
    const block=bytes.subarray(offset,offset+n);
    offset+=n;
    return block;
  }
  const json=next();
  ensure(json.length<=256*1024);
  const data=validateCatalog(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(json)));
  const textures=new Map<Texture,Blob>();
  for(const name of textureNames) {
    const png=next();
    ensure(png.length>=33);
    const header=new DataView(png.buffer,png.byteOffset,png.length);
    ensure(header.getUint32(0)===0x89504e47 && header.getUint32(4)===0x0d0a1a0a &&
      header.getUint32(12)===0x49484452 && header.getUint32(16)<=4096 && header.getUint32(20)<=4096);
    const blob=new Blob([png],{type:'image/png'});
    const image=await createImageBitmap(blob);
    image.close();
    textures.set(name,blob);
  }
  ensure(offset===bytes.length);
  return {data,textures};
}

// A single IndexedDB transaction replaces the entire pack only after validation.
export function localPack(write?:Stored):Promise<Stored|undefined> {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('starloom-content',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('packs');
    req.onerror=req.onblocked=()=>reject(Error('资源库暂不可用'));
    req.onsuccess=()=>{
      const db=req.result;
      try {
        const tx=db.transaction('packs',write?'readwrite':'readonly');
        const store=tx.objectStore('packs');
        const op=write?store.put(write,'current'):store.get('current');
        tx.oncomplete=()=>resolve(write??op.result);
        tx.onabort=()=>reject(Error('保存资源失败，请检查可用空间。'));
      } catch(e) {reject(e);}
      finally {db.close();}
    };
  });
}

export async function loadResources(build:number) {
  try {
    const stored=await localPack();
    if(stored && stored.pack.code>build) {
      const {data,textures}=await verifyPack(stored,build);
      for(const [name,blob] of textures) urls[name]=URL.createObjectURL(blob);
      Object.assign(ITEMS,data.items);
      Object.assign(RECIPES,data.recipes);
      return stored.pack.code;
    }
  } catch { /* The app always ships a complete offline catalog and textures. */ }
  return build;
}

export async function downloadPack(pack:Pack,build:number,signal:AbortSignal,progress:(bytes:number)=>void) {
  ensure(compatible(parsePack(pack),build));
  const response=await fetch(site+'resources.bin?v='+pack.sha256,{signal,cache:'no-store',redirect:'error'});
  if(!response.ok || !response.body) throw Error('资源下载失败，请检查网络连接。');
  const reader=response.body.getReader(),bytes=new Uint8Array(pack.size);
  let offset=0;
  try {
    while(true) {
      const {value,done}=await reader.read();
      if(done) break;
      ensure(offset+value.length<=bytes.length);
      bytes.set(value,offset);
      offset+=value.length;
      progress(offset);
    }
  } finally {void reader.cancel().catch(()=>{});}
  await verifyPack({pack,bytes},build);
  return {pack,bytes};
}
