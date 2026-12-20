// Pointer Event gesture recognizer for the canvas: tap, one-finger orbit drag, pinch zoom, paint drag, wheel, hover.
export interface GestureHandlers {
  onLongPress?(x:number,y:number):boolean;
  onTap(x: number, y: number): void;
  onOrbit(dx: number, dy: number): void;
  onPinch(factor: number): void;
  onPaintHold?(x:number,y:number):boolean;
  onPaintStart(x: number, y: number): void;
  onPaintMove(x: number, y: number): void;
  onPaintEnd(cancelled:boolean,tap?:{x:number;y:number}): void;
  onMoveStart(x:number,y:number): boolean;
  onMove(x:number,y:number): void;
  onMoveEnd(cancelled:boolean): void;
  onWheel(deltaY: number): void;
  onHover(x: number, y: number): void;
  onHoverEnd(): void;
  isPaintMode(): boolean;
  isMoveTarget(x:number,y:number): boolean;
  startBox(x:number,y:number):boolean;
  moveBox(x:number,y:number):void;
  endBox(cancel:boolean):void;
}

interface Pt { x: number; y: number }

export class Gestures {
  private h: GestureHandlers;
  private el: HTMLElement;
  private pts = new Map<number, Pt>();
  private last: Pt | null = null;
  private start: Pt | null = null;
  private startTime = 0;
  private moved = 0;
  private painting = false;
  private moveCandidate = false;
  private movingSelection = false;

  private holdTimer?:number;
  private held=false;
  private clearHold(){window.clearTimeout(this.holdTimer);this.holdTimer=undefined;}
  private boxing = false;
  private pinchDist = 0;
  private bound: Record<string, (e: any) => void> = {};

  constructor(el: HTMLElement, handlers: GestureHandlers) {
    this.el = el; this.h = handlers;
    el.style.touchAction = 'none';
    this.bind('pointerdown', (e: PointerEvent) => this.down(e));
    this.bind('pointermove', (e: PointerEvent) => this.move(e));
    this.bind('pointerup', (e: PointerEvent) => this.up(e));
    this.bind('pointercancel', (e: PointerEvent) => this.cancel(e));
    this.bind('lostpointercapture', (e: PointerEvent) => this.cancel(e));
    window.addEventListener('blur', this.blur);
    this.bind('wheel', (e: WheelEvent) => { e.preventDefault(); this.h.onWheel(e.deltaY); }, { passive: false });
    this.bind('pointerleave', () => { if (this.pts.size === 0) this.h.onHoverEnd(); });
    this.bind('contextmenu', (e: Event) => e.preventDefault());
  }
  private blur=()=>{
      this.clearHold();

      if (this.boxing) this.h.endBox(true);
      if (this.painting) this.h.onPaintEnd(true);
      if (this.movingSelection) this.h.onMoveEnd(true);
      this.painting=this.boxing=this.movingSelection=this.moveCandidate=false;
      this.pts.clear();
  };
  private bind(type: string, fn: (e: any) => void, opts?: any) { this.bound[type] = fn; this.el.addEventListener(type, fn, opts); }
  destroy() { this.clearHold();window.removeEventListener('blur',this.blur);for (const k in this.bound) this.el.removeEventListener(k, this.bound[k]); }

  private local(e: PointerEvent): Pt { const r = this.el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  private down(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try { this.el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p = this.local(e);
    this.pts.set(e.pointerId, p);
    this.last = p;
    if (this.pts.size === 1) {
      this.held=false; this.start = p; this.startTime = e.timeStamp; this.moved = 0;
      if (this.h.isPaintMode()) {
        this.painting = true;
        this.h.onPaintStart(p.x, p.y);
        if(this.h.onPaintHold)this.holdTimer=window.setTimeout(()=>{
          if(!this.painting||this.pts.size!==1||this.moved>7)return;
          if(this.h.onPaintHold!(p.x,p.y)){
            this.painting=false;
            this.held=true;
          }
        },430);
      } else {
        // A held selection belongs to the move gesture, even on a slow frame.
        this.moveCandidate=this.h.isMoveTarget(p.x,p.y);
        if(this.moveCandidate) return;
        this.boxing=this.h.startBox(p.x,p.y);
        if(!this.boxing&&this.h.onLongPress)this.holdTimer=window.setTimeout(()=>{
          if(this.pts.size!==1||this.moved>7)return;
          this.held=this.h.onLongPress!(p.x,p.y);
          this.moveCandidate=this.held;
        },430);
      }
    } else if (this.pts.size === 2) {

      this.clearHold();
      if(this.boxing) { this.h.endBox(true); this.boxing=false; }
      this.moveCandidate=false;
      if(this.movingSelection) {this.movingSelection=false;this.h.onMoveEnd(true);}
      // second finger: cancel painting, start pinch
      if (this.painting) { this.painting = false; this.h.onPaintEnd(true); }
      const [a, b] = [...this.pts.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
  }

  private move(e: PointerEvent) {
    const p = this.local(e);
    if (!this.pts.has(e.pointerId)) {
      // hover (mouse without button)
      if (e.pointerType === 'mouse') this.h.onHover(p.x, p.y);
      return;
    }
    const prev = this.last ?? p;
    this.pts.set(e.pointerId, p);
    if (this.pts.size >= 2) {
      const [a, b] = [...this.pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchDist > 0 && d > 0) { const f = d / this.pinchDist; if (Math.abs(f - 1) > 0.001) this.h.onPinch(f); }
      this.pinchDist = d;
      return;
    }
    const dx = p.x - prev.x, dy = p.y - prev.y;
    this.last = p;
    if(this.boxing) { this.h.moveBox(p.x,p.y); return; }
    if(this.start) this.moved=Math.max(this.moved,Math.hypot(p.x-this.start.x,p.y-this.start.y));
    if(this.moved>7)this.clearHold();
    this.tryMoveSelection();
    if(this.movingSelection) {this.h.onMove(p.x,p.y);return;}
    if (this.painting) {
      // Browsers may coalesce an entire corner into a single move on slow frames.
      const samples=e.getCoalescedEvents?.() ?? [];
      for(const sample of samples) {
        if(sample.clientX===e.clientX && sample.clientY===e.clientY) continue;
        const v=this.local(sample);
        this.h.onPaintMove(v.x,v.y);
      }
      this.h.onPaintMove(p.x, p.y);
    }
    else {
      // In build mode (non-belt) a one-finger drag also orbits the camera.
      if (this.moved > 7) this.h.onOrbit(dx, dy);
    }
  }

  private tryMoveSelection() {
    if(!this.moveCandidate || this.moved<=7 || !this.start) return;
    this.moveCandidate=false;
    this.movingSelection=this.h.onMoveStart(this.start.x,this.start.y);
  }

  private finish(e: PointerEvent, cancelled: boolean) {
    const p = this.pts.get(e.pointerId);
    if (!p) return;

    this.clearHold();
    // A flick can reach pointerup without an intermediate pointermove.
    if(!cancelled && this.pts.size===1 && this.start) {
      const up=this.local(e);
      this.moved=Math.max(this.moved,Math.hypot(up.x-this.start.x,up.y-this.start.y));
      this.tryMoveSelection();
    }
    this.moveCandidate=false;
    if(!cancelled && (this.painting || this.boxing || this.movingSelection)) {
      const up=this.local(e);
      if(this.boxing) this.h.moveBox(up.x,up.y);
      else if(this.movingSelection) this.h.onMove(up.x,up.y);
      else if(up.x!==p.x || up.y!==p.y) this.h.onPaintMove(up.x,up.y);
    }
    this.pts.delete(e.pointerId);
    try { this.el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (this.pts.size === 0) {
      if(this.movingSelection) {this.movingSelection=false;this.h.onMoveEnd(cancelled);this.last=null;this.start=null;this.pinchDist=0;return;}
      if(this.boxing) {this.boxing=false; this.h.endBox(cancelled); return;}
      if (this.painting) { this.painting = false; this.h.onPaintEnd(cancelled,
        !cancelled && this.start && this.moved<=7 && e.timeStamp-this.startTime<460?this.start:undefined); return; }
      if (!this.held && !cancelled && this.start && e.timeStamp - this.startTime < 460 && this.moved <= 7) this.h.onTap(this.start.x, this.start.y);
      this.last = null; this.start = null; this.pinchDist = 0;
    } else if (this.pts.size === 1) {
      // one finger lifted from a pinch: re-anchor the remaining pointer
      this.last = [...this.pts.values()][0];
      this.pinchDist = 0;
      this.moved = 999; // do not treat as tap
    }
  }
  private up(e: PointerEvent) { this.finish(e, false); }
  private cancel(e: PointerEvent) { this.finish(e, true); }
}
