import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const assets=['public/textures/planet_albedo.png','public/textures/clouds.png'];
const site='https://starloom.mryunqi.com/';
const catalogPath='resources/catalog.json';

export function encode(catalog,images) {
  const parts=[Buffer.from(JSON.stringify(catalog)),...images];
  assert(parts[0].length<=256*1024);
  assert.equal(images.length,assets.length);
  const data=Buffer.concat(parts.flatMap(part=>{
    const header=Buffer.alloc(4);
    header.writeUInt32BE(part.length);
    return [header,part];
  }));
  assert(data.length<=16*1024*1024);
  return data;
}

export function contract({items,recipes}) {
  return {
    items:Object.entries(items).map(([id,i])=>[id,i.kind]),
    recipes:Object.entries(recipes).map(([id,r])=>[id,r.building,r.stage,Object.keys(r.in),Object.keys(r.out)])
  };
}

// Compare against the deployed package, even after a failed or superseded run.
export function fingerprint(rev='HEAD') {
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8'});
  const paths=git('ls-tree','-r',rev,'--','src','android','public','index.html','showcase.html','package.json','package-lock.json',
    'capacitor.config.ts','vite.config.ts','scripts/content.mjs').split('\n')
    .filter(row=>!assets.includes(row.split('\t')[1]));
  const catalog=JSON.parse(git('show',rev+':'+catalogPath));
  return hash(JSON.stringify([paths,contract(catalog)]));
}

async function get(path) {
  const response=await fetch(site+path+'?run='+process.env.GITHUB_RUN_ID,{redirect:'error',signal:AbortSignal.timeout(30000)});
  assert(response.ok,'Pages '+path+' HTTP '+response.status);
  return response;
}
const output=(key,value)=>appendFileSync(process.env.GITHUB_OUTPUT,key+'='+value+'\n');

async function main(action) {
  if(action==='compare') {
    let native=true;
    try {native=fingerprint(process.env.BASE_SHA)!==fingerprint();}
    catch { /* A missing previous catalog requires a full check. */ }
    output('native',native);
    return;
  }
  const code=Number(process.env.GITHUB_RUN_NUMBER);
  assert(Number.isSafeInteger(code)&&code>0);
  if(action==='plan') {
    if(process.env.GITHUB_EVENT_NAME!=='push') {
      output('native',true);
      return;
    }
    const old=await (await get('version.json')).json();
    assert(old.code<=code && (!old.pack || old.pack.code<=code));
    const native=old.engine!==fingerprint();
    if(!native) {
      const apk=Buffer.from(await (await get('starloom.apk')).arrayBuffer());
      assert.equal(hash(apk),old.sha256);
      assert.equal(apk.length,old.size);
      writeFileSync('starloom.apk',apk);
      writeFileSync('previous.json',JSON.stringify(old));
    }
    output('native',native);
    return;
  }
  assert.equal(action,'publish');
  const native=process.env.NATIVE==='true';
  const release=JSON.parse(readFileSync(native?'dist/web/version.json':'previous.json','utf8'));
  const data=encode(JSON.parse(readFileSync(catalogPath,'utf8')),assets.map(p=>readFileSync(p)));
  const sha256=hash(data);
  const notes=readFileSync('resources/notes.txt','utf8').trim();
  assert(notes.length<=1000 && notes.length>0);
  if(native || release.pack?.sha256!==sha256) {
    release.pack={code,minBuild:release.code,format:1,size:data.length,sha256,notes};
  } else if(release.pack.notes!==notes) {
    release.pack={...release.pack,notes};
  }
  release.engine=fingerprint();
  writeFileSync('dist/web/resources.bin',data);
  writeFileSync('dist/web/version.json',JSON.stringify(release,null,2));
  console.log('Android',release.code,'resource',release.pack.code,sha256);
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) await main(process.argv[2]);
