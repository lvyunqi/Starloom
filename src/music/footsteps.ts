import patrol from './patrol.ogg?url';

// Six stereo L/R pairs followed by a final L/R pair for settling the chassis.
const SLOT = .875;
const IMPACT = .255;
const LEAD = .18;
type Cue = { clip: number; lead: number };

export class StepTiming {
  private last = 0;
  private variants = [-1, -1];

  reset() { this.last = 0; }

  next(phase: number, rate: number): Cue | undefined {
    if (!rate) {
      if (!this.last) return;
      const clip = 12 + (1 - this.last % 2);
      this.reset();
      return { clip, lead: .11 };
    }
    // The knees straighten on alternate zero crossings of sin(phase).
    // Skip missed steps on a slow frame, never replay them as a burst.
    const step = Math.floor((phase + rate * LEAD) / Math.PI);
    if (step <= this.last) return;
    this.last = step;
    const foot = step % 2;
    const previous = this.variants[foot];
    const variant = previous < 0 ? Math.floor(Math.random() * 6)
      : (previous + 1 + Math.floor(Math.random() * 5)) % 6;
    this.variants[foot] = variant;
    return { clip: variant * 2 + foot, lead: Math.max(0, (step * Math.PI - phase) / rate) };
  }
}

export class Footsteps {
  private timing = new StepTiming();
  private buffer?: AudioBuffer;
  private loading = false;
  private retryAt = 0;
  private playing = new Set<AudioBufferSourceNode>();
  private lastImpact = -1;
  private lastImpactFoot = 0;

  constructor(private ctx: AudioContext, private output: GainNode) {}

  async prepare() {
    if (this.buffer || this.loading || this.ctx.currentTime < this.retryAt) return;
    this.loading = true;
    try {
      const res = await fetch(patrol, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) throw new Error(String(res.status));
      this.buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
    } catch {
      this.retryAt = this.ctx.currentTime + 12;
    } finally {
      this.loading = false;
    }
  }

  clear() {
    this.timing.reset();
    this.lastImpact = -1;
    for (const source of this.playing) {
      source.stop();
      source.disconnect();
    }
    this.playing.clear();
  }

  update(phase: number, rate: number) {
    if (!this.buffer) {
      if (rate) void this.prepare();
      return;
    }
    const cue = this.timing.next(phase, rate);
    if (!cue) return;
    const now = this.ctx.currentTime;
    const stopping = cue.clip >= 12;
    // Replace an anticipated strike on a quick release, or let a fresh hit ring.
    if (stopping && this.lastImpact > now + .04) {
      cue.clip = 12 + this.lastImpactFoot;
      this.clear();
    } else if (now + cue.lead - this.lastImpact < .19) return;

    const source = this.ctx.createBufferSource();
    source.buffer = this.buffer;
    const gain = this.ctx.createGain();
    const volume = stopping ? .48 : .62;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume, now + .008);
    source.connect(gain).connect(this.output);
    this.playing.add(source);
    source.onended = () => {
      this.playing.delete(source);
      source.disconnect();
      gain.disconnect();
    };
    const trim = IMPACT - cue.lead;
    source.start(now, cue.clip * SLOT + trim, SLOT - trim);
    this.lastImpact = now + cue.lead;
    this.lastImpactFoot = cue.clip % 2;
  }
}
