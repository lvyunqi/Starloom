// Touch joystick that follows the finger: the base spawns under the touch point and stays put while sliding.
// Also supports WASD / arrow keys and a Shift "boost" modifier.
export interface JoyValue { x: number; y: number; active: boolean }

export class Joystick {
  value: JoyValue = { x: 0, y: 0, active: false };
  /** true while Shift (or the boost button in the UI) is held */
  boostHeld = false;
  zone: HTMLElement;
  base: HTMLElement;
  knob: HTMLElement;
  private pointerId: number | null = null;
  private cx = 0; private cy = 0;
  private radius = 52;
  private keys = new Set<string>();
  private restLeft = 0; private restTop = 0;

  constructor(zone: HTMLElement, base: HTMLElement, knob: HTMLElement) {
    this.zone = zone; this.base = base; this.knob = knob;
    this.radius = Math.max(38, Math.min(base.offsetWidth, base.offsetHeight) * 0.36 || 52);
    const down = (e: PointerEvent) => this.down(e);
    const move = (e: PointerEvent) => this.move(e);
    const up = (e: PointerEvent) => this.up(e);
    zone.addEventListener('pointerdown', down);
    zone.addEventListener('pointermove', move);
    zone.addEventListener('pointerup', up);
    zone.addEventListener('pointercancel', up);
    zone.addEventListener('lostpointercapture', up);
    window.addEventListener('keydown', (e) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.boostHeld = true;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) { this.keys.add(e.code); this.syncKeys(); }
    }, { passive: true });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') this.boostHeld = false;
      if (this.keys.delete(e.code)) this.syncKeys();
    }, { passive: true });
    const cancel = () => { this.keys.clear(); this.reset(); this.boostHeld = false; };
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
    this.park();
  }

  setVisible(v: boolean) { this.zone.classList.toggle('hidden', !v); if (!v) this.reset(); }
  /** Put the base back at its resting corner and hide the ring. */
  private park() {
    const r = this.zone.getBoundingClientRect();
    const b = this.base.getBoundingClientRect();
    const pad = 14;
    this.restLeft = pad;
    this.restTop = Math.max(pad, r.height - b.height - pad);
    this.base.style.left = this.restLeft + 'px';
    this.base.style.top = this.restTop + 'px';
    this.base.classList.add('idle');
  }
  private reset() {
    const owner = this.pointerId;
    this.pointerId = null; this.value.x = 0; this.value.y = 0; this.value.active = false;
    this.zone.classList.remove('held');
    if (owner !== null && this.zone.hasPointerCapture(owner)) this.zone.releasePointerCapture(owner);
    this.knob.style.transform = 'translate(-50%,-50%)';
    this.park();
  }
  private syncKeys() {
    if (this.pointerId !== null) return;
    let x = 0, y = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    this.value.x = x; this.value.y = y; this.value.active = l > 0;
    if (this.value.active) { this.base.classList.remove('idle'); this.knob.style.transform = 'translate(calc(-50% + ' + (x * this.radius).toFixed(1) + 'px), calc(-50% + ' + (-y * this.radius).toFixed(1) + 'px))'; }
    else { this.knob.style.transform = 'translate(-50%,-50%)'; this.base.classList.add('idle'); }
  }
  private down(e: PointerEvent) {
    if (e.pointerId !== undefined && e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    if (this.pointerId !== null) return;
    e.preventDefault(); e.stopPropagation();
    this.pointerId = e.pointerId; this.value.active = true;
    this.zone.classList.toggle('compact', !!this.zone.closest('.planning'));
    const r = this.zone.getBoundingClientRect();
    const b = this.base.getBoundingClientRect();
    const w = b.width || 120, h = b.height || 120;
    // spawn the ring under the finger, clamped inside the touch zone
    let left = e.clientX - r.left - w / 2;
    let top = e.clientY - r.top - h / 2;
    left = Math.max(6, Math.min(r.width - w - 6, left));
    top = Math.max(6, Math.min(r.height - h - 6, top));
    this.base.style.left = left + 'px';
    this.base.style.top = top + 'px';
    this.base.classList.remove('idle');
    this.cx = r.left + left + w / 2;
    this.cy = r.top + top + h / 2;
    this.radius = Math.max(38, Math.min(w, h) * 0.36);
    // Capture one pointer first, then let every other contact hit the canvas underneath.
    try { this.zone.setPointerCapture(e.pointerId); } catch { this.reset(); return; }
    this.zone.classList.add('held');
    this.move(e);
  }
  private move(e: PointerEvent) {
    if (e.pointerId !== this.pointerId) return;
    e.preventDefault(); e.stopPropagation();
    // the base never moves while dragging — only the knob inside it
    let dx = e.clientX - this.cx, dy = e.clientY - this.cy;
    const l = Math.hypot(dx, dy);
    if (l > this.radius) { dx = dx / l * this.radius; dy = dy / l * this.radius; }
    this.knob.style.transform = 'translate(calc(-50% + ' + dx.toFixed(1) + 'px), calc(-50% + ' + dy.toFixed(1) + 'px))';
    this.value.x = dx / this.radius; this.value.y = -dy / this.radius; this.value.active = true;
  }
  private up(e: PointerEvent) {
    if (e.pointerId !== this.pointerId) return;
    this.reset();
    this.syncKeys();
  }
}
