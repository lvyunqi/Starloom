import { BAG,BOX,STACK,bag,bins,used } from '../game/inventory';
import type { GameState, StorageTile } from '../game/types';

type Stack={item:string;layer:number;offset:number;total:number};
type Draw=(inv:Record<string,number|undefined>,capacity:number,action:string,suffix:string)=>string;

export class StoragePanel {
  private selection?:Stack;
  private amount=0;
  private split=false;
  private timer=0;
  private pointer?:{id:number;x:number;y:number;start:number;drag:boolean;button:HTMLElement};
  private box?:StorageTile;
  private pane?:HTMLElement;
  constructor(private send:(action:string,id?:string,value?:string)=>void,private haptic:()=>void) {}
  reset() {
    this.cancel();
    this.selection=undefined;
    this.split=false;
    this.pane=undefined;
  }
  update(pane:HTMLElement,s:GameState,t:StorageTile,draw:Draw,level=0) {
    const opening=this.pane!==pane || this.box!==t;
    if(opening) {
      this.reset();
      this.pane=pane;
      this.box=t;
      pane.innerHTML=`<div class="split-tools" hidden>
        <strong></strong><div class="split-track"><input type="range" min="1" aria-label="移出数量">
        <button class="half" title="平分" aria-label="平分">½</button></div><output></output>
        <button class="btn primary" data-transfer></button><button class="btn" data-clear aria-label="取消拆分">×</button>
        </div><div class="stock-pair"><section data-side="box"></section><section data-side="bag"></section></div>`;
      pane.oncontextmenu=e=>e.preventDefault();
      pane.onpointerdown=e=>this.down(e);
      pane.onpointermove=e=>this.move(e);
      pane.onpointerup=e=>this.up(e);
      pane.onpointercancel=()=>this.cancel();
      pane.onlostpointercapture=e=>{if(this.pointer?.id===e.pointerId) this.cancel();};
      pane.querySelector<HTMLInputElement>('input')!.oninput=e=>{
        this.amount=Number((e.target as HTMLInputElement).value);this.paint();
      };
      pane.querySelector<HTMLButtonElement>('.half')!.onclick=()=>{
        if(this.selection) this.amount=Math.ceil(this.selection.total/2);
        this.paint();
      };
      pane.querySelector<HTMLButtonElement>('[data-clear]')!.onclick=()=>this.clear();
      pane.querySelector<HTMLButtonElement>('[data-transfer]')!.onclick=()=>this.commit();
    }
    if(this.pointer) return;
    const stack=this.selection;
    if(stack) {
      const inv:Record<string,number|undefined>=stack.layer<0?s.inv:bins(t)[stack.layer];
      const remaining=Math.max(0,(inv?.[stack.item]??0)-stack.offset);
      if(!remaining) this.clear();
      else {stack.total=Math.min(STACK,remaining);this.amount=Math.min(this.amount,stack.total);}
    }
    const stocks=bins(t),inventory=bag(s);
    const sig=JSON.stringify([stocks,inventory]);
    if(pane.dataset.sig!==sig) {
      pane.dataset.sig=sig;
      pane.querySelector('[data-side=box]')!.innerHTML=stocks.map((bin,i)=>
        '<div class="bay">储存箱 '+(i+1)+' 层 <small>'+used(bin)+' / '+BOX+'</small></div><div data-layer="'+i+'">'+draw(bin,BOX,'withdraw',':'+i)+'</div>').join('');
      pane.querySelector('[data-side=bag]')!.innerHTML='<div class="bay">背包 <small>'+used(inventory)+' / '+BAG+'</small></div>'+draw(inventory,BAG,'store',':-1');
      this.paint();
      if(opening&&level>0){
        const list=pane.querySelector<HTMLElement>('[data-side=box]')!;
        const bay=list.querySelectorAll<HTMLElement>('.bay')[level];
        if(bay)list.scrollTop=bay.getBoundingClientRect().top-list.getBoundingClientRect().top;
      }
    } else if(stack) this.paint();
  }
  private paint() {
    const pane=this.pane!,s=this.selection;
    const tools=pane.querySelector<HTMLElement>('.split-tools')!;
    tools.hidden=!s;
    for(const b of pane.querySelectorAll<HTMLElement>('[data-stack]')) b.classList.toggle('chosen',!!s && b.dataset.stack===s.item+':'+s.layer+':'+s.offset);
    if(!s) return;
    const input=tools.querySelector('input')!;
    input.max=String(s.total);input.value=String(this.amount);
    tools.querySelector('strong')!.textContent=String(this.amount);
    tools.querySelector('output')!.textContent=String(s.total);
    tools.querySelector('[data-transfer]')!.textContent=s.layer<0?'存入':'取出';
    tools.classList.toggle('splitting',this.split);
  }
  private clear() {this.selection=undefined;this.split=false;this.paint();}
  private commit(to?:number) {
    const s=this.selection;
    if(!s) return;
    const layer=s.layer<0?to:s.layer;
    const amount=this.amount;
    this.clear();
    this.send(s.layer<0?'store':'withdraw',s.item+':'+(layer??'')+':'+s.offset,String(amount));
  }
  private down(e:PointerEvent) {
    if(this.pointer || e.button!==0) return;
    const button=(e.target as Element).closest<HTMLElement>('[data-stack]');
    if(!button) return;
    e.preventDefault();
    const [item,l,o]=button.dataset.stack!.split(':');
    const total=Number(button.querySelector('b')!.textContent);
    const same=this.selection && this.selection.item===item && this.selection.layer===Number(l) && this.selection.offset===Number(o);
    if(!same) {
      this.selection={item,layer:Number(l),offset:Number(o),total};
      this.amount=total;this.split=false;
    }
    this.pointer={id:e.pointerId,x:e.clientX,y:e.clientY,start:e.timeStamp,drag:false,button};
    this.pane!.setPointerCapture(e.pointerId);
    this.timer=window.setTimeout(()=>{
      if(!this.pointer) return;
      this.split=true;this.paint();this.haptic();
    },400);
  }
  private move(e:PointerEvent) {
    const p=this.pointer;
    if(!p || p.id!==e.pointerId) return;
    if(!p.drag && Math.hypot(e.clientX-p.x,e.clientY-p.y)<8) return;
    clearTimeout(this.timer);
    p.drag=true;
    let ghost=this.pane!.querySelector<HTMLElement>('.drag-stock');
    if(!ghost) {
      ghost=document.createElement('div');ghost.className='slot drag-stock';
      ghost.innerHTML=p.button.innerHTML;
      this.pane!.append(ghost);
    }
    ghost.querySelector('b')!.textContent=String(this.amount);
    ghost.style.left=e.clientX+'px';ghost.style.top=e.clientY+'px';
    const over=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-side]');
    for(const el of this.pane!.querySelectorAll<HTMLElement>('[data-side]')) el.classList.toggle('drop',el===over && el.dataset.side===(this.selection!.layer<0?'box':'bag'));
  }
  private up(e:PointerEvent) {
    const p=this.pointer;
    if(!p || p.id!==e.pointerId) return;
    const target=document.elementFromPoint(e.clientX,e.clientY);
    const side=target?.closest<HTMLElement>('[data-side]')?.dataset.side;
    const layer=target?.closest<HTMLElement>('[data-layer]')?.dataset.layer;
    if(!p.drag && e.timeStamp-p.start>=400) this.split=true;
    this.cancel();
    if(p.drag && side===(this.selection!.layer<0?'box':'bag')) this.commit(layer===undefined?undefined:Number(layer));
    else this.paint();
  }
  private cancel() {
    clearTimeout(this.timer);this.pointer=undefined;
    this.pane?.querySelector('.drag-stock')?.remove();
    this.pane?.querySelector('.drop')?.classList.remove('drop');
  }
}
