import type { GameState, Tile } from '../game';
import type { Stage } from '../render3d/stage';
import { paths } from '../game/logistics';
import { elevation } from '../render3d/beltKit';

export class Demolition {
  private box:HTMLElement;
  private bar:HTMLElement;
  private label:HTMLElement;
  private confirm:HTMLButtonElement;
  private origin={x:0,y:0};
  private seed?:Tile;
  private dragged=false;
  private previous:Tile[]=[];
  private points:{tile:Tile;px:number;py:number}[]=[];
  active=false;
  tiles:Tile[]=[];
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
  select(tiles:Tile[]) {
    this.active=true;
    this.root.classList.add('removing');
    this.bar.hidden=false;
    this.tiles=tiles;
    this.status();
  }
  start(state:GameState, stage:Stage,x:number,y:number) {
    this.dragged=false;
    this.previous=this.tiles.slice();
    this.seed=stage.pickObject(state,x,y);
    this.select([]);
    stage.cam.yawV=stage.cam.pitchV=0;
    this.origin={x,y};
    this.points=[];
    for (const cell of Object.values(state.tiles)) {
      const lanes=cell.type==='belt'?paths(cell).reverse():[cell];
      for(const tile of lanes) {
        const alt=tile.type==='belt'?1.13+elevation(tile,.5):0;
        if(this.seed?.type==='belt' && tile.type==='belt') {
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
    if(this.seed) selected.set(this.seed.x+','+this.seed.y,this.seed);
    if(!this.seed || Math.hypot(x-this.origin.x,y-this.origin.y)>9) {
      for(const {tile,px,py} of this.points) {
        if(px<left || px>left+width || py<top || py>top+height) continue;
        const k=tile.x+','+tile.y;
        if(!selected.has(k)) selected.set(k,tile);
      }
    }
    this.tiles=[...selected.values()];
    this.status();
  }
  private status() {
    this.label.textContent=this.tiles.length?'已选 '+this.tiles.length+' 格':'拖动框选';
    this.bar.querySelector<HTMLButtonElement>('[data-action=select-segment]')!.hidden=
      !this.box.hidden || this.tiles.length!==1 || this.tiles[0].type!=='belt';
    this.confirm.disabled=!this.tiles.length || !this.box.hidden;
    this.bar.querySelector<HTMLButtonElement>('[data-action=move-group]')!.disabled=this.confirm.disabled;
  }
  toggle(tile?:Tile) {
    if(!tile) return;
    const i=this.tiles.indexOf(tile);
    if(i<0) this.tiles.push(tile); else this.tiles.splice(i,1);
    this.status();
  }
  finish(cancel:boolean) {
    this.box.hidden=true;
    this.points=[];
    if(cancel) this.tiles=this.previous;
    else if(!this.dragged && this.previous.length) {
      this.tiles=this.previous;
      this.toggle(this.seed);
    }
    this.previous=[];this.seed=undefined;
    if(!this.tiles.length) this.close();
    else this.status();
  }
  close() {
    this.active=false;
    this.root.classList.remove('removing');
    this.box.hidden=this.bar.hidden=true;
    this.tiles=[];
    this.points=[];
  }
}
