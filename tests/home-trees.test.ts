import {expect,it} from 'vitest';
import {treeShape} from '../src/render3d/homeTrees';

it('builds two seeded, bounded foliage meshes with distinct green and gold canopies',()=>{
  const height=(green:boolean)=>{
    const tree=treeShape(green,42);
    const pos=tree.getAttribute('position'),color=tree.getAttribute('color'),leaf=tree.getAttribute('leaf');
    expect(pos.count/3).toBeLessThan(600);
    expect(pos.array).toEqual(treeShape(green,42).getAttribute('position').array);
    expect(pos.array).not.toEqual(treeShape(green,43).getAttribute('position').array);
    let foliage=0;
    for(let i=0;i<pos.count;i++)if(leaf.getX(i)){
      const r=color.getX(i),g=color.getY(i),b=color.getZ(i);
      if(green?g>r&&g>b:r>g&&g>b)foliage++;
    }
    expect(foliage).toBeGreaterThan(pos.count*.7);
    tree.computeBoundingBox();
    return tree.boundingBox!.max.y;
  };
  expect(height(true)).toBeGreaterThan(height(false));
});
