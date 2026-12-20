import {ITEMS,MAP_W} from './game/data';
import {burn} from './game/expedition';
import {harvestByHand,inReach,oreTarget,treeTarget} from './game/harvest';
import {getMap} from './game/sim';
import type {GameState} from './game/types';
import type {Point} from './game/layout';
import type {Stage} from './render3d/stage';
import type {Music} from './music/player';

export class HarvestControl {
  private bar=document.createElement('button');
  private elapsed=0;
  private amount=0;
  constructor(root:HTMLElement,private stage:Stage,private music:Music,private toast:(message:string)=>void){
    this.bar.className='harvest-status';
    this.bar.hidden=true;
    this.bar.onclick=()=>this.stop();
    root.append(this.bar);
  }
  private get position(){return {x:this.stage.botFx,y:this.stage.botFy};}
  stop(){
    this.stage.harvesting=undefined;
    this.bar.hidden=true;
  }
  tap(s:GameState,cell:Point,px:number,py:number){
    const map=getMap(s),old=this.stage.harvesting;
    this.stop();
    const tree=this.stage.pickTree(px,py);
    const target=tree&&!s.felled?.[tree.k]?treeTarget(tree):oreTarget(map,cell);
    if(!target)return false;
    if(old&&old.x===target.x&&old.y===target.y)return true;
    if(this.stage.isAirborne()||!inReach(this.position,target)){
      this.toast('靠近目标并着陆后采集 · 78 m');
      return true;
    }
    this.stage.harvesting=target;
    this.elapsed=this.amount=0;
    this.bar.hidden=false;
    this.music.sound('laser');
    return true;
  }
  update(s:GameState,dt:number,interrupt:boolean){
    const t=this.stage.harvesting;
    if(!t)return;
    if(interrupt||this.stage.isAirborne()||!inReach(this.position,t))return this.stop();
    if(!burn(s,dt,.24)){this.toast('采集停止 · 能量耗尽');return this.stop();}
    const cycle=t.tree===undefined ? .85 : 1.15;
    this.elapsed+=dt;
    if(this.elapsed>=cycle){
      this.elapsed-=cycle;
      const result=harvestByHand(s,getMap(s),this.position,t);
      if(!result)return this.stop();
      this.amount+=result.count;
      if(result.left||t.tree!==undefined||!getMap(s).amounts?.[t.y*MAP_W+t.x]){
        this.toast(ITEMS[t.id].name+' +'+this.amount+(result.left?' · 背包已满，掉落 '+result.left+' 件':''));
        return this.stop();
      }
      this.music.sound('laser');
    }
    const label=ITEMS[t.id].name+'  +'+this.amount+'　·　停止采集';
    if(this.bar.textContent!==label)this.bar.textContent=label;
    this.bar.style.setProperty('--progress',this.elapsed/cycle*100+'%');
  }
}
