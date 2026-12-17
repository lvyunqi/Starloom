import { expect, it } from 'vitest';
import { Group, Mesh } from 'three';
import { arm, parcelSize, suspendedY } from '../src/render3d/planning';

it('leaves both portals open and carries a parcel just below the beam',()=>{
  const {pivot,length}=arm(new Group(),{x:24,y:69},{x:25.21,y:69});
  const blocks=pivot.children.filter((m):m is Mesh=>m instanceof Mesh && m.geometry.type==='BoxGeometry');
  const roof=blocks.find(m=>m.scale.z===length && m.position.x===0)!;
  const gap=roof.position.y-roof.scale.y/2-(suspendedY+parcelSize.height/2);
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThan(.15);
  const supports=blocks.filter(m=>m.position.y-m.scale.y/2 < suspendedY+parcelSize.height/2);
  expect(supports).toHaveLength(4);
  for(const post of supports) expect(Math.abs(post.position.x)-post.scale.x/2).toBeGreaterThan(parcelSize.width/2);
});
