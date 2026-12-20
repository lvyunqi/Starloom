import {field, gridNode, isPole, loadRatio, reach, type GridReport, type Region} from './game/powerGrid';
import type {Tile} from './game/types';

export function circuitReadout(region: Region) {
  const {supply, demand} = region;
  const dark = supply <= 0;
  const ratio = loadRatio(region);
  const margin = supply - demand;
  const kw = (value: number) => Math.round(value * 10) / 10 + ' kW';
  return {
    status: dark ? '无供电' : margin < 0 ? '供电不足' : '供电正常',
    dark, overload: margin < 0,
    load: dark ? '—' : Math.round(ratio * 100) + '%',
    arc: dark ? 0 : Math.min(100, ratio * 100),
    output: kw(supply), demand: kw(demand),
    balance: margin < 0 ? '缺口' : '余量', margin: kw(Math.abs(margin)),
  };
}

/** The top bar reports the global balance. Local outages remain visible in circuit HUDs. */
export function powerHeaderState(grid: GridReport): 'bad'|'warn'|'good' {
  const circuits=[...grid.regions,grid.offline];
  if(grid.total.demand>grid.total.supply+1e-6) return 'bad';
  if(circuits.some(r=>r.demand>r.supply+1e-6)) return 'warn';
  if(circuits.some(r=>r.demand>0&&r.supply>0&&r.demand/r.supply>=.85)) return 'warn';
  return 'good';
}

export function powerHeader(name: string, t: Tile) {
  return `<div class="ins-head">
    <svg class="power-mark" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 1 29 8.5v15L16 31 3 23.5v-15Z" fill="none" stroke="currentColor"/>
      <path d="M19 5 9 18h6l-2 9 10-14h-6Z" fill="currentColor"/>
    </svg>
    <span class="ins-name">${name}</span><span class="ins-pos">${t.x} · ${t.y}</span>
    <span class="power-state" data-dyn="power-status"></span>
    <button class="btn ghost ins-close" data-action="close-inspector" aria-label="关闭">✕</button>
  </div>`;
}

export function circuitHud(t: Tile) {
  const coverage = t.type === 'wind' || isPole(t.type) ? '直径 ' + 2*field(t.type) + ' 格' : '机身外 1 格';
  const range = gridNode(t) ? `供电${coverage}<i></i>互联 ${reach(t.type)} 格` : '充电端';
  return `<section class="circuit" aria-label="区域电网">
    <div class="power-gauge">
      <svg viewBox="0 0 100 100" fill="none" aria-hidden="true">
        <g transform="rotate(135 50 50)">
          <circle cx="50" cy="50" r="46" stroke="#8adeff88" stroke-width="4" stroke-dasharray="1 5.02"/>
          <circle cx="50" cy="50" r="39" pathLength="400" stroke="#4ba4c440" stroke-width="5" stroke-dasharray="300 400"/>
          <circle class="power-arc" cx="50" cy="50" r="39" pathLength="400" stroke="currentColor" stroke-width="5" stroke-dasharray="300 400"/>
          <circle cx="50" cy="50" r="33" pathLength="400" stroke="#8adeff66" stroke-dasharray="300 400"/>
        </g>
        <path d="M40 88h20M45 92h10" stroke="currentColor" stroke-width="2"/>
      </svg>
      <span>负载</span><strong data-dyn="load"></strong>
    </div>
    <div class="power-values">
      <b data-dyn="network"></b>
      <div><span>发电</span><strong data-dyn="output"></strong></div>
      <div><span>需求</span><strong data-dyn="demand"></strong></div>
      <div class="power-balance"><span data-dyn="balance"></span><strong data-dyn="margin"></strong></div>
    </div>
    <div class="power-range">${range}</div>
  </section>`;
}

export function updateCircuit(root: HTMLElement, region: Region, connected: boolean) {
  const info = circuitReadout(region);
  const card = root.querySelector<HTMLElement>('.circuit')!;
  const panel = root.querySelector<HTMLElement>('.power-hud')!;
  const set = (name: string, value: string) => {
    const el = panel.querySelector<HTMLElement>('[data-dyn="'+name+'"]')!;
    if (el.textContent !== value) el.textContent = value;
  };
  panel.classList.toggle('blackout', info.dark);
  panel.classList.toggle('strained', info.overload);
  panel.classList.toggle('critical', region.demand > 0 && region.demand >= 2*region.supply);
  card.querySelector('[data-dyn="load"]')!.classList.toggle('long', info.load.length > 5);
  card.classList.toggle('overload', info.overload);
  card.style.setProperty('--arc-offset', String(300 - 3 * info.arc));
  set('power-status', connected ? info.status : '未接入');
  set('network', connected ? '区域电网 · ' + region.nodes.length + ' 节点' : '未连接电网');
  for (const key of ['load','output','demand','margin','balance'] as const) {
    set(key, connected || key === 'balance' ? info[key] : '—');
  }
}
