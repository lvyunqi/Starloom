import type { GameState, Tile } from '../game';
import type { Sorter } from '../game/types';
import type { Stage } from '../render3d/stage';
import { paths,sorterTile } from '../game/logistics';
import { elevation } from '../render3d/beltKit';

type Target=Tile|Sorter;
export class Demolition {
  private box:HTMLElement;
  private bar:HTMLElement;
  private label:HTMLElement;
  private confirm:HTMLButtonElement;
  private origin={x:0,y:0};
  private seed?:Target;
  private dragged=false;
  private previous:Target[]=[];
  private points:{tile:Tile;px:number;py:number}[]=[];
  private arms:{sorter:Sorter;px:number;py:number}[]=[];
  private state?:GameState;
  active=false;
  tiles:Tile[]=[];
  sorters:Sorter[]=[];
  constructor(private root:HTMLElement) {
    root.insertAdjacentHTML('beforeend', `<div id="marquee" hidden></div>
      <div id="demolish" hidden><span></span><button data-action="cancel-remove">取消</button>
      <button data-action="select-segment">全段选择</button>
      <button data-action="move-group">移动</button><button data-action="confirm-remove">删除</button></div>`);
    this.box=root.querySelector('#marquee')!;
    this.bar=root.querySelector('#demolish')!;
    this.label=this.bar.querySelector('span')!;
    this.confirm=this.bar.querySelector('[data-action=confirm-remove]')!;
  }
  select(tiles:Tile[],sorters:Sorter[]=[]) {
    this.active=true;
    this.root.classList.add('removing');
    this.bar.hidden=false;
    this.tiles=tiles;
    this.sorters=sorters;
    this.status();
  }
  start(state:GameState, stage:Stage,x:number,y:number) {
    this.dragged=false;
    this.previous=[...this.tiles,...this.sorters];
    this.state=state;
    const hit=stage.pickSelection(state,x,y);
    this.seed=hit&&('sorter' in hit?hit.sorter:hit.tile);
    this.select([]);
    stage.cam.yawV=stage.cam.pitchV=0;
    this.origin={x,y};
    this.points=[];
    this.arms=[...stage.sorterCenters()];
    for (const cell of Object.values(state.tiles)) {
      const lanes=cell.type==='belt'?paths(cell).reverse():[cell];
      for(const tile of lanes) {
        const alt=tile.type==='belt'?1.13+elevation(tile,.5):0;
        if(this.seed && 'type' in this.seed && this.seed.type==='belt' && tile.type==='belt') {
          const h=elevation(this.seed,.5);
          if(Math.abs(alt-1.13-h)>3.01) continue;
        }
        const {px,py,visible}=stage.projectDir(tile.x,tile.y,alt);
        if(!visible || px<0 || py<0 || px>innerWidth || py>innerHeight) continue;
        this.points.push({tile,px,py});
      }
    }
    this.box.hidden=false;
    this.bar.hidden=false;
    this.confirm.disabled=true;
    this.move(x,y);
  }
  move(x:number,y:number) {
    if(!this.active) return;
    if(Math.hypot(x-this.origin.x,y-this.origin.y)>7) this.dragged=true;
    const left=Math.min(x,this.origin.x)-5,top=Math.min(y,this.origin.y)-5;
    const width=Math.abs(x-this.origin.x)+10,height=Math.abs(y-this.origin.y)+10;
    Object.assign(this.box.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
    const selected=new Map<string,Tile>();
    const arms=new Set<Sorter>();
    if(this.seed) {
      if('type' in this.seed)selected.set(this.seed.x+','+this.seed.y,this.seed);
      else arms.add(this.seed);
    }
    if(!this.seed || Math.hypot(x-this.origin.x,y-this.origin.y)>9) {
      for(const {tile,px,py} of this.points) {
        if(px<left || px>left+width || py<top || py>top+height) continue;
        const k=tile.x+','+tile.y;
        if(!selected.has(k)) selected.set(k,tile);
      }
      if(this.dragged)for(const {sorter,px,py} of this.arms){
        if(px>=left && px<=left+width && py>=top && py<=top+height)arms.add(sorter);
      }
    }
    this.tiles=[...selected.values()];
    this.sorters=[...arms];
    this.status();
  }
  private status() {
    const count=this.tiles.length+this.sorters.length;
    this.label.textContent=this.sorters.length?(this.tiles.length?'已选 '+count+' 项':'分拣器 ×'+count):
      this.tiles.length?'已选 '+this.tiles.length+' 格':'拖动框选';
    this.bar.querySelector<HTMLButtonElement>('[data-action=select-segment]')!.hidden=
      !this.box.hidden || count!==1 || this.tiles[0]?.type!=='belt';
    this.confirm.disabled=!count || !this.box.hidden;
    // A link moves with its endpoints, never as a free-standing building.
    const tiles=new Set(this.tiles);
    this.bar.querySelector<HTMLButtonElement>('[data-action=move-group]')!.disabled=this.confirm.disabled ||
      this.sorters.some(f=>{
        if(!this.state)return true;
        const a=sorterTile(this.state,f.from,f.fromStorey),b=sorterTile(this.state,f.to,f.toStorey);
        return !a||!b||!tiles.has(a)||!tiles.has(b);
      });
  }
  private restore(items:Target[]){
    this.tiles=items.filter((v):v is Tile=>'type' in v);
    this.sorters=items.filter((v):v is Sorter=>!('type' in v));
  }
  toggle(target?:Target) {
    if(!target)return;
    const items:Target[]=[...this.tiles,...this.sorters];
    const i=items.indexOf(target);
    if(i<0)items.push(target);else items.splice(i,1);
    this.restore(items);
    this.status();
  }
  finish(cancel:boolean) {
    this.box.hidden=true;
    this.points=[];
    this.arms=[];
    if(cancel) this.restore(this.previous);
    else if(!this.dragged && this.previous.length) {
      this.restore(this.previous);
      this.toggle(this.seed);
    }
    this.previous=[];this.seed=undefined;
    if(!this.tiles.length&&!this.sorters.length) this.close();
    else this.status();
  }
  close() {
    this.active=false;
    this.root.classList.remove('removing');
    this.box.hidden=this.bar.hidden=true;
    this.tiles=[];
    this.sorters=[];
    this.state=undefined;
    this.arms=[];
    this.points=[];
  }
}
