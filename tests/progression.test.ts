import { describe, it, expect } from 'vitest';
import { newGame, place, advance, startResearch, unlocked, collectOutputs, tick } from '../src/game/index';

describe('progression loop (headless)', () => {
  it('can research assembly and build an assembler, then matrices', () => {
    const s = newGame();
    // give enough starting resources to follow the tech path quickly
    Object.assign(s.inv, { iron_ingot: 300, copper_ingot: 200, circuit: 200, coil: 100, gear: 200, magnet: 100, steel: 100, glass: 60 });
    expect(startResearch(s, 'assembly').ok).toBe(true);
    advance(s, 15, 0.1);
    expect(s.done).toContain('assembly');
    expect(unlocked(s).buildings.has('assembler')).toBe(true);
    expect(startResearch(s, 'matrix_lab').ok).toBe(true);
    advance(s, 18, 0.1);
    expect(s.done).toContain('matrix_lab');
    expect(unlocked(s).recipes.has('blue_matrix')).toBe(true);
    // build one lab powered and fed to produce blue matrix
    place(s, 'wind', 26, 16); place(s, 'wind', 27, 16);
    place(s, 'wind', 28, 16); place(s, 'wind', 29, 16);
    const p = place(s, 'lab', 22, 16, { recipe: 'blue_matrix' });
    expect(p.ok).toBe(true);
    const t = s.tiles['22,16'] as any;
    t.inbuf.coil = 10; t.inbuf.circuit = 10;
    advance(s, 10, 0.05);
    expect(t.outbuf.blue_matrix).toBeGreaterThan(2);
    const r = collectOutputs(s, 22, 16);
    expect(r.collected).toBeGreaterThan(0);
  });
});
