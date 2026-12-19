import {expect, it} from 'vitest';
import {MAP_W} from '../src/game/data';
import {newGame} from '../src/game/sim';
import {powerReport} from '../src/game/powerGrid';
import {PlasmaLinks} from '../src/render3d/plasmaLinks';

it('joins each pair of samples without gaps along the short arc across the seam', () => {
  const s = newGame();
  s.tiles['2,70'] = {type:'wind', x:2, y:70};
  s.tiles[(MAP_W-3)+',70'] = {type:'pole', x:MAP_W-3, y:70};
  const links = new PlasmaLinks();
  links.update(0, powerReport(s).edges, new Set());
  const geo = links.mesh.geometry;
  const steps = Math.ceil(5*1.8);
  const uv = geo.getAttribute('uv');
  expect(geo.getAttribute('position').count).toBe(2*(steps+1));
  expect(geo.index!.count).toBe(6*steps);
  for (let i=0; i<steps; i++) {
    const k = 2*i;
    expect([...geo.index!.array.slice(i*6,i*6+6)]).toEqual([k,k+2,k+1,k+1,k+2,k+3]);
    expect(uv.getX(k+2)).toBeGreaterThan(uv.getX(k));
    expect(uv.getX(k)).toBe(uv.getX(k+1));
  }
});

it('batches a dense network and reuses its buffers during animation and drag', () => {
  const s = newGame();
  for(let x=0;x<10;x++) for(let y=70;y<80;y++) s.tiles[x+','+y] = {type:'pole',x,y};
  const links = new PlasmaLinks();
  const edges = powerReport(s).edges;
  expect(edges.length).toBe(4950);
  links.update(0,edges,new Set());
  const original = links.mesh.geometry;
  expect(links.mesh.material.forceSinglePass).toBe(true);
  expect(original.groups).toHaveLength(0);
  expect(original.index!.array).toBeInstanceOf(Uint32Array);
  links.update(1,powerReport(s).edges,new Set());
  expect(links.mesh.geometry).toBe(original);
  expect(links.mesh.material.uniforms.uTime.value).toBe(1);
  const pole = s.tiles['0,70'];
  links.update(2,edges,new Set([pole]));
  const dragging = links.mesh.geometry;
  expect(dragging.index!.count).toBeLessThan(original.index!.count);
  links.update(3,edges,new Set([pole]));
  expect(links.mesh.geometry).toBe(dragging);
  links.update(4,edges,new Set());
  expect(links.mesh.geometry.index!.count).toBe(original.index!.count);
  s.tiles = {};
  links.update(5,powerReport(s).edges,new Set());
  expect(links.mesh.visible).toBe(false);
});
