import type { GameState, Tile } from '../game';
import type { Stage } from '../render3d/stage';

export class Demolition {
  private box:HTMLElement;
  private bar:HTMLElement;
  private label:HTMLElement;
  private confirm:HTMLButtonElement;
  private origin={x:0,y:0};
  private points:{tile:Tile;px:number;py:number}[]=[];
  active=false;
  tiles:Tile[]=[];
  constructor(private root:HTMLElement) {
    root.insertAdjacentHTML('beforeend', `<div id="marquee" hidden></div>
      <div id="demolish" hidden><span></span><button data-action="cancel-remove">取消</button>
      <button data-action="move-group">移动</button><button data-action="confirm-remove">删除</button></div>`);
    this.box=root.querySelector('#marquee')!;
    this.bar=root.querySelector('#demolish')!;
    this.label=this.bar.querySelector('span')!;
    this.confirm=this.bar.querySelector('[data-action=confirm-remove]')!;
  }
  start(state:GameState, stage:Stage,x:number,y:number) {
    this.active=true;
    this.root.classList.add('removing');
    stage.cam.yawV=stage.cam.pitchV=0;
    this.origin={x,y};
    this.points=[];
    for (const tile of Object.values(state.tiles)) {
      const {px,py,visible}=stage.projectDir(tile.x,tile.y);
      if(!visible || px<0 || py<0 || px>innerWidth || py>innerHeight) continue;
      const hit=stage.pickTile(px,py);
      if(hit?.x===tile.x && hit.y===tile.y) this.points.push({tile,px,py});
    }
    this.box.hidden=false;
    this.bar.hidden=false;
    this.confirm.disabled=true;
    this.move(x,y);
  }
  move(x:number,y:number) {
    if(!this.active) return;
    const left=Math.min(x,this.origin.x)-5,top=Math.min(y,this.origin.y)-5;
    const width=Math.abs(x-this.origin.x)+10,height=Math.abs(y-this.origin.y)+10;
    Object.assign(this.box.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
    this.tiles=this.points.filter(p=>p.px>=left && p.px<=left+width && p.py>=top && p.py<=top+height).map(p=>p.tile);
    this.status();
  }
  private status() {
    this.label.textContent='已选 '+this.tiles.length+' 格';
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
    if(cancel || !this.tiles.length) this.close();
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
