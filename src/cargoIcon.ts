import {buildingIcon,itemIcon} from './iconKit';
import {isKit} from './game/inventory';
import type {BuildingId,ItemId} from './game/types';
export const glyph=(id:string)=>id==='sorter'?'<svg class="ico" viewBox="0 0 32 32"><path fill="#68ddc5" d="M3 24h7v4H3zm19-20h7v4h-7zM5 20l17-13 4 5L9 25z"/><circle cx="16" cy="16" r="5" fill="#ffbe63" stroke="#172b39" stroke-width="2"/></svg>':isKit(id)?buildingIcon(id as BuildingId):itemIcon(id as ItemId);
