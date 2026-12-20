import * as THREE from 'three';
import { tilePoint, SPHERE_RADIUS } from '../geo/sphere';
import { MAP_W, DIRS } from '../game/data';
import {lengthOf} from '../game/beltGrid';
import {lanePoint} from '../game/tracks';
import { adjacent,downstream,beltRun,beltMouth,doorTrack,endsAtMachine, entries, connections } from '../game/logistics';
import type { GameState, BeltTile } from '../game/types';
import { BELT_HEIGHT } from '../game/layout';
import { TILE_ALT } from './geoKit';

export const BELT_SURFACE=TILE_ALT+.78;
const repeatLength=2*Math.PI*SPHERE_RADIUS/MAP_W;

// Both the textured deck and the moving parcel follow the final incline
// from a discrete belt level to the exact height of the storage door.
export function elevation(b:BeltTile,p:number,run?:ReturnType<typeof beltRun>) {
  if(b.level||b.rise) {
    const t=Math.min(1,Math.max(0,p));
    const h=BELT_HEIGHT*((b.level??0)+((b.rise??b.level??0)-(b.level??0))*t*t*(3-2*t));
    const door=p<.5?run?.input:run?.output;
    if(!run||!door) return h;
    const start=door.short ? .5 : p<.5 ? 0 : 1;
    const end=p<.5?run.start:run.start+run.length;
    const u=Math.min(1,Math.max(0,(p-start)/(end-start)));
    return h+(door.height-h)*u*u*(3-2*u);
  }
  return b.elevated ? 4.4 * Math.sin(Math.PI * p) ** 2 : 0;
}

type Section={x:number;y:number;dx:number;dy:number;h:number};
const rail=.11,bed=.089;

export function endInset(b:BeltTile,turn:boolean) {
  // A corner follows a quarter circle of radius half a tile.
  return Math.min(.44,rail/(lengthOf(b)*(turn?Math.PI/4:1)));
}

// Project the deck and its textured rails onto the same spherical path as the cargo.
export function buildDeck(state: GameState, belts: BeltTile[], includeLinks=true, faces?:{start:number;lane:BeltTile}[]) {
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  // Keep geometry in picking order. Resolve scroll phase separately along
  // each directed chain, including when the input array is in reverse order.
  type Span={begin:number;end:number;length:number};
  type Run=Span & {next?:Run;incoming?:boolean;phase?:number};
  const runs=new Map<BeltTile,Run>();
  const linksToAlign:{span:Span;belt:BeltTile;input:boolean}[]=[];
  let stride=1,lip=.14;
  const grades:{begin:number;tier:number}[]=[];
  function sectionGrade(b:BeltTile){
    const tier=b.tier??1;
    lip=.14+(tier-1)*.08;
    if(grades.at(-1)?.tier!==tier)grades.push({begin:pos.length/3,tier});
  }
  const strip = (sections: number, sample: (p: number) => Section, layer = 0) => {
    const begin=uv.length;
    let length=0, previous:ReturnType<typeof tilePoint>|undefined;
    const profile = [[-rail,-0.66,0],[-rail,lip,0.03],[-bed,0,0.10],[bed,0,0.90],[rail,lip,0.97],[rail,-0.66,1]];
    for (let i = 0; i <= sections; i++) {
      const p = i / sections;
      const {x,y,dx,dy,h} = sample(p);
      const centre=tilePoint(MAP_W-1-x,y,BELT_SURFACE+h);
      if(previous)length+=Math.hypot(centre[0]-previous[0],centre[1]-previous[1],centre[2]-previous[2])/repeatLength;
      previous=centre;
      const base = pos.length / 3;
      for (const [offset, rise, u] of profile) {
        pos.push(...tilePoint(MAP_W - 1 - (x - dy * offset*stride), y + dx * offset, BELT_SURFACE + h + rise + layer * 0.06));
        uv.push(u,length);
      }
      if (i) for (let j = 1; j < profile.length; j++) {
        const k = base+j, prev = k-profile.length;
        index.push(prev-1,prev,k-1,k-1,prev,k);
      }
    }
    return {begin,end:uv.length,length};
  };
  // Sweep the same steel lip and skirt around the free end of the deck.
  // Sample plain steel on the fan so scrolling arrows stay on the strip.
  function cap({x,y,dx,dy,h}:Section,sign:1|-1,layer=0) {
    const vertex=(a:number,b:number,rise:number,u:number,v:number)=>{
      pos.push(...tilePoint(MAP_W-1-x-a*stride,y+b,BELT_SURFACE+h+rise+layer*.06));
      uv.push(u,.5);
    };
    const centre=pos.length/3;
    vertex(0,0,0,.16,.5);
    for(let j=0;j<=12;j++) {
      const t=j/12,c=sign*Math.cos(Math.PI*t),s=sign*Math.sin(Math.PI*t);
      const a=dx*s-dy*c,b=dy*s+dx*c;
      const k=pos.length/3,prev=k-3;
      vertex(bed*a,bed*b,0,.10,t);
      vertex(rail*a,rail*b,lip,.03,t);
      vertex(rail*a,rail*b,-.66,0,t);
      if(j)index.push(centre,prev,k,prev,prev+1,k,k,prev+1,k+1,prev+1,prev+2,k+1,k+1,prev+2,k+2);
    }
  }
  // Fill a single hub. Adjacent mouths share a tangent quarter-circle rail.
  function hub(b:BeltTile, mouths:number[]) {
    // Sample plain steel between the rail and the chevrons. A fan of
    // triangles cannot carry the scrolling arrow UVs without pinching them.
    const plate=.16,half=lengthOf(b)/2;
    const vertex=(x:number,y:number,h:number,u:number,v:number)=>{
      const id=pos.length/3;
      pos.push(...tilePoint(MAP_W-1-b.x-x*stride,b.y+y,BELT_SURFACE+h));
      uv.push(u,v);
      return id;
    };
    const centre=vertex(0,0,elevation(b,.5),plate,.5);
    for(let i=0;i<mouths.length;i++){
      const side=mouths[i],next=mouths[(i+1)%mouths.length];
      const [x,y]=DIRS[side];
      const bend=(next-side+4)%4===1;
      const steps=bend?14:12;
      const height=(d:number)=>elevation(b,d===b.dir?1:0);
      const edge=(u:number,v:number)=>[x*u-y*v,y*u+x*v];
      const deck=(a:number,c:number,h:number)=>vertex(a,c,h,plate,.5+x*a+y*c);
      const left=edge(half,-.089),right=edge(half,.089);
      index.push(centre,deck(left[0],left[1],height(side)),deck(right[0],right[1],height(side)));
      let prev=0;
      for(let j=0;j<=steps;j++){
        const t=j/steps, angle=t*Math.PI/2;
        const point=(width:number)=>bend?
          edge(half-(half-width)*Math.sin(angle),half-(half-width)*Math.cos(angle)):
          edge(half*(1-2*t),width);
        const [a,c]=point(.089),[ra,rc]=point(.11);
        const h=height(side)+(height(next)-height(side))*t*t*(3-2*t);
        const k=vertex(a,c,h,plate,t);
        vertex(ra,rc,h+lip,.03,t);
        vertex(ra,rc,h-.66,0,t);
        if(j) {
          index.push(centre,prev,k,prev,prev+1,k,k,prev+1,k+1,prev+1,prev+2,k+1,k+1,prev+2,k+2);
        }
        prev=k;
      }
    }
  }
  for (const b of belts) {
    sectionGrade(b);
    stride=b.pitch??1;
    faces?.push({start:index.length/3,lane:b});
    const run=beltRun(state,b);
    const inputs=entries(state,b);
    const lo=Math.max(0,run.start),hi=Math.min(1,run.start+run.length);
    const sample=(from:typeof b.dir,p:number,straight=false)=>lanePoint(b,from,p,run,straight);
    const stop=endsAtMachine(state,b,b.dir);
    const open=!beltMouth(state,b,b.dir);
    if(inputs.length>1 && !stop && !run.input?.short && !run.output?.short) {
      hub(b,[...inputs,b.dir].sort((a,b)=>a-b));
      if(open)cap({...sample(inputs[0],1),h:elevation(b,1,run)},1);
      continue;
    }
    inputs.forEach((from,layer)=>{
      const start=endsAtMachine(state,b,from),clipped=stop||start;
      const free=inputs.length===1&&!beltMouth(state,b,from);
      const turn=!clipped&&(from+2)%4!==b.dir;
      const inset=endInset(b,turn);
      // Keep the rounded lip inside its cell, including on a one-piece belt.
      const a=start?.5:lo+(free?inset:0);
      const z=stop?.5:hi-(open?inset:0);
      const section=(u:number)=>{
        const p=a+u*(z-a);
        return {...sample(from,p,clipped),h:elevation(b,p,run)};
      };
      if(free)cap(section(0),-1,layer);
      if(z>a){
        const span=strip(b.elevated||b.rise!==undefined||lo||hi!==1?16:turn?10:b.fine?1:3,section,layer);
        if(inputs.length===1)runs.set(b,span);
      }
      if(open)cap(section(1),1,layer);
    });
  }
  const visible=includeLinks?new Set(belts):null;
  if(visible) for (const links of connections(state).outgoing.values()) for (const {source:a,target:b,entry,sorter} of links) {
    if(sorter || !visible.has((a.type==='belt'?a:b) as BeltTile)) continue;
    stride=(a.type==='belt'?a:b).pitch??1;
    const belt=(a.type==='belt'?a:b) as BeltTile;
    sectionGrade(belt);
    if(a.type==='storage'||b.type==='storage') {
      const run=beltRun(state,belt),input=a.type==='storage';
      const start=input?run.start:1,end=input?0:run.start+run.length;
      if(end<=start) continue;
      faces?.push({start:index.length/3,lane:belt});
      const span=strip(10,p=>{
        const at=start+(end-start)*p;
        return {...doorTrack(belt,entry,at,run),h:elevation(belt,at,run)};
      });
      linksToAlign.push({span,belt,input});
      continue;
    }
    const d = DIRS[entry];
    let x = a.x, y = a.y, tx = b.x, ty = b.y;
    if (tx - x > MAP_W/2) tx -= MAP_W;
    if (x - tx > MAP_W/2) tx += MAP_W;
    const half=lengthOf(belt)/2;
    if (a.type === 'belt') { x -= d[0]*stride*half; y -= d[1]*half; }
    if (b.type === 'belt') { tx += d[0]*stride*half; ty += d[1]*half; }
    if(a.type==='well'||a.type==='pump'||a.type==='miner') {
      x-=d[0]*.43*stride; y-=d[1]*.43;
    }
    const len = Math.hypot((tx-x)/stride,ty-y);
    if (!len) continue;
    faces?.push({start:index.length/3,lane:(a.type==='belt'?a:b) as BeltTile});
    const span=strip(4,p => ({x:x+(tx-x)*p, y:y+(ty-y)*p, dx:(tx-x)/stride/len,dy:(ty-y)/len,h:0}));
    linksToAlign.push({span,belt,input:b.type==='belt'});
  }
  const shift=(span:Span,offset:number)=>{
    for(let i=span.begin+1;i<span.end;i+=2)uv[i]+=offset;
  };
  for(const [belt,run] of runs) {
    const cell=adjacent(state,belt,belt.dir);
    const next=cell?.type==='belt'?downstream(belt,cell):undefined;
    if(!next || next.dir===(belt.dir+2)%4)continue;
    run.next=runs.get(next);
    if(run.next)run.next.incoming=true;
  }
  function align(head:Run) {
    let phase=0;
    for(let part:Run|undefined=head;part && part.phase===undefined;part=part.next) {
      part.phase=phase;
      shift(part,phase);
      phase=(phase+part.length)%1;
    }
  }
  for(const run of runs.values())if(!run.incoming)align(run);
  for(const run of runs.values())if(run.phase===undefined)align(run); // closed loops
  for(const {span,belt,input} of linksToAlign) {
    const run=runs.get(belt);
    if(run)shift(span,(run.phase??0)+(input?-span.length:run.length));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const colors=new Float32Array(pos.length).fill(1);
  for(const [i,{begin,tier}] of grades.entries()){
    if(tier===1)continue;
    const end=grades[i+1]?.begin??pos.length/3;
    const trim=tier===2?[.25,2.4,3]:[4.2,1.74,.26],bedColor=tier===2?[.48,1.26,1.32]:[1.85,1.04,.39];
    for(let k=begin;k<end;k++)colors.set(uv[2*k]<.1||uv[2*k]>.9?trim:bedColor,k*3);
  }
  g.setAttribute('color',new THREE.BufferAttribute(colors,3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** 256px procedural belt deck texture: dark steel plate, side frames, rivets, and three glowing chevrons pointing toward +V. */
export function makeBeltTexture(): THREE.CanvasTexture {
  const S = 256;
  const cv = document.createElement('canvas'); cv.width = S; cv.height = S;
  const g = cv.getContext('2d')!;
  // base plate gradient (vertical bands for a subtle brushed feel)
  const bg = g.createLinearGradient(0, 0, S, 0);
  bg.addColorStop(0, '#2a4a68'); bg.addColorStop(0.5, '#1c3350'); bg.addColorStop(1, '#2a4a68');
  g.fillStyle = bg; g.fillRect(0, 0, S, S);
  // plate seams every 32 px vertically
  g.strokeStyle = 'rgba(8, 16, 28, 0.55)'; g.lineWidth = 2;
  for (let y = 0; y < S; y += 32) { g.beginPath(); g.moveTo(26, y + 0.5); g.lineTo(S - 26, y + 0.5); g.stroke(); }
  // inner lane slightly darker
  const lane = g.createLinearGradient(36, 0, S - 36, 0);
  lane.addColorStop(0, 'rgba(8,16,28,0.38)'); lane.addColorStop(0.5, 'rgba(18,32,52,0.12)'); lane.addColorStop(1, 'rgba(8,16,28,0.38)');
  g.fillStyle = lane; g.fillRect(30, 0, S - 60, S);
  // side frames
  for (const x0 of [0, S - 22]) {
    const sf = g.createLinearGradient(x0, 0, x0 + 22, 0);
    sf.addColorStop(0, '#7092b2'); sf.addColorStop(0.5, '#4d6c8c'); sf.addColorStop(1, '#384f6a');
    g.fillStyle = sf; g.fillRect(x0, 0, 22, S);
    g.fillStyle = 'rgba(190, 230, 255, 0.65)'; g.fillRect(x0 + (x0 === 0 ? 19 : 0), 0, 3, S);
    // rivets
    g.fillStyle = 'rgba(12, 22, 36, 0.75)';
    for (let y = 12; y < S; y += 32) { g.beginPath(); g.arc(x0 + 11, y, 3.4, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = 'rgba(200, 235, 255, 0.45)';
    for (let y = 12; y < S; y += 32) { g.beginPath(); g.arc(x0 + 10, y - 1, 1.2, 0, Math.PI * 2); g.fill(); }
  }
  g.fillStyle = '#10161ce0'; g.fillRect(24,0,208,S);
  g.fillStyle = '#70dbff';
  for (const x of [2, 246]) g.fillRect(x,98,8,35);
  for (let i = 0; i < 3; i++) {
    const yc = (i + 0.5) * (S / 3);
    const drawChevron = (w: number, stroke: string, glow: number, blurColor: string) => {
      g.save(); g.lineJoin = 'miter'; g.lineCap = 'butt'; g.lineWidth = w; g.strokeStyle = stroke;
      g.shadowColor = blurColor; g.shadowBlur = glow;
      g.beginPath(); g.moveTo(62, yc + 30); g.lineTo(128, yc - 22); g.lineTo(194, yc + 30); g.stroke();
      g.restore();
    };
    drawChevron(12, '#73899b', 0, 'transparent');
    // dark under-edge to fake depth
    g.save(); g.lineWidth = 2; g.strokeStyle = 'rgba(4, 14, 24, 0.7)'; g.lineJoin = 'miter';
    g.beginPath(); g.moveTo(62, yc + 41); g.lineTo(128, yc - 11); g.lineTo(194, yc + 41); g.stroke(); g.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
