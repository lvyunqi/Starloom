import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { App } from '@capacitor/app';
import './updates.css';

const site='https://lvyunqi.github.io/Starloom/';
type Release={code:number;version:string;size:number;sha256:string;notes:string};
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

export function createUpdater(save:()=>Promise<void>) {
  const native=Capacitor.getPlatform()==='android';
  const panel=document.createElement('dialog');
  panel.id='updater';
  panel.setAttribute('aria-labelledby','update-title');
  panel.innerHTML=`<header><img src="icons/icon-192.png" alt=""><div>
    <h2 id="update-title" aria-live="polite"></h2><small></small></div></header>
    <p></p><section hidden><div><span></span><strong></strong></div>
    <progress aria-label="下载进度" max="100" value="0"></progress></section>
    <footer><button class="later">稍后</button><button class="primary"></button></footer>`;
  document.body.append(panel);
  const title=panel.querySelector('h2')!,meta=panel.querySelector('small')!;
  const note=panel.querySelector('p')!,meter=panel.querySelector('section')!;
  const progress=panel.querySelector('progress')!;
  const primary=panel.querySelector<HTMLButtonElement>('.primary')!;
  const later=panel.querySelector<HTMLButtonElement>('.later')!;
  let busy=false,downloading=false,serial=0;
  function show(label:string,description:string,button='',action?:()=>void) {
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
    if(downloading) void client.cancel();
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
    meter.hidden=false;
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
      if(id!==serial) return;
      if(current && Number(current.build)>=r.code){
        meta.textContent='星茧 '+current.version+' · '+current.build;
        if(!silent) show('已是最新版本','当前版本无需更新。');
        return;
      }
      meta.textContent=(current?current.version+' → ':'')+r.version+' · '+mb(r.size);
      show(native?'发现新版本':'星茧安卓版',r.notes.trim(),native?'下载并安装':'下载 APK',()=>{
        if(native) void download(r);
        else {
          const a=document.createElement('a');
          a.href=site+'starloom.apk?v='+r.sha256;
          a.download='starloom.apk';
          a.click();
        }
      });
    } catch {
      if(!silent&&id===serial) show('暂时无法检查更新','请检查网络连接，或稍后再试。','重试',()=>check());
    } finally {clearTimeout(timeout);}
  }
  return {check,close,get open(){return panel.open;}};
}
