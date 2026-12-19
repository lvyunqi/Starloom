import { describe, expect, it } from 'vitest';
import { StepTiming } from '../src/music/footsteps';

describe('mech gait', () => {
  it('alternates feet at knee extension without repeating the last sample for either foot', () => {
    const timing = new StepTiming(), previous = [-1, -1];
    for (let step = 1; step < 30; step++) {
      const rate = step % 2 ? 5 : 9.5;
      const contact = step * Math.PI;
      expect(timing.next(contact - rate * .2, rate)).toBeUndefined();
      const {clip, lead} = timing.next(contact - rate * .1, rate)!;
      expect(lead).toBeCloseTo(.1);
      expect(clip).toBeLessThan(12);
      expect(clip % 2).toBe(step % 2);
      expect(clip).not.toBe(previous[step % 2]);
      previous[step % 2] = clip;
      expect(timing.next(contact, rate)).toBeUndefined();
    }
  });

  it('settles once after a walk, with no stop cue after a reset or a tiny tap', () => {
    const timing = new StepTiming();
    timing.next(.1, 5);
    expect(timing.next(0, 0)).toBeUndefined();
    timing.next(Math.PI, 5);
    expect(timing.next(0, 0)?.clip).toBe(12);
    expect(timing.next(0, 0)).toBeUndefined();
    timing.next(Math.PI * 2, 5);
    expect(timing.next(0, 0)?.clip).toBe(13);
    timing.next(Math.PI, 5);
    timing.reset();
    expect(timing.next(0, 0)).toBeUndefined();
  });

  it('skips elapsed steps instead of queuing a burst', () => {
    const timing = new StepTiming();
    const phase = Math.PI * 10;
    expect(timing.next(phase, 9)!.clip % 2).toBe(0);
    expect(timing.next(phase, 9)).toBeUndefined();
  });
});
