import {materials,processes,tones,type ExtraItem} from './game/industry';
import type { BuildingId, ItemId } from './game/types';

// Starloom HUD artwork, on a 32-unit grid. Keep all paint local to the shapes
// so any number of copies can share a page without SVG fragment identifiers.
const ink = '#08131F';
const slate = '#51627A';
const steel = '#8BA1B8';
const silver = '#CDD9E5';
const light = '#F5FAFF';
const ice = '#63D4FF';
const amber = '#FFB347';
const brass = '#E7C36D';
const mint = '#61D6BB';
const gold = '#FFEDAC';

function wrap(...layers: string[]): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" class="ico" aria-hidden="true" focusable="false" viewBox="0 0 32 32" stroke-linejoin="round" stroke-linecap="round">${layers.join('')}</svg>`;
}

function path(fill: string, d: string, stroke?: string, width = 2): string {
  const edge = stroke ? ` stroke="${stroke}" stroke-width="${width}"` : '';
  return `<path fill="${fill}" d="${d}"${edge}/>`;
}

function line(stroke: string, d: string, width = 2): string {
  return path('none', d, stroke, width);
}

function circle(fill: string, cx: number, cy: number, r: number): string {
  return `<circle fill="${fill}" cx="${cx}" cy="${cy}" r="${r}"/>`;
}

// Mix the lower-right faces with 24% deep space over the material beneath.
function shade(d: string): string {
  return `<path fill="#04070F" fill-opacity=".24" d="${d}"/>`;
}

function group(transform: string, ...layers: string[]): string {
  return `<g transform="${transform}">${layers.join('')}</g>`;
}

// Six wide teeth and a counter-wound bore. Also used for the assembler's gears.
const cog = 'M13 2H19L20 6.5Q22 7 23 8.5L27 7L30 12L26 15V17L30 20L27 25L23 23.5Q22 25 20 25.5L19 30H13L12 25.5Q10 25 9 23.5L5 25L2 20L6 17V15L2 12L5 7L9 8.5Q10 7 12 6.5Z M11 16a5 5 0 1 0 10 0a5 5 0 1 0-10 0Z';

function itemGlyphs(tiny: boolean): Record<Exclude<ItemId,import('./game/types').Fabricated>, string> {
  const detail = (layer: string) => tiny ? '' : layer;
  const copperBar = path('#F4A05C', 'M3 25L5 18L9 6H15L16 14L13 25Z')
    + shade('M3 25L5 18H11L15 6L16 14L13 25Z')
    + path('#A65831', 'M11 18L15 6L16 14L13 25Z')
    + detail(line('#FFE0AE', 'M7 16L10 8'));

  // Preserve a square front face for the four different cutouts, even at 16px.
  function matrix(color: string, top: string, symbol: string): string {
    return wrap(
      path(color, 'M3 9L9 3H29V23L23 29H3Z'),
      path(top, 'M3 9L9 3H29L23 9Z'),
      shade('M23 9L29 3V23L23 29Z'),
      detail(line(light, 'M6 8L10 4H16')),
      symbol,
    );
  }

  const art=Object.fromEntries([
    ...Object.entries(materials).map(([id,[,color]])=>[id,wrap(
      path(color,id==='titanium_ore'?'M3 21L8 7L19 3L28 14L23 27L10 29Z':'M16 2C13 9 5 14 5 20A11 11 0 0027 20C27 14 19 9 16 2Z'),
      line(light,'M10 19Q10 23 14 24',2),shade('M16 5Q34 24 15 30Q23 24 16 5')
    )]),
    ...Object.entries(processes).map(([id,r],i)=>{
      const c=tones[r.stage];
      if(id==='hydrogen'||id==='naphtha'||id==='acid'||id==='sulfuric'||id==='deuterium'){
        const fluid={hydrogen:ice,naphtha:amber,acid:mint,sulfuric:'#ede365',deuterium:'#9990ff'}[id];
        return [id,wrap(path(fluid,'M16 2Q5 16 5 20A11 11 0 0027 20Q27 16 16 2'),line(ink,'M11 22Q13 27 19 26',2),circle(light,13,16,2))];
      }
      if(id==='graphene')return [id,wrap(...[0,8,16].map(y=>path(mint,`M2 ${8+y}l14 -6l14 6l-14 6Z`)),line(ink,'M8 7L16 11L23 7',1.6))];
      if(id==='drone'||id==='airframe')return [id,wrap(path(id==='drone'?mint:c,'M2 19L13 11L16 2L19 11L30 19V24L19 20L18 29H14L13 20L2 24Z'),line(light,'M16 10V22',2))];
      if(id==='freighter'||id==='hold')return [id,wrap(path(gold,'M8 7L16 3L24 7V25H8Z'),path(ink,'M10 10H22V21H10Z'),line(light,'M13 11V20M19 11V20',2),id==='freighter'?path(mint,'M2 25V15L7 10V27ZM30 25V15L25 10V27ZM10 27H22L16 31Z'):'')];
      if(id==='rocket') return [id,wrap(path(c,'M10 16V11Q11 6 16 1Q21 6 22 11V16L28 24L21 22H11L4 24Z'),circle(ink,16,12,4),circle(light,15,11,2),path('#ff9355','M12 24H20L16 31Z'))];
      if(id==='lens') return [id,wrap(circle(c,16,16,13),circle(ink,16,16,10),circle('#6b91da',16,16,8),line(light,'M11 15Q11 10 17 10M2 22L30 10',2))];
      if(id==='warp') return [id,wrap(path(c,'M1 17L18 2L13 13L31 10L13 30L18 19Z'),line(light,'M8 16L23 14',2))];
      if(id==='panel') return [id,wrap(path(c,'M8 5H31L24 27H1Z'),line(ink,'M6 12H28M4 20H26M16 5L9 27M23 5L16 27',1.7))];
      if(id==='rod'||id==='fuel') return [id,wrap(path(ink,'M10 3H22V29H10Z'),path(c,'M8 2H24V7H8ZM8 25H24V30H8ZM12 9H20V23H12Z'),line(light,'M14 11V20',2))];
      if(id==='green_matrix') return [id,matrix('#48ca91','#99edcd',circle(light,13,18,4))];
      const shapes=['M4 9L13 3H27V23L19 29H4Z','M16 2L29 10V22L16 30L3 22V10Z','M16 2L30 16L16 30L2 16Z','M10 3H22L26 9V23L22 29H10L6 23V9Z'];
      return [id,wrap(path(c,shapes[i%4]),shade('M6 23L25 9V22L19 28H9Z'),circle(ink,16,16,8),
        line(light,['M12 16H20M16 12V20','M12 19L16 12L20 19Z','M11 14H21M11 18H21','M12 17L15 20L20 12','M14 12V20M18 12V20','M11 16L16 11L21 16L16 21Z','M12 19L20 13'][Math.floor(i/4)%7],2))];
    })
  ]) as Record<ExtraItem,string>;
  return {
    ...art,
    iron_ore: wrap(
      path('#9DB1C5', 'M2 23L5 12L13 4L19 8L22 20L15 26L9 25L6 26Z'),
      path('#C9D9E8', 'M2 23L5 12L13 4L10 15Z'),
      shade('M13 4L19 8L22 20L15 26L10 15Z'),
      detail(line(light, 'M6 13L11 8')),
      path('#9DB1C5', 'M12 25L17 15L24 11L27 16L28 25L24 28L20 27L17 28Z', ink),
      shade('M24 11L27 16L28 25L24 28L20 20Z'),
      path('#D7E6F4', 'M12 25L17 15L24 11L20 18Z'),
    ),
    copper_ore: wrap(
      path(mint, 'M2 18L7 13L10 8L18 5L23 11L29 14L30 22L24 27L15 26L11 28L4 25Z'),
      path('#DD8A4F', 'M2 17L6 12L10 12L11 7L18 4L24 8L23 13L28 14L28 21L22 24L17 23L11 26L5 23Z'),
      shade('M2 17L9 18L11 26L5 23Z M18 4L24 8L23 13L19 15Z M17 23L22 17L28 14V21L22 24Z'),
      path('#FFB36C', 'M9 13L18 10L21 19L12 22Z', '#994C2A'),
      detail(line('#FFDFAC', 'M11 15L16 13')),
    ),
    wood: wrap(
      path('#97562e','M3 17L18 5L26 7L29 15L13 28L5 26Z',ink),
      path('#c28249','M3 17L18 5L26 7L11 19Z'),
      line('#562f20','M15 22L27 12M9 15L20 7'),
      path('#f7cd88','M3 17L11 18L14 26L7 28L3 24Z',ink),
      detail(line('#a36438','M7 21L9 21L10 24L7 24Z')),
    ),
    coal: wrap(
      path('#6E7A8F', 'M3 22L4 11L12 5L20 7L24 17L15 26L8 25Z'),
      path('#47536A', 'M3 22L4 11L12 15L15 26L8 25Z'),
      path('#202933', 'M12 15L20 7L24 17L15 26Z'),
      path('#6E7A8F', 'M11 25L14 16L23 12L29 17L28 24L21 28Z', ink),
      path('#344057', 'M11 25L18 20L29 17L28 24L21 28Z'),
      detail(path('#4C596E', 'M18 20L21 28L11 25Z')),
      line('#B6CDE4', 'M4 16L5 11L12 5L17 6M13 19L15 16L23 12L28 16', tiny ? 3 : 2),
    ),
    stone: wrap(
      path('#B1A894', 'M3 22L9 19H27L30 22L28 27H3Z'),
      shade('M3 23H26L30 22L28 27H3Z'),
      path('#B1A894', 'M3 14L8 11H23L27 14L25 20H3Z', ink),
      path('#D6CDB9', 'M3 14L8 11H23L27 14L19 16H3Z'),
      path('#B1A894', 'M3 8L10 4H19L24 7L22 12H3Z', ink),
      path('#E8DFCC', 'M3 8L10 4H19L24 7L17 9H3Z'),
      detail(path('#878174', 'M17 9L24 7L22 12H17Z M19 16L27 14L25 20H19Z')),
    ),
    iron_ingot: wrap(
      path(silver, 'M2 25L5 13L12 7H27L30 19L23 25Z'),
      path('#E8EEF8', 'M5 13L12 7H27L20 13Z'),
      shade('M20 13L27 7L30 19L23 25Z'),
      detail(line(light, 'M8 12L13 8H19')),
      path(slate, 'M9 16H16V23H9Z'),
      detail(path(steel, 'M11 18H16V23H11Z')),
    ),
    copper_ingot: wrap(copperBar, group('translate(14 0)', copperBar)),
    magnet: wrap(
      path('#EC6B6B', 'M4 5H12V17A4 4 0 0 0 20 17V5H28V17A12 12 0 0 1 4 17Z'),
      shade('M24 5H28V17A12 12 0 0 1 6 23.6Q24 31 24 16Z M9 5H12V17L9 19Z'),
      path(silver, 'M4 4H12V12H4Z M20 4H28V12H20Z'),
      detail(path(light, 'M4 4H12V7H4Z M20 4H28V7H20Z')),
      line('#762F42', 'M5 12H11M21 12H27'),
    ),
    steel: wrap(
      path(steel, 'M3 12L15 4H29V9L24 12V16H29V21L17 29H3V24L8 21V17H3Z'),
      shade('M12 17L17 16L29 8L24 12V16L12 24Z M17 24L29 16V21L17 29Z'),
      path('#B9CDDF', 'M3 12L15 4H29L17 12Z M12 24L24 16H29L17 24Z'),
      path(silver, 'M3 12H17V17H12V24H17V29H3V24H8V17H3Z'),
      detail(line(light, 'M6 11L15 5H21')),
    ),
    graphite: wrap(
      line('#757D8B', 'M7 26L18 15M15 22L26 11M6 17L17 6', 8),
      line('#99A2B2', 'M6 17L17 6M15 22L26 11', 6),
      detail(line('#CFD7E4', 'M9 12L16 5')),
      path('#34404D', 'M8 9L12 5Q21 7 27 16L23 20Q18 11 8 9Z'),
      circle('#99A2B2', 7, 26, 4), circle('#99A2B2', 15, 22, 4), circle('#99A2B2', 6, 17, 4),
      circle('#263244', 7, 26, 2.5), circle('#263244', 15, 22, 2.5), circle('#263244', 6, 17, 2.5),
    ),
    silicon: wrap(
      path('#63D4E7', 'M9 27A13 13 0 1 1 23 27Z'),
      shade('M9 27Q26 24 27 9A13 13 0 0 1 23 27Z'),
      line('#226A87', tiny ? 'M16 5V26M5 16H27' : 'M12 5V26M20 5V26M5 12H27M5 20H27'),
      detail(line(light, 'M18 13L23 8', 3)),
    ),
    glass: wrap(
      `<path fill="#63D4FF" fill-opacity=".2" stroke="#63D4FF" stroke-width="2" d="M3 12L16 3L29 12L16 21Z"/>`,
      `<path fill="#C4EBF4" fill-opacity=".25" stroke="#C4EBF4" stroke-width="${tiny ? 3 : 2}" d="M3.5 20L16 11L28.5 20L16 28.5Z"/>`,
      detail(line(light, 'M10 21L17 16')),
    ),
    gear: wrap(
      path(brass, cog),
      shade('M2 20Q19 32 26 15V17L30 20L27 25L23 23.5Q22 25 20 25.5L19 30H13L12 25.5Q10 25 9 23.5L5 25Z'),
      detail(line('#FFF1B6', 'M9 14Q10 10 14 9')),
    ),
    coil: wrap(
      line('#FFB95C', 'M4 26H8L10 20M22 12L24 6H28', 3),
      path(slate, 'M2 11H30V21H2Z'),
      path('#263244', 'M2 16H30V21H2Z'),
      line('#9D532F', 'M10 22Q7 16 11 10M16 22Q13 16 17 10M22 22Q19 16 23 10', 6),
      line('#FFB95C', 'M9 21Q7 15 11 9M15 21Q13 15 17 9M21 21Q19 15 23 9', 4),
      detail(line(gold, 'M9 13L11 9')),
    ),
    circuit: wrap(
      path('#5AD092', 'M3 10L10 3H29V29H3Z'),
      shade('M3 29L6 26H26V6L29 3V29Z'),
      line('#19624A', 'M16 14V8H24M16 18V24H8', 5),
      line('#FFB95C', 'M16 14V8H24M16 18V24H8', tiny ? 3 : 2.5),
      path(silver, 'M21 5H27V11H21Z M5 21H11V27H5Z'),
      path(ink, 'M10 10H22V22H10Z'),
      detail(path('#29455C', 'M12 12H19V19H12Z')),
      detail(line(light, 'M5 11L11 5')),
    ),
    solar_sail: wrap(
      path(gold, 'M15 2V15H2Q10 10 15 2Z'),
      path('#FFDA70', 'M17 2Q22 10 30 15H17Z'),
      path('#FAD17B', 'M2 17H15V30Q10 22 2 17Z'),
      path('#FFEDAC', 'M17 17H30Q22 22 17 30Z'),
      detail(shade('M17 17H30Q22 22 17 30Z')),
      circle(light, 16, 16, tiny ? 2 : 2.5),
    ),
    blue_matrix: matrix('#4EA8FF', '#97D9FF', line(ink, 'M6 19Q9.5 10 13 19T20 19', tiny ? 3.5 : 3)),
    red_matrix: matrix('#FF6077', '#FF9098', path(ink, 'M12 11H19L14 17H20L9 27L12 20H6Z')),
    yellow_matrix: matrix('#FFD34D', '#FFEDAC', line(ink, 'M13 13L20 24H6Z', tiny ? 3.5 : 3)),
    purple_matrix: matrix('#C68BFF', '#E4C1FF', path(ink, 'M6 12H12V18H6Z M14 12H20V18H14Z M6 20H12V26H6Z M14 20H20V26H14Z')),
  };
}

const blade = path('#B9E6F7', 'M14 15Q10 10 12 2Q17 7 17 14Z')
  + shade('M12 2Q17 7 17 14L15 13Z');

const buildings: Record<BuildingId, string> = {
  thermal:wrap(path('#707F91','M7 27H25L22 17H10Z'),path('#263244','M11 19H21L23 25H9Z'),path('#FF9F54','M14 20Q10 15 15 10Q15 14 19 15Q22 10 19 5Q27 13 22 19Z'),line(silver,'M7 28H25',2)),
  nuclear:wrap(path('#788DA5','M9 28V13H23V28Z'),circle('#263244',16,16,5),path('#76D7E6','M15 9Q12 4 16 2Q20 6 17 10Z'),line(silver,'M6 28H26',2)),
  fusionPlant:wrap(path('#8299B0','M6 28V16L11 11H21L26 16V28Z'),circle('#263244',16,19,8),circle('#85DFFF',16,19,5),path('#FFCF6B','M16 14Q11 19 16 24Q21 19 16 14Z')),
  tank:wrap(path('#8DA5B9','M6 7H26V27H6Z'),path('#182B3E','M9 10H23V24H9Z'),path('#62CDE2','M10 18Q16 13 22 18V23H10Z'),line('#D8E9F1','M6 13H9M23 13H26M6 21H9M23 21H26',2)),
  belt: wrap(
    path(slate, 'M2.5 21L7 9L28 6V20L24 25L2.5 28Z'),
    path('#263244', 'M2.5 21L7 9L28 6L24 18Z'),
    shade('M24 18L28 6V20L24 25Z'),
    line('#C4EBF4', 'M7 9L27 6M3.5 21L23 18'),
    path(ice, 'M9 11L13 10.5L16 14L11 18L7 18.5L12 14Z M17 10L20 9.5L23 13L19 17L15 17.5L19 13Z'),
    circle(steel, 6, 24, 1.5), circle(steel, 21, 22, 1.5),
  ),
  launchpad:wrap(path(silver,'M11 20V10L16 2L21 10V20L26 26L18 23H14L6 26Z'),circle(ink,16,13,3),line(amber,'M14 25V29M18 25V29M3 29H29',2)),
  exchange:wrap(path(steel,'M5 5H13V2H19V5H27V29H5Z'),path(ink,'M8 8H24V26H8Z'),path(amber,'M18 8L10 18H15L13 25L22 14H17Z')),
  well:wrap(line(silver,'M4 28L13 4H19L28 28M10 12L23 20H9L20 12Z',2),line(amber,'M16 5V25M3 28H29',3),circle(ice,16,5,2)),
  refinery:wrap(path(slate,'M3 29V8H12V29ZM18 29V3H26V29Z'),line(silver,'M7 7V4H22V7M11 18H19M2 29H30',2),line(amber,'M3 13H12M3 21H12M18 9H26M18 16H26M18 23H26',3)),
  chemical:wrap(path(silver,'M10 2H22V6H20V12L30 26L28 30H4L2 26L12 12V6H10Z'),path(mint,'M11 19H21L26 26H6Z'),circle(ink,16,15,2)),
  separator:wrap(circle(slate,16,16,14),circle(ink,16,16,10),line(ice,'M6 16H26M16 6V26M8 9L24 23M24 9L8 23',2),circle(light,16,16,4)),
  pump: wrap(
    path(steel,'M4 26V12H9V21H25V26Z M15 8V4H28V10H22V17H15Z'),
    circle(slate,15,16,10),circle(ice,15,16,8),
    path('#19749a','M15 9Q5 22 15 22Q25 22 15 9Z'),
    line(ice,'M3 29H28'),
  ),
  miner: wrap(
    path(amber, 'M4 26L6 6L11 5L9 26Z M21 5H26L28 26H23Z'),
    shade('M7 26L9 6H11L9 26Z M23 5H26L28 26H25Z'),
    path(slate, 'M2 29V24L6 21H11L12 29Z M20 29L21 22L25 20L30 24V29Z'),
    path(steel, 'M2 24L6 21H11L9 24Z M21 22L25 20L30 24H24Z'),
    path(amber, 'M4 5L8 2H26L28 8L25 10H4Z'),
    path('#FFE59B', 'M4 5L8 2H26L23 5Z'),
    shade('M23 5L26 2L28 8L25 10H23Z'),
    path(slate, 'M12 7H20V14H12Z'),
    path(silver, 'M11 12H21V20L16 28L11 20Z'),
    shade('M18 12H21V20L16 28Z'),
    line(slate, 'M11 17L21 13M12 22L21 18', 2.5),
  ),
  smelter: wrap(
    path(steel, 'M21 17V3H27V18Z'),
    shade('M24 3H27V17H24Z'),
    path('#FF8657', 'M20 2H28V6H20Z'),
    path(slate, 'M4 23L8 9L18 7L25 11L29 25L24 29H3Z'),
    path('#FF8657', 'M3 25L8 9H19L24 25Z'),
    path(silver, 'M6 8L11 6H20L23 10L19 12H6Z'),
    shade('M19 9L23 7V10L19 12Z M19 12L25 11L29 25L24 27Z'),
    path('#263244', 'M6 26V21A7.5 7.5 0 0 1 21 21V26Z'),
    path('#FF792E', 'M8 25V21A5.5 5.5 0 0 1 19 21V25Z'),
    path(gold, 'M11 25Q9 22 13 18Q13 21 16 20Q18 23 16 25Z'),
    path(steel, 'M3 25H24V29H3Z'),
  ),
  assembler: wrap(
    path('#78ACFF', 'M3 16L9 12H24L28 16V25L23 29H3Z'),
    path('#BBD7FF', 'M3 16L9 12H24L20 16Z'),
    path('#1F4FA8', 'M20 16L24 12L28 16V25L23 29H20Z'),
    path(slate, 'M3 26H22V29H3Z'),
    line(slate, 'M7 15L10 6L19 5L23 9', 6),
    line(silver, 'M6 14L9 5H19L23 9', 4),
    circle(amber, 9, 6, 3),
    path(ink, 'M5 19H12V23H5Z'),
    line(ice, 'M7 21H10'),
    circle('#263244', 16, 15, 5.5), circle('#263244', 23, 23, 6.5),
    group('translate(11.2 10.2) scale(.3)', path(silver, cog)),
    group('translate(15.5 15.5) scale(.48)', path(brass, cog)),
  ),
  lab: wrap(
    path(slate, 'M5 28L8 23Q16 20 24 23L27 28Q16 32 5 28Z'),
    path(steel, 'M6 26L8 23Q16 20 24 23L26 26Q16 29 6 26Z'),
    line(ice, 'M12 26H20'),
    line('#368BAE', 'M5 19C4 14 17 6 24 6Q27 6 27 8', 2),
    path('#C68BFF', 'M7 11Q7 7 11 5L15 3Q19 2 22 5Q25 7 25 11V15Q25 19 19 22H12Q7 21 7 16Z'),
    path('#E3C3FF', 'M7 10Q7 7 11 5L15 3Q19 2 22 5L24 7L18 11Z'),
    shade('M18 11L24 7L25 11V15Q25 19 19 22Z'),
    circle(light, 12, 9, 2),
    line('#13648E', 'M5 19C6 26 26 14 27 8', 4),
    line(ice, 'M5 19C6 26 26 14 27 8', 2.5),
  ),
  pole: wrap(path(silver,'M12 29L15 6H17L20 29Z'),line(steel,'M5 10H27',3),line(amber,'M7 6V10M25 6V10',3),circle(ice,16,5,2)),
  pylon: wrap(line(silver,'M9 29L16 4L23 29M12 19L21 25H11L20 19M4 10H28M7 16H25',2),line(ice,'M5 10V6M27 10V6M8 16V13M24 16V13',3),circle(light,16,4,2)),
  spaceRelay: wrap(path(steel,'M5 29L11 19L14 7H18L21 19L27 29Z'),line(gold,'M4 21Q16 26 28 21M3 12Q16 19 29 12L26 8Q16 4 6 8Z',2),circle(ice,16,9,4),circle(light,16,8,2)),
  wind: wrap(
    path(slate, 'M8 29L12 26H20L24 29Q16 31 8 29Z'),
    path(silver, 'M13 28L15 14H17L19 28Z'),
    shade('M16 14H17L19 28H16Z'),
    blade, group('rotate(120 16 15)', blade), group('rotate(240 16 15)', blade),
    circle(slate, 16, 15, 4.5), circle(amber, 16, 15, 3.5),
    circle(light, 15, 14, 1),
  ),
  solar: wrap(
    path(steel, 'M10 29L15 25V18H20V25L24 29Z'),
    shade('M17 18H20V25L24 29H17Z'),
    circle('#FFDA70', 9, 10, 5),
    line('#FFDA70', 'M9 3V5M3 10H5M4 4L6 6M14 5L16 3'),
    path(slate, 'M4 20L11 11L29 8V12L24 24L4 26Z'),
    path('#629FFF', 'M4 22L10 10L29 8L23 20Z', silver),
    path('#2F7BF0', 'M4 22L7 16L16.5 15L13.5 21Z M16.5 15L19.5 9L29 8L26 14Z'),
    line('#152C55', 'M7 16L26 14M19.5 9L13.5 21'),
    path(light, 'M10 5L11.5 9L15 10L11 11.5L10 15L8.5 11L5 10L9 9Z'),
  ),
  tower: wrap(path('#7892ab','M10 27L13 5H19L22 27Z'),path(mint,'M3 8H29L24 13H8Z M3 16H29L24 21H8Z M5 25H27V29H5Z'),circle(light,16,4,2)),
  relay: wrap(path('#95acc9','M10 29L14 3H18L22 29Z'),path(gold,'M4 6H28L23 10H9Z M3 13H29L24 17H8Z M2 20H30L25 24H7Z M4 27H28V30H4Z'),circle(light,16,2,2)),
  storage: wrap(path('#7A91A8', 'M4 7H28V27H4Z'), path('#B9E6F7','M7 10H25V24H7Z'), line('#263244','M4 14H28M16 7V27')),
  ejector: wrap(
    path(slate, 'M3 25Q3 20 14 20Q25 20 25 25V27Q14 33 3 27Z'),
    path(steel, 'M3 25Q3 20 14 20Q25 20 25 25Q14 30 3 25Z'),
    path('#263244', 'M6 24L10 17H17L21 25H6Z'),
    group('rotate(32 13 22)',
      path('#C6DCFF', 'M8 22V7L13 3L18 7V22Z'),
      path(slate, 'M11 7H15V21H11Z'),
      line('#FFCE66', 'M8 20V7M18 20V7', 3),
      path(ice, 'M6 13Q13 16 20 13V17Q13 20 6 17Z', ink),
      path(gold, 'M13 -1L18 5L13 11L8 5Z'),
      path('#FFCE66', 'M13 -1L18 5L13 11Z'),
    ),
    circle(slate, 12, 22, 5), circle('#C6DCFF', 12, 22, 3), circle(ice, 12, 22, 1.5),
  ),
};

function factoryIcon(id:string){
  const base=id.startsWith('kit_')?id.slice(4):/^(belt|sorter|smelter|assembler)_[23]$/.test(id)?id.slice(0,-2):null;
  if(!base)return;
  const svg=base==='sorter'?'<svg class="ico" viewBox="0 0 32 32"><path fill="#68ddc5" d="M2 24h8v5H2zM22 3h8v5h-8zM4 21L23 6l4 5L8 26z"/></svg>':buildings[base as BuildingId];
  if(id.startsWith('kit_'))return svg;
  const grade=id.endsWith('3')?'III':'II';
  return svg.replace('</svg>','<rect x="15" y="18" width="17" height="14" rx="3" fill="#071521"/><text x="23.5" y="29" text-anchor="middle" fill="'+(grade==='III'?'#ffba55':'#62eaff')+'" font-size="12" font-weight="900">'+grade+'</text></svg>');
}
const items = itemGlyphs(false);
const tinyItems = itemGlyphs(true);

/** Inline building glyph. CSS controls the rendered size. */
export function buildingIcon(id: BuildingId): string {
  return buildings[id];
}

/** Inline item glyph for inventory and recipes. */
export function itemIcon(id: ItemId): string {
  return factoryIcon(id) ?? items[id as keyof typeof items];
}

/** Simplified item glyph for 16px cost chips. */
export function tinyItemIcon(id: ItemId): string {
  return factoryIcon(id) ?? tinyItems[id as keyof typeof tinyItems];
}
