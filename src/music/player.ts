import { Effects, type Cue } from './effects';
import { SETTINGS_KEY, type StorageAdapter } from '../platform/storage';
import { Score, barSeconds, fadeCurve, type Scene, type Track } from './score';
import { Footsteps } from './footsteps';
import dawn from './dawn.ogg?url';
import loom from './loom.ogg?url';
import sails from './sails.ogg?url';
import drift from './drift.ogg?url';

const urls = { dawn, loom, sails, drift };
const titles = { dawn: '启明晨线', loom: '轨道织机', sails: '百帆点星', drift: '霜冥以外' };
const fadeIn = fadeCurve(true), fadeOut = fadeCurve(false);

interface Channel {
  audio: HTMLAudioElement;
  gain: GainNode;
}
interface Voice extends Channel { track: Track; blob: Blob }

function release(v: Channel) {
  v.audio.pause();
  v.gain.gain.cancelScheduledValues(0);
  v.gain.gain.value = 0;
  URL.revokeObjectURL(v.audio.src);
  v.audio.removeAttribute('src');
  v.audio.load();
}

export class Music {
  private context?: AudioContext;
  private channels: Channel[] = [];
  private resuming = false;
  private master?: GainNode;
  private effects?:Effects;
  private steps?: Footsteps;
  private current?: Voice;
  private outgoing?: Voice;
  private request?: AbortController;
  private resumeAt: Partial<Record<Track,number>> = {};
  private until = 0;
  private retryAt: Partial<Record<Track,number>> = {};
  private active = true;
  private appActive = true;
  private duck = 1;
  private score = new Score();
  private encore = false;
  private settings: Record<string,unknown> = {};
  private saving = Promise.resolve();
  volume = 55;
  muted = false;

  constructor(private store: StorageAdapter) {}

  async init() {
    try {
      const data = JSON.parse(await this.store.read(SETTINGS_KEY) ?? '{}');
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        this.settings = data;
        if (typeof data.musicVolume === 'number' && data.musicVolume >= 0 && data.musicVolume <= 100) {
          this.volume = Math.round(data.musicVolume);
        }
        this.muted = data.musicMuted === true;
      }
    } catch { /* Settings never block the game. */ }

    const unlock = (e: Event) => {
      if (!(e.target as Element)?.closest?.('.music-control')) this.wake();
    };
    window.addEventListener('pointerup', unlock, true);
    window.addEventListener('keydown', unlock, true);
    document.addEventListener('visibilitychange', () => this.visibility());
    window.addEventListener('pagehide', () => this.visibility(true));
    window.addEventListener('pageshow', () => this.visibility());
  }

  get title() { return this.current ? titles[this.current.track] : '背景音乐'; }
  get silent() { return this.muted || !this.volume; }
  private get now() { return this.context?.currentTime ?? 0; }

  private wake() {
    if (!this.active || this.silent) return;
    if (!this.context) {
      let ctx: AudioContext | undefined;
      try {
        ctx = new AudioContext({ latencyHint: 'interactive' });
        const mixer = ctx;
        this.master = ctx.createGain();
        this.master.gain.value = 0;
        this.master.connect(ctx.destination);
        // Mobile browsers grant playback per element during a gesture. Prime
        // both sides here so later automatic cues need no additional taps.
        this.channels = [0,1].map(() => {
          const audio = new Audio();
          audio.loop = true;
          const gain = mixer.createGain();
          gain.gain.value = 0;
          mixer.createMediaElementSource(audio).connect(gain).connect(this.master!);
          void audio.play().catch(() => {});
          audio.pause();
          return {audio, gain};
        });
        this.effects = new Effects(ctx,this.master);
        this.steps = new Footsteps(ctx, this.master);
        void this.steps.prepare();
        this.context = ctx;
        this.level();
      } catch {
        this.master = undefined;
        if (ctx) void ctx.close().catch(() => {});
        return;
      }
    }
    if (this.context.state !== 'running' && !this.resuming) {
      this.resuming = true;
      void this.context.resume().catch(() => {}).finally(() => { this.resuming = false; });
    }
    for (const v of [this.current, this.outgoing]) {
      if (v?.audio.paused) void v.audio.play().catch(() => {});
    }
  }

  private level() {
    // Smooth both the volume slider and the softer mix behind reading panels.
    this.master?.gain.setTargetAtTime(this.silent ? 0 : this.duck * (this.volume / 100) ** 1.5,
      this.now, this.silent ? .012 : .16);
  }

  setVolume(volume: number, muted = false) {
    this.volume = Math.max(0, Math.min(100, Math.round(volume)));
    this.muted = muted;
    this.wake();
    this.level();
    if (this.silent) {
      this.steps?.clear();
      this.effects?.clear();
      this.request?.abort();
      window.setTimeout(() => {
        if (this.silent) this.suspend();
      }, 90);
    }
  }

  save() {
    this.settings.musicMuted = this.muted;
    this.settings.musicVolume = this.volume;
    this.saving = this.saving.then(() => this.store.write(SETTINGS_KEY, JSON.stringify(this.settings)))
      .catch(() => { /* Keep the current mix even if the device store is full. */ });
  }

  private suspend() {
    this.steps?.clear();
    this.effects?.clear(true);
    this.current?.audio.pause();
    this.outgoing?.audio.pause();
    if (this.context) void this.context.suspend().catch(() => {});
  }

  private visibility(leaving = false) {
    this.active = !leaving && !document.hidden && this.appActive;
    if (!this.active) {
      this.request?.abort();
      this.suspend();
    } else if (this.context) this.wake();
  }

  setAppActive(value: boolean) {
    this.appActive = value;
    this.visibility();
  }

  sound(id:Cue) {
    if(!this.silent && this.active && this.context?.state==='running') this.effects?.play(id);
  }

  thrust(load=0) {
    if(!this.silent && this.active && this.context?.state==='running') this.effects?.drive(load);
  }

  gait(phase?: number, rate = 0) {
    if (phase === undefined || this.silent || !this.active || this.context?.state !== 'running') {
      this.steps?.clear();
    } else this.steps?.update(phase, rate);
  }

  reset() {
    this.steps?.clear();
    this.effects?.clear();
    this.score = new Score();
    this.resumeAt = {};
    this.encore = false;
    this.request?.abort();
    this.retryAt = {};
  }

  launch() { this.score.launch(this.now); }

  victory() {
    this.score.victory(this.now);
    this.encore = true;
  }

  update(scene: Scene, reading: boolean) {
    const ctx = this.context;
    if (!ctx || !this.active || this.silent || ctx.state !== 'running') return;
    const now = this.now;
    const duck = reading ? .58 : scene.title ? .76 : 1;
    if (duck !== this.duck) { this.duck = duck; this.level(); }
    const before = this.score.track;
    const next = this.score.update(scene, now);
    if (before !== next) this.request?.abort();
    if (now < this.until) return;
    if (this.outgoing) {
      const old = this.outgoing;
      const bar = barSeconds[old.track];
      this.resumeAt[old.track] = Math.round(old.audio.currentTime / bar) * bar % old.audio.duration;
      release(old);
      this.outgoing = undefined;
    }
    if (!this.score.celebration) this.encore = false;
    if (this.request || now < (this.retryAt[next] ?? 0)) return;
    if (this.current?.track === next && !this.current.audio.error) {
      if (!this.encore || next !== 'sails') return;
      const t = this.current.audio.currentTime;
      if (t >= 114 && t <= 143) { this.encore = false; return; }
    }
    void this.transition(ctx, next);
  }

  private async transition(ctx: AudioContext, track: Track) {
    const controller = this.request = new AbortController();
    const signal = controller.signal;
    let pending: Voice | undefined;
    const timeout = window.setTimeout(() => controller.abort(new DOMException('Music load', 'TimeoutError')), 25000);
    try {
      // Blob URLs work with offline caches and WebViews without HTTP range support.
      // Let the browser stream PCM instead of decoding two 70–92 MB buffers.
      let blob = this.current?.track === track && !this.current.audio.error ? this.current.blob : undefined;
      if (!blob) {
        const res = await fetch(urls[track], { signal });
        if (!res.ok) throw new Error(String(res.status));
        blob = await res.blob();
      }
      if (signal.aborted || this.score.track !== track) return;
      const {audio, gain} = this.channels.find(c => c.audio !== this.current?.audio)!;
      pending = { audio, gain, track, blob };
      audio.src = URL.createObjectURL(blob);
      const climax = track === 'sails' && this.encore;
      const offset = climax ? 117.5 : this.resumeAt[track] ?? 0;
      if (offset > 0) audio.currentTime = offset;
      await new Promise<void>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        audio.play().then(resolve, reject);
      });
      if (signal.aborted || this.score.track !== track) return;
      const previous = this.current;
      const now = ctx.currentTime;
      const bar = previous ? barSeconds[previous.track] : 0;
      const wait = previous && !climax ? (bar - previous.audio.currentTime % bar) % bar : 0;
      const duration = climax ? 3.2 : previous ? 5.2 : 2.4;
      // The new channel is already playing silently. Only release the old one
      // after playback is confirmed and the outgoing bar has finished.
      gain.gain.setValueCurveAtTime(fadeIn, now + wait, duration);
      previous?.gain.gain.setValueCurveAtTime(fadeOut, now + wait, duration);
      this.until = now + wait + duration;
      this.outgoing = previous;
      this.current = pending;
      pending = undefined;
      if (climax) this.encore = false;
    } catch {
      // Keep playing the previous track if fetching or decoding fails.
      if (!signal.aborted || signal.reason?.name === 'TimeoutError') this.retryAt[track] = this.now + 12;
    } finally {
      clearTimeout(timeout);
      if (pending) release(pending);
      this.request = undefined;
    }
  }
}
