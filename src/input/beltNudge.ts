// Capture on the persistent plan container. Its buttons can be redrawn while
// the finger crosses an obstacle and the confirm button changes state.
export function bindBeltNudge(plan:HTMLElement,send:(action:string,id?:string,value?:string)=>void) {
  let pointer:number|undefined,x=0,y=0,steps=0,axis:''|'x'|'y'='';
  plan.addEventListener('pointerdown',e=>{
    if(pointer!==undefined||e.button!==0||!(e.target as Element).closest('.belt-nudge'))return;
    plan.setPointerCapture(e.pointerId);
    pointer=e.pointerId;x=e.clientX;y=e.clientY;steps=0;axis='';
    plan.classList.add('nudging');
    send('nudge-start');
  });
  function move(e:PointerEvent){
    if(pointer!==e.pointerId)return;
    const dx=e.clientX-x,dy=e.clientY-y;
    if(!axis){
      if(Math.max(Math.abs(dx),Math.abs(dy))<11)return;
      axis=Math.abs(dy)>=Math.abs(dx)?'y':'x';
    }
    const d=axis==='x'?dx:dy;
    // 18 CSS pixels per detent, with a 4 px hysteresis on reversal.
    if(Math.abs(d-steps*18)<11)return;
    steps=Math.round(d/18);
    send('nudge-step',axis,String(steps));
  }
  plan.addEventListener('pointermove',move);
  function end(e:PointerEvent) {
    if(pointer!==e.pointerId)return;
    if(e.type==='pointerup')move(e);
    pointer=undefined;
    plan.classList.remove('nudging');
    send('nudge-end',e.type==='pointerup'?'keep':'cancel');
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'] as const)plan.addEventListener(event,end);
}
