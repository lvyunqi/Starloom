// Pointer Event gesture recognizer for the canvas: tap, one-finger orbit drag, pinch zoom, paint drag, wheel, hover.
export interface GestureHandlers {
  onTap(x: number, y: number): void;
  onOrbit(dx: number, dy: number): void;
  onPinch(factor: number): void;
  onPaintStart(x: number, y: number): void;
  onPaintMove(x: number, y: number): void;
  onPaintEnd(): void;
  onWheel(deltaY: number): void;
  onHover(x: number, y: number): void;
  onHoverEnd(): void;
  isPaintMode(): boolean;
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
  private pinchDist = 0;
  private bound: Record<string, (e: any) => void> = {};

  constructor(el: HTMLElement, handlers: GestureHandlers) {
    this.el = el; this.h = handlers;
    el.style.touchAction = 'none';
    this.bind('pointerdown', (e: PointerEvent) => this.down(e));
    this.bind('pointermove', (e: PointerEvent) => this.move(e));
    this.bind('pointerup', (e: PointerEvent) => this.up(e));
    this.bind('pointercancel', (e: PointerEvent) => this.cancel(e));
    this.bind('wheel', (e: WheelEvent) => { e.preventDefault(); this.h.onWheel(e.deltaY); }, { passive: false } as any);
    this.bind('pointerleave', () => { if (this.pts.size === 0) this.h.onHoverEnd(); });
    this.bind('contextmenu', (e: Event) => e.preventDefault());
  }
  private bind(type: string, fn: (e: any) => void, opts?: any) { this.bound[type] = fn; this.el.addEventListener(type, fn, opts); }
  destroy() { for (const k in this.bound) this.el.removeEventListener(k, this.bound[k]); }

  private local(e: PointerEvent): Pt { const r = this.el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }

  private down(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try { this.el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p = this.local(e);
    this.pts.set(e.pointerId, p);
    this.last = p;
    if (this.pts.size === 1) {
      this.start = p; this.startTime = performance.now(); this.moved = 0;
      if (this.h.isPaintMode()) { this.painting = true; this.h.onPaintStart(p.x, p.y); }
    } else if (this.pts.size === 2) {
      // second finger: cancel painting, start pinch
      if (this.painting) { this.painting = false; this.h.onPaintEnd(); }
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
    this.moved += Math.abs(dx) + Math.abs(dy);
    if (this.painting) { this.h.onPaintMove(p.x, p.y); }
    else if (!this.h.isPaintMode() || this.pts.size === 1) {
      // In build mode (non-belt) a one-finger drag also orbits the camera.
      if (this.moved > 6) this.h.onOrbit(dx, dy);
    }
  }

  private finish(e: PointerEvent, cancelled: boolean) {
    const p = this.pts.get(e.pointerId);
    if (!p) return;
    this.pts.delete(e.pointerId);
    try { this.el.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (this.pts.size === 0) {
      if (this.painting) { this.painting = false; this.h.onPaintEnd(); return; }
      if (!cancelled && this.start && performance.now() - this.startTime < 420 && this.moved < 10) this.h.onTap(p.x, p.y);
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
