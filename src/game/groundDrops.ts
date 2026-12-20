import {dirToUV,tilePoint,type Vec3} from '../geo/sphere';
import {MAP_H,MAP_W} from './data';
import type {Drop} from './drops';

export const PILE_RANGE=12;
const travelSeconds=.46;
type Anchor={drop:Drop;pos:Vec3};
type Slide={item:Drop;target:Anchor;start:Vec3;elapsed:number};

// Only stationary piles attract items. Keep this index outside the save so
// loading a game resumes gathering from the current surface positions.
class GroundPiles {
  private cells=new Map<string,Anchor[]>();
  private known=new WeakSet<Drop>();
  private slides:Slide[]=[];

  add(item:Drop){
    if(this.known.has(item))return;
    this.known.add(item);
    // Cartesian neighbours work across both the longitude seam and poles.
    const pos=tilePoint(MAP_W-1-item.x,item.y);
    const [x,y,z]=pos.map(v=>Math.floor(v/PILE_RANGE));
    const key=(i:number,j:number,k:number)=>item.id+':'+i+','+j+','+k;
    let target:Anchor|undefined,best=PILE_RANGE**2;
    for(let i=x-1;i<=x+1;i++)for(let j=y-1;j<=y+1;j++)for(let k=z-1;k<=z+1;k++){
      const bucket=this.cells.get(key(i,j,k));
      if(!bucket)continue;
      for(const anchor of bucket){
        const p=anchor.pos;
        const d=(p[0]-pos[0])**2+(p[1]-pos[1])**2+(p[2]-pos[2])**2;
        if(d<=best){target=anchor;best=d;}
      }
    }
    if(target){
      this.slides.push({item,target,start:pos,elapsed:0});
    }else{
      const id=key(x,y,z);
      let bucket=this.cells.get(id);
      if(!bucket)this.cells.set(id,bucket=[]);
      bucket.push({drop:item,pos});
    }
  }

  advance(list:Drop[],dt:number,time:number){
    if(!this.slides.length)return;
    let moving=0,merged=false;
    for(const slide of this.slides){
      const {item,start,target:{pos,drop}}=slide;
      const t=Math.min(1,(slide.elapsed+=dt)/travelSeconds);
      // An older stack stays collectible during the new drop's pickup delay.
      if(t===1 && (drop.ready===item.ready || time>=Math.max(drop.ready,item.ready))){
        if(Number.isSafeInteger(drop.count+item.count)){
          drop.count+=item.count;
          item.count=0;merged=true;
        }
        continue;
      }
      const u=t*t*(3-2*t);
      const uv=dirToUV(start[0]+(pos[0]-start[0])*u,start[1]+(pos[1]-start[1])*u,start[2]+(pos[2]-start[2])*u);
      item.x=(1-uv.u)*MAP_W-.5;
      item.y=uv.v*MAP_H-.5;
      this.slides[moving++]=slide;
    }
    this.slides.length=moving;
    if(merged){
      let n=0;
      for(const d of list)if(d.count)list[n++]=d;
      list.length=n;
    }
  }
}

const plans=new WeakMap<Drop[],GroundPiles>();
export function groundPiles(list:Drop[]){
  let piles=plans.get(list);
  if(!piles)plans.set(list,piles=new GroundPiles());
  return piles;
}

// A pickup can remove either end of a slide, even if a new drop is
// appended before the next tick and the array length stays the same.
export function forgetGroundPlan(list:Drop[]){plans.delete(list);}
