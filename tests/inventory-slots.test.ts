import {describe,expect,it} from 'vitest';
import {slots} from '../src/inventorySlots';

describe('inventory interaction modes',()=>{
  it('routes storage gestures by floor and stack offset, including the bag side',()=>{
    const box=slots({coal:237},24,{kind:'storage',layer:2});
    expect(box.match(/data-stack="[^"]+"/g)).toEqual([
      'data-stack="coal:2:0"','data-stack="coal:2:100"','data-stack="coal:2:200"'
    ]);
    expect(box).toContain('<b>37</b>');
    const bag=slots({coal:13,belt:2},40,{kind:'storage',layer:-1});
    expect(bag).toContain('data-stack="coal:-1:0"');
    expect(bag).not.toContain('data-stack="belt');
    expect(box+bag).not.toContain('pick-stack');
  });
  it('reserves discard selection for the standalone bag and leaves machine slots read-only',()=>{
    const bag=slots({coal:137,belt:2},40,{kind:'discard',selected:'coal:100'});
    expect(bag).toContain('data-action="pick-stack" data-id="coal:100" aria-pressed="true"');
    expect(bag).toContain('data-id="belt:0"');
    expect(bag).not.toContain('data-stack');
    const machine=slots({coal:1},1);
    expect(machine).toContain('disabled');
    expect(machine).not.toMatch(/data-stack|pick-stack/);
  });
});
