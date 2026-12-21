import {describe,expect,it} from 'vitest';
import {newGame,newMachine,powerStats,tick} from '../src/game/sim';
import {accepts,installSorter} from '../src/game/logistics';
import type {BufferTile} from '../src/game/types';

function generator(type:BufferTile['type'],x:number):BufferTile{
  return {type,x,y:40,stock:{},inbuf:{},outbuf:{}};
}

describe('fuelled power plants',()=>{
  it('burns coal for its defined energy and stops supplying after the fuel is spent',()=>{
    const s=newGame(),plant=generator('thermal',10);
    plant.inbuf.coal=1;s.tiles['10,40']=plant;
    expect(powerStats(s).supply).toBe(0);
    tick(s,1);
    expect(plant.fire).toEqual({id:'coal',mj:9.6});
    expect(powerStats(s).supply).toBe(2400);
    tick(s,4);
    expect(plant.fire).toBeUndefined();
    expect(powerStats(s).supply).toBe(0);
  });

  it('routes surplus fuel through an already-burning generator into the next idle plant',()=>{
    const s=newGame(),first=generator('thermal',10),next=generator('thermal',12);
    first.fire={id:'coal',mj:5};first.inbuf.coal=1;
    s.tiles['10,40']=first;s.tiles['12,40']=next;
    s.kits={sorter:1};
    expect(installSorter(s,'10,40','12,40').ok).toBe(true);
    tick(s,.5);
    expect(first.outbuf.coal??0).toBe(0);
    tick(s,.5);
    expect(next.inbuf.coal).toBe(1);
    tick(s,.1);
    expect(next.fire?.id).toBe('coal');
  });

  it('rejects fuels assigned to another plant and bounds compatible input at 99 items',()=>{
    const s=newGame(),plant=generator('thermal',10);
    s.tiles['10,40']=plant;
    expect(accepts(plant,'fission_cell')).toBe(false);
    plant.inbuf.coal=99;
    expect(accepts(plant,'coal')).toBe(false);
  });

  it('stores one fluid type in a liquid tank and enforces its capacity',()=>{
    const s=newGame(),refinery=newMachine('refinery',10,40,'naphtha');
    const tank:BufferTile={type:'tank',x:12,y:40,stock:{},inbuf:{},outbuf:{}};
    refinery.outbuf.naphtha=1;
    for(const x of [9,10,11])s.tiles[x+',42']={type:'wind',x,y:42};
    s.tiles['10,40']=refinery;s.tiles['12,40']=tank;s.kits={sorter:1};
    expect(installSorter(s,'10,40','12,40').ok).toBe(true);
    tick(s,.5);tick(s,.5);
    expect(tank.stock.naphtha).toBe(1);
    expect(accepts(tank,'hydrogen')).toBe(false);
    tank.stock.naphtha=10000;
    expect(accepts(tank,'naphtha')).toBe(false);
  });
});
