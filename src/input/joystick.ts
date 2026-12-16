// Virtual joystick for the third-person robot. Pointer Events, works with mouse + touch.
export interface JoyValue { x: number; y: number; active: boolean }

export class Joystick {
  value: JoyValue = { x: 0, y: 0, active: false };
  el: HTMLElement;
  private base: HTMLElement;
  private knob: HTMLElement;
  private pointerId: number | null = null;
  private cx = 0; private cy = 0; private radius = 46;
  private keys = new Set<string>();
  private bound: Array<[string, EventListener]> = [];

  constructor(root: HTMLElement) {
    this.el = root;
    this.base = root.querySelector('#joy-base') as HTMLElement;
    this.knob = root.querySelector('#joy-knob') as HTMLElement;
    const down = (e: PointerEvent) => this.down(e);
    const move = (e: PointerEvent) => this.move(e);
    const up = (e: PointerEvent) => this.up(e);
    root.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    window.addEventListener('keydown', (e) => { if (['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) { this.keys.add(e.code); this.syncKeys(); } }, { passive: true });
    window.addEventListener('keyup', (e) => { if (this.keys.delete(e.code)) this.syncKeys(); }, { passive: true });
    window.addEventListener('blur', () => { this.keys.clear(); this.syncKeys(); });
    this.bound.push(['pointerdown', down as EventListener]);
  }
  setVisible(v: boolean) { this.el.classList.toggle('hidden', !v); if (!v) this.reset(); }
  private reset() { this.pointerId = null; this.value.x = 0; this.value.y = 0; this.value.active = false; this.knob.style.transform = 'translate(-50%,-50%)'; }
  private syncKeys() {
    if (this.pointerId !== null) return;
    let x = 0, y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    this.value.x = x; this.value.y = y; this.value.active = l > 0;
    if (!this.value.active) this.knob.style.transform = 'translate(-50%,-50%)';
  }
  private down(e: PointerEvent) {
    if (this.pointerId !== null) return;
    e.preventDefault(); e.stopPropagation();
    this.pointerId = e.pointerId; this.value.active = true;
    const r = this.el.getBoundingClientRect(); this.cx = r.left + r.width / 2; this.cy = r.top + r.height / 2; this.radius = r.width * 0.36;
    try { this.el.setPointerCapture(e.pointerId); } catch { /* */ }
    this.move(e);
  }
  private move(e: PointerEvent) {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault(); e.stopPropagation();
    let dx = e.clientX - this.cx, dy = e.clientY - this.cy;
    const max = this.radius, l = Math.hypot(dx, dy); if (l > max) { dx = dx / l * max; dy = dy / l * max; }
    this.knob.style.transform = 'translate(calc(-50% + ' + dx.toFixed(1) + 'px), calc(-50% + ' + dy.toFixed(1) + 'px))';
    this.value.x = dx / max; this.value.y = -dy / max; this.value.active = true;
  }
  private up(e: PointerEvent) {
    if (e.pointerId !== this.pointerId) return;
    this.pointerId = null; this.reset(); this.syncKeys();
  }
}
