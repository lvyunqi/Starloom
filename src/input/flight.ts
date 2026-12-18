/** Each held control owns its contact independently of the movement stick. */
export class FlightControls {
  private contacts = new Map<number, HTMLElement>();
  private keys = new Set<string>();
  private buttons: HTMLElement[];
  private held(name:string) {
    return this.keys.has(name) || [...this.contacts.values()].some(b=>b.dataset.hold===name);
  }
  get lift() { return Number(this.held('rise')) - Number(this.held('sink')); }
  get boosting() { return this.held('boost'); }

  constructor(root: HTMLElement) {
    this.buttons = [...root.querySelectorAll<HTMLElement>('#actions [data-hold]')];
    for (const button of this.buttons) {
      button.addEventListener('pointerdown', e => {
        if(e.button!==0) return;
        e.preventDefault();
        button.setPointerCapture(e.pointerId);
        this.contacts.set(e.pointerId,button);
        this.paint();
      });
      const release = (e:PointerEvent) => {
        if(this.contacts.delete(e.pointerId)) this.paint();
      };
      button.addEventListener('pointerup',release);
      button.addEventListener('pointercancel',release);
      button.addEventListener('lostpointercapture',release);
      button.addEventListener('contextmenu',e=>e.preventDefault());
    }
    const key = (e:KeyboardEvent) => {
      const name = e.code==='KeyR'?'rise':e.code==='KeyC'?'sink':'';
      if (!name || e.repeat) return;
      if(e.type==='keyup') this.keys.delete(name);
      else if(root.classList.contains('airborne') && !root.classList.contains('planning')
          && !(e.target as Element)?.closest('input,textarea,select')) this.keys.add(name);
      this.paint();
    };
    window.addEventListener('keydown',key);
    window.addEventListener('keyup',key);
    window.addEventListener('blur',()=>this.reset());
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this.reset();});
  }
  private paint() {
    for(const b of this.buttons) b.classList.toggle('held',this.held(b.dataset.hold!));
  }
  reset() {
    if(!this.contacts.size && !this.keys.size)return;
    this.keys.clear();
    for(const [id,b] of this.contacts) if(b.hasPointerCapture(id)) b.releasePointerCapture(id);
    this.contacts.clear();
    this.paint();
  }
}
