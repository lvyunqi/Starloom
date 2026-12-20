import {glyph} from './cargoIcon';
import {ITEMS} from './game/data';
import {equipment,isKit,STACK} from './game/inventory';
import type {ItemId} from './game/types';

type Interaction =
  | {kind:'storage';layer:number}
  | {kind:'discard';selected:string};

function attributes(mode:Interaction|undefined,id:string,offset:number) {
  if(!mode)return 'disabled';
  if(mode.kind==='storage'){
    // StoragePanel handles pointer gestures on both sides. Kits live outside the material inventory.
    return isKit(id)?'disabled':`data-stack="${id}:${mode.layer}:${offset}"`;
  }
  const key=id+':'+offset;
  return `data-action="pick-stack" data-id="${key}" aria-pressed="${key===mode.selected}"`;
}

export function slots(inv:Record<string,number|undefined>,capacity:number,mode?:Interaction) {
  const cells:string[]=[];
  for(const [id,n] of Object.entries(inv)){
    const name=isKit(id)?equipment[id].name:ITEMS[id as ItemId]?.name;
    if(!name||!n)continue;
    for(let offset=0;offset<n && cells.length<256;offset+=STACK){
      const attr=attributes(mode,id,offset);
      cells.push('<button class="slot" title="'+name+'" '+attr+'>'+glyph(id)+'<b>'+Math.min(STACK,n-offset)+'</b></button>');
    }
  }
  return '<div class="slots">'+cells.join('')+'<span class="slot"></span>'.repeat(Math.max(0,capacity-cells.length))+'</div>';
}
