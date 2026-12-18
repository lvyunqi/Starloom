import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {newGame} from '../src/game/sim';
import {fuelPanel} from '../src/survey';
import {ITEMS} from '../src/game/data';
import {fuelMJ} from '../src/game/expedition';

describe('engineer and storage panels',()=>{
  it('presents square equipment slots and only offers fuel already in the backpack',()=>{
    const s=newGame(),fuel=Object.keys(fuelMJ)[0],boost=Object.entries(ITEMS).find(([,item])=>!!item.boost)![0];
    s.inv[fuel as keyof typeof s.inv]=4;
    s.inv[boost as keyof typeof s.inv]=2;
    const html=fuelPanel(s);
    expect(html).toContain('工程师档案');
    expect(html).toContain('行星作业单元 · Mk-I');
    expect(html).toContain('class="mech-slots"');
    expect((html.match(/class="mech-slot-picker"/g)??[]).length).toBe(7);
    expect(html).toContain(`data-action="fuel-load-to" data-id="${fuel}"`);
    expect(html).toContain(`data-action="fuel-boost-load" data-id="${boost}"`);
    expect(html).not.toContain('背包燃料');
    expect(html).not.toContain('MJ/件');
    const empty=fuelPanel(newGame());
    expect(empty).not.toContain('data-action="fuel-load-to"');
    expect(empty).not.toContain('data-action="fuel-boost-load"');
  });

  it('anchors storage inventory to the viewport center on every screen size',()=>{
    const css=readFileSync('src/styles.css','utf8');
    expect(css).toContain('#inspector:has([data-dyn=bins]) {position:fixed;');
    expect(css).toContain('display:grid;place-items:center;z-index:20;');
    expect(css).toContain('.stock-pair {display:grid;grid-template-columns:1fr 1fr;');
  });
});
