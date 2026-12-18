export type Track = 'dawn' | 'loom' | 'sails' | 'drift';
export const barSeconds: Record<Track,number> = {
  dawn: 3, loom: 240 / 104, sails: 2.5, drift: 3.75,
};

export interface Scene {
  title: boolean;
  atlas: boolean;
  orbit: boolean;
  dyson: boolean;
  victory: boolean;
  delivered: number;
  rockets: number;
}

// Run on the audio clock. Time spent with the app suspended doesn't eat into a cue.
export class Score {
  private lastDelivery = -Infinity;
  private baseline?: number;
  private deposits: number[] = [];
  private launchUntil = 0;
  private candidate: Track = 'dawn';
  private since = 0;
  track: Track = 'dawn';
  celebration = false;

  launch(now: number) {
    this.launchUntil = now + 32;
  }

  victory(now: number) {
    this.celebration = true;
    this.launchUntil = now + 26;
  }

  update(s: Scene, now: number) {
    if (!s.title) {
      // Count recent deposits, never lifetime totals or the number of placed tiles.
      const added = s.delivered - (this.baseline ?? s.delivered);
      this.baseline = s.delivered;
      if (added > 0) {
        // Only the last three timestamps matter, even if a freighter lands.
        for (let i = 0; i < Math.min(added, 3); i++) this.deposits.push(now);
        this.deposits = this.deposits.slice(-3);
        if (this.deposits.length === 3 && now - this.deposits[0] <= 18) this.lastDelivery = now;
      }
      if (s.rockets > 0 && !this.celebration) this.launch(now);
    }
    if (!s.victory && now >= this.launchUntil) this.celebration = false;
    const target: Track = s.victory || this.celebration ? 'sails'
      : s.atlas ? 'drift'
      : s.title ? 'dawn'
      : s.dyson ? 'sails'
      : s.orbit ? 'drift'
      : now < this.launchUntil ? 'sails'
      : now - this.lastDelivery < 45 ? 'loom' : 'dawn';
    if (target !== this.candidate) {
      this.candidate = target;
      this.since = now;
    }
    const hold = s.victory || this.celebration ? 0
      : target === 'sails' ? (s.dyson ? 2 : 0)
      : target === 'drift' ? (s.title ? 6 : 3)
      : target === 'loom' ? 5 : 3;
    if (now - this.since >= hold) this.track = target;
    return this.track;
  }
}

// Avoid superimposing two unrelated keys and tempi at full strength. Cross
// through a gentle dip, with the new melody emerging after the old one recedes.
export function fadeCurve(incoming: boolean) {
  return Float32Array.from({ length: 65 }, (_, i) => {
    const x = incoming ? i / 64 : 1 - i / 64;
    return Math.sin(x * Math.PI / 2) ** 2.4;
  });
}
