import { expect, test } from 'vitest';
import { dysonBuild } from '../src/game/dyson';
import { SAIL_GOAL } from '../src/game/data';

test('solar sails complete the swarm, frame and collectors in order', () => {
  expect(dysonBuild(0)).toMatchObject({ orbit:0, frame:0, panels:0 });
  expect(dysonBuild(20)).toMatchObject({ orbit:1, frame:0, panels:0 });
  expect(dysonBuild(55)).toMatchObject({ orbit:1, frame:1, panels:0 });
  expect(dysonBuild(SAIL_GOAL)).toMatchObject({ orbit:1, frame:1, panels:1 });
  expect(dysonBuild(135)).toEqual(dysonBuild(SAIL_GOAL));
  for (let n=1;n<=SAIL_GOAL;n++) {
    const {orbit, frame, panels} = dysonBuild(n);
    const prev = dysonBuild(n-1);
    expect(orbit+frame+panels).toBeGreaterThan(prev.orbit+prev.frame+prev.panels);
  }
});
