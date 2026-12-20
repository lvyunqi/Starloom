import {glyph} from './cargoIcon';
import {distance} from './game/drops';
import {ITEMS} from './game/data';
import {mineralFields,remaining,type MineralField} from './game/mineralFields';
import type {GameState,GeneratedMap} from './game/types';
import type {Stage} from './render3d/stage';

/** Reusable, distance-culled labels. Updated at the existing 5 Hz HUD cadence. */
export class MineralHUD {
  private map?:GeneratedMap;
  private fields:MineralField[]=[];
  private labels:HTMLElement[]=[];
  private cargo:HTMLElement[]=[];
  private root=document.createElement('div');
  constructor(parent:HTMLElement){this.root.id='mineral-hud';this.root.setAttribute('aria-hidden','true');parent.prepend(this.root);}
  update(s:GameState,stage:Stage,hidden:boolean){
    this.root.hidden=hidden;
    if(hidden||!s._map)return;
    if(this.map!==s._map){this.map=s._map;this.fields=mineralFields(s._map);}
    const width=stage.canvas.clientWidth,height=stage.canvas.clientHeight;
    const pilot={x:stage.botFx,y:stage.botFy};
    let shown=0;
    const occupied:{x:number;y:number}[]=[];
    for(const d of s.drops??[]){
      if(Math.abs(d.y-pilot.y)>12||distance(pilot,d,stage.botAlt,d.alt)>135)continue;
      const p=stage.projectDir(d.x,d.y,d.alt+4);
      if(!p.visible||p.px<28||p.px>width-28||p.py<72||p.py>height-70)continue;
      const x=Math.round(p.px),y=Math.round(p.py);
      if(occupied.some(a=>Math.abs(a.x-x)<49&&Math.abs(a.y-y)<25))continue;
      occupied.push({x,y});
      const el=this.cargo[shown]??document.createElement('div');
      if(!this.cargo[shown]){
        this.cargo.push(el);el.className='drop-tag';this.root.append(el);
      }
      const sig=d.id+':'+d.count;
      if(el.dataset.stackId!==sig){
        el.dataset.stackId=sig;
        el.innerHTML=glyph(d.id)+' ×'+d.count;
      }
      el.hidden=false;el.style.transform='translate('+x+'px,'+y+'px)';
      if(++shown===10)break;
    }
    for(let i=shown;i<this.cargo.length;i++)this.cargo[i].hidden=true;
    const candidates=this.fields.map(f=>{
      const dx=Math.abs(f.x-stage.botFx),dy=f.y-stage.botFy;
      return {f,d:Math.hypot(Math.min(dx,s._map!.W-dx),dy)};
    }).filter(c=>c.d<24).sort((a,b)=>a.d-b.d);
    const placed:{x:number;y:number}[]=[];
    let count=0;
    for(const {f} of candidates){
      if(count===6)break;
      const p=stage.projectDir(f.x,f.y,9),n=remaining(s._map,f);
      if(!n||!p.visible||p.px<90||p.px>width-90||p.py<120||p.py>height-135)continue;
      const x=Math.round(p.px),y=Math.round(p.py);
      if(placed.some(q=>Math.abs(q.x-x)<150&&Math.abs(q.y-y)<45))continue;
      placed.push({x,y});
      const el=this.labels[count]??document.createElement('div');
      if(!this.labels[count]){this.labels.push(el);this.root.append(el);}
      el.hidden=false;el.style.transform='translate('+x+'px,'+y+'px)';
      const text=ITEMS[f.type].name+' · '+f.cells.length+' 矿点\n'+n.toLocaleString('zh-CN')+' 剩余';
      if(el.textContent!==text)el.textContent=text;
      count++;
    }
    this.labels.slice(count).forEach(el=>el.hidden=true);
  }
}
