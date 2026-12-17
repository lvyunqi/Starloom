import { SAIL_GOAL } from './data';

// Each milestone is derived from the save's launch counter, including legacy saves.
export function dysonBuild(sails: number) {
  const progress = Math.max(0, Math.min(1, sails / SAIL_GOAL));
  const orbit = Math.min(1, progress / .2);
  const frame = Math.min(1, Math.max(0, (progress - .2) / .35));
  const panels = Math.max(0, (progress - .55) / .45);
  const phase = progress === 0 ? '等待发射' : progress <= .2 ? '太阳帆入轨'
    : progress <= .55 ? '搭建球壳骨架' : progress < 1 ? '铺设集光板' : '星茧建成';
  return { progress, orbit, frame, panels: progress === 1 ? 1 : panels, phase };
}
