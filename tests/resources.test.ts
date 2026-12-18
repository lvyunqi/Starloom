import {it,expect,vi,afterEach} from 'vitest';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {availableUpdates} from '../src/platform/updates';
import {downloadPack,parsePack,validateCatalog,verifyPack} from '../src/platform/resources';
import catalog from '../resources/catalog.json';
// @ts-expect-error JS release tool shared by the workflow and this integration test.
import {encode,contract} from '../scripts/content.mjs';

const images=['planet_albedo','clouds'].map(name=>readFileSync('public/textures/'+name+'.png'));
const bytes=new Uint8Array(encode(catalog,images));
const pack={format:1,code:42,minBuild:40,notes:'测试',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
afterEach(()=>vi.unstubAllGlobals());

it('offers compatible resources independently, respecting each skipped version',()=>{
  expect(availableUpdates(40,40,40,pack)).toEqual({apk:false,pack});
  expect(availableUpdates(40,40,40,pack,0,42).pack).toBeUndefined();
  expect(availableUpdates(40,40,40,pack,0,41).pack).toBe(pack);
  expect(availableUpdates(40,42,40,pack).pack).toBeUndefined();
  expect(availableUpdates(39,39,40,pack)).toEqual({apk:true,pack:undefined});
  expect(availableUpdates(39,39,40,pack,40)).toEqual({apk:false,pack:undefined});
  expect(availableUpdates(43,43,40,pack).pack).toBeUndefined();
  expect(availableUpdates(40,40,40,{...pack,format:2}).pack).toBeUndefined();
});

it('accepts shipped data and changes to values without changing the engine fingerprint',()=>{
  const next=structuredClone(catalog);
  next.items.iron_ore.name='新铁矿';
  next.recipes.smelt_iron.time=3;
  expect(validateCatalog(next)).toEqual(next);
  expect(contract(next)).toEqual(contract(catalog));
  next.recipes.smelt_iron.building='lab';
  expect(contract(next)).not.toEqual(contract(catalog));
  expect(()=>validateCatalog(next)).toThrow();
});
it('preserves the battery energy budget and outlet order',()=>{
  const next=structuredClone(catalog);
  next.recipes.battery_charge.time=1;
  expect(()=>validateCatalog(next)).toThrow();
  next.recipes.battery_charge.time=catalog.recipes.battery_charge.time;
  next.recipes.naphtha.out={hydrogen:1,naphtha:2};
  expect(()=>validateCatalog(next)).toThrow();
});
it('rejects unsafe fields, excessive sizes and incorrect inputs',()=>{
  const next=structuredClone(catalog);
  next.items.coal.name='<img>';
  expect(()=>validateCatalog(next)).toThrow();
  next.items.coal.name='煤';
  next.recipes.smelt_iron.in.iron_ore=0;
  expect(()=>validateCatalog(next)).toThrow();
  expect(()=>parsePack({...pack,size:1e9})).toThrow();
});
it('reads real packed files and reports progress, rejecting truncated or corrupt data',async()=>{
  vi.stubGlobal('createImageBitmap',async()=>({close(){}}));
  vi.stubGlobal('fetch',async()=>new Response(bytes));
  const paint=vi.fn();
  const stored=await downloadPack(pack,40,new AbortController().signal,paint);
  expect(paint).toHaveBeenLastCalledWith(pack.size);
  const result=await verifyPack(stored,40);
  expect(result.data).toEqual(catalog);
  expect(result.textures.get('clouds')!.size).toBe(images[1].length);
  await expect(verifyPack({...stored,bytes:bytes.slice(0,-1)},40)).rejects.toThrow();
  stored.bytes[10]^=1;
  await expect(verifyPack(stored,40)).rejects.toThrow();
});
