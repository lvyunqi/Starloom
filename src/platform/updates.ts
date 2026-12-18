import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';
import './updates.css';

import {site,compatible,parsePack,downloadPack,loadResources,localPack,type Pack} from './resources';
type Release={code:number;version:string;size:number;sha256:string;notes:string;pack?:Pack};
const mb=(n:number)=>(n/1048576).toFixed(2)+' MB';
const client=registerPlugin<{
  download(data:Release):Promise<void>;
  cancel():Promise<void>;
  install():Promise<void>;
  addListener(name:'progress',fn:(e:{bytes:number})=>void):Promise<PluginListenerHandle>;
}>('StarloomUpdate');

export function parseRelease(r:Release) {
  if(!r || !Number.isSafeInteger(r.code)||r.code<1||r.code>2147483647 ||
     typeof r.version!=='string'||!/^\d+(\.\d+){1,3}$/.test(r.version)||
     !Number.isInteger(r.size)||r.size<1||r.size>104857600||
     typeof r.sha256!=='string'||!/^[a-f0-9]{64}$/.test(r.sha256)||
     typeof r.notes!=='string'||r.notes.length>2000) throw new Error('版本信息无效');
  return r;
}

export async function prepareResources() {
  if(Capacitor.getPlatform()!=='android') return 0;
  try {return await loadResources(Number((await App.getInfo()).build));}
  catch {return 0;}
}

export function availableUpdates(build:number,active:number,apk:number,pack:Pack|undefined,skipApk=0,skipPack=0) {
  return {
    apk:apk>build && apk!==skipApk,
    pack:pack && compatible(pack,build) && pack.code>Math.max(build,active) && pack.code!==skipPack ? pack:undefined,
  };
}

export function createUpdater(save:()=>Promise<void>,resourceCode:number,canPrompt:()=>boolean) {
  const native=Capacitor.getPlatform()==='android';
  const panel=document.createElement('dialog');
  panel.id='updater';
  panel.setAttribute('aria-labelledby','update-title');
  panel.innerHTML=`<header><img src="icons/icon-192.png" alt=""><div>
    <h2 id="update-title" aria-live="polite"></h2><small></small></div></header>
    <p></p><section hidden><div><span></span><strong></strong></div>
    <progress aria-label="下载进度" max="100" value="0"></progress></section>
    <footer><button class="skip" hidden>跳过此版</button><button class="later">稍后</button><button class="primary"></button></footer>`;
  document.body.append(panel);
  const title=panel.querySelector('h2')!,meta=panel.querySelector('small')!;
  const note=panel.querySelector('p')!,meter=panel.querySelector('section')!;
  const progress=panel.querySelector('progress')!;
  const primary=panel.querySelector<HTMLButtonElement>('.primary')!;
  const later=panel.querySelector<HTMLButtonElement>('.later')!;
  const skip=panel.querySelector<HTMLButtonElement>('.skip')!;
  let transfer:AbortController|undefined;
  let ready=resourceCode;
  function skipped(kind:string) {
    try {return Number(localStorage.getItem('starloom.skip.'+kind));} catch {return 0;}
  }
  function skippable(kind:string,code:number,next?:()=>void) {
    skip.hidden=false;
    skip.onclick=()=>{
      try {localStorage.setItem('starloom.skip.'+kind,String(code));} catch { /* storage unavailable */ }
      if(next) next(); else close();
    };
  }
  let busy=false,downloading=false,serial=0;
  function show(label:string,description:string,button='',action?:()=>void) {
    meter.hidden=!downloading;
    skip.hidden=true;
    title.textContent=label;
    note.textContent=description;
    primary.textContent=button;
    primary.hidden=!action;
    primary.onclick=action??null;
    later.textContent=downloading?'取消下载':action?'稍后':'关闭';
    if(!panel.open) panel.showModal();
  }
  function close(){
    if(busy) return;
    serial++;
    if(transfer) transfer.abort();
    else if(downloading) void client.cancel();
    panel.close();
  }
  panel.oncancel=e=>{e.preventDefault();close();};
  later.onclick=close;
  async function install(){
    if(busy) return;
    busy=true;
    later.disabled=true;
    show('准备安装','首次更新需要允许星茧安装应用，授权后将自动继续。');
    try {
      await save();
      await client.install();
      show('安装包已就绪','请在系统安装界面确认更新。','再次安装',install);
    } catch(e) {
      const missing=(e as {code?:string}).code==='MISSING';
      show('暂未安装',e instanceof Error?e.message:'请检查安装权限',missing?'重新检查':'继续安装',missing?()=>check():install);
    } finally {busy=false;later.disabled=false;}
  }
  async function download(r:Release){
    if(downloading) return;
    const id=serial;
    downloading=true;
    show('正在下载','校验通过后将自动打开系统安装界面。');
    const paint=({bytes}:{bytes:number})=>{
      if(id!==serial) return;
      progress.value=Math.floor(bytes/r.size*100);
      meter.querySelector('span')!.textContent=mb(bytes)+' / '+mb(r.size);
      meter.querySelector('strong')!.textContent=progress.value+'%';
      if(bytes===r.size) title.textContent='正在校验安装包';
    };
    paint({bytes:0});
    let listener:PluginListenerHandle|undefined;
    try {
      listener=await client.addListener('progress',paint);
      if(id!==serial) return;
      await client.download(r);
    } catch(e) {
      downloading=false;
      if(id===serial) show('更新中断',e instanceof Error?e.message:'网络连接失败','重新检查',()=>check());
      return;
    } finally {
      downloading=false;
      if(listener) void listener.remove();
    }
    if(id===serial) {
      paint({bytes:r.size});
      await install();
    }
  }
  async function updatePack(p:Pack,build:number) {
    if(downloading||busy) return;
    const id=serial,controller=transfer=new AbortController();
    downloading=true;
    const timeout=setTimeout(()=>controller.abort(),90000);
    show('正在下载资源','下载完成后将在下次启动时生效。');
    function paint(bytes:number){
      if(serial!==id) return;
      progress.value=Math.floor(bytes/p.size*100);
      meter.querySelector('span')!.textContent=mb(bytes)+' / '+mb(p.size);
      meter.querySelector('strong')!.textContent=progress.value+'%';
      if(bytes===p.size) title.textContent='正在校验资源';
    }
    paint(0);
    try {
      const stored=await downloadPack(p,build,controller.signal,paint);
      if(serial!==id || controller.signal.aborted) throw Error();
      busy=true;
      downloading=false;
      later.disabled=true;
      await localPack(stored);
      ready=p.code;
      show('资源已就绪','下次启动时使用新资源，当前游戏可以继续。');
    } catch {
      downloading=false;
      if(serial===id) show('资源未更新','原有资源仍可使用。请检查网络与存储空间。','重试',()=>updatePack(p,build));
    } finally {
      clearTimeout(timeout);
      busy=downloading=later.disabled=false;
      transfer=undefined;
    }
  }
  async function check(silent=false){
    if(downloading||busy||silent&&!native) return;
    const id=++serial;
    meta.textContent='星茧 · Android';
    meter.hidden=true;
    if(!silent) show('正在检查版本','正在连接更新站点…');
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    try {
      const current=native?await App.getInfo():null;
      const response=await fetch(site+'version.json?t='+Date.now(),{signal:controller.signal,cache:'no-store',redirect:'error'});
      if(!response.ok) throw new Error();
      const r=parseRelease(await response.json());
      if(id!==serial || silent&&!canPrompt()) return;
      const build=Number(current?.build??0);
      let pack:Pack|undefined;
      if(current&&r.pack) {
        try {pack=parsePack(r.pack);} catch { /* An invalid pack must not block an APK upgrade. */ }
      }
      const choice=availableUpdates(build,ready,r.code,pack,silent?skipped('apk'):0,silent?skipped('pack'):0);
      const offerPack=choice.pack?()=>{
        const p=choice.pack!;
        meta.textContent='资源 R'+Math.max(build,resourceCode)+' → R'+p.code+' · '+mb(p.size);
        show('可更新游戏资源',p.notes.trim(),'下载资源',()=>updatePack(p,build));
        skippable('pack',p.code);
      }:undefined;
      if(current && !choice.apk){
        if(offerPack) return offerPack();
        meta.textContent='星茧 '+current.version+' · '+build+'　资源 R'+Math.max(build,resourceCode);
        if(!silent) {
          if(ready>resourceCode) show('资源已就绪','资源 R'+ready+' 将在下次启动时生效。');
          else if(r.pack&&!pack) show('资源信息无效','保留当前资源，可继续游戏。');
          else if(pack&&!compatible(pack,build)) show('资源需要新版客户端','可继续使用当前资源。');
          else show('已是最新版本','当前版本无需更新。');
        }
        return;
      }
      meta.textContent=(current?current.version+' → ':'')+r.version+' · '+mb(r.size);
      show(native?'可更新客户端':'星茧安卓版',r.notes.trim(),native?'下载并安装':'下载 APK',()=>{
        if(native) void download(r);
        else {
          const a=document.createElement('a');
          a.href=site+'starloom.apk?v='+r.sha256;
          a.download='starloom.apk';
          a.click();
        }
      });
      if(current) skippable('apk',r.code,offerPack);
    } catch {
      if(!silent&&id===serial) show('暂时无法检查更新','请检查网络连接，或稍后再试。','重试',()=>check());
    } finally {clearTimeout(timeout);}
  }
  return {check,close,get open(){return panel.open;}};
}
