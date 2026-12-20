// Regenerate with npm run balance. All counts come from the shipped simulation.
import {readFileSync,writeFileSync} from 'node:fs';
import {TECHS,TECH_REQUIRES,BUILDINGS,ITEMS,RECIPES,INDUSTRY_RATE,INDUSTRY_UPGRADE_COST,HAND_RECIPES,INDUSTRY_RECIPE_TIER,FLIGHT_TIERS,BELT_SPEED,BELT_GAP} from '../src/game/data';
import {ATMOSPHERE_HEIGHT,clearsGravity,BURST_FACTOR,IDLE_MW,CRUISE_MW,flightStep,stopped} from '../src/game/flight';
import {generateGalaxy} from '../src/game/galaxy';
import {planetDistanceAU} from '../src/game/astronomy';
import {specs,fleetRate,launchMJ,systemSpeed,droneSpeed} from '../src/game/freight';
import {campaign,shell,planLine,researchOrder,addOrder} from '../src/game/balance';
import {cargoLimit,tripSeconds,warpAUPerSecond,fuelMJ,requirements,distanceAU,goal} from '../src/game/expedition';
import {PAD_TIME,ROCKET_AU_PER_SECOND,recipeRate,logisticsRates,tiers,sorterPower,machinePower,MINER_TIME,EJECTOR_TIME,STEP} from '../src/game/rates';
import {equipment,kitSeconds} from '../src/game/inventory';
import type {Range,Kit,ItemId,Inventory,RecipeId,TechId} from '../src/game/types';

const out:string[]=[];
const p=(s:string)=>out.push(s.trim(),'');
function table(header:string,rows:(string|number)[][]){
  out.push('|'+header+'|','|'+header.split('|').map(()=>'---').join('|')+'|');
  for(const r of rows){
    if(r.length!==header.split('|').length)throw Error(header+' / '+r);
    out.push('|'+r.join('|')+'|');
  }
  out.push('');
}
const fmt=(n:number)=>+n.toFixed(3);
const names=(x:Inventory)=>Object.entries(x).map(([id,n])=>ITEMS[id as ItemId].name+'×'+fmt(n)).join('、')||'—';
const tech=(id:TechId)=>TECHS.find(t=>t.id===id)!.name;
const rank=['','I','II','III'];
const ids=Object.keys(RECIPES) as RecipeId[];
const sources:Partial<Record<ItemId,string>>={iron_ore:'固矿',copper_ore:'固矿',wood:'机甲伐木',coal:'固矿',stone:'固矿',titanium_ore:'固矿',water:'岸边无限抽取',oil:'有限油井',lodestone:'射电脉冲星系岩星',prism_ore:'蓝巨星系热岩星'};
const base=requirements(shell),all=campaign(),g=generateGalaxy();
const order={rocket:goal.rockets,panel:goal.panels};
const sets=tiers.map(t=>planLine(order,40,t));
const recipeTech=(id:RecipeId)=>TECHS.find(t=>t.unlocks.recipes?.includes(id))?.name??'开局';
const minTier=(id:RecipeId)=>INDUSTRY_RECIPE_TIER[id]??1;
const byTech=ids.slice().sort((a,b)=>TECHS.findIndex(t=>t.unlocks.recipes?.includes(a))-TECHS.findIndex(t=>t.unlocks.recipes?.includes(b)));

p('# 星茧 1.23 · 工业配平与工程账本');
p('运行 `npm run balance` 从游戏数据重算。表中时间均为模拟秒，物料为离散批次，数值最多保留三位小数。全部 '+Object.keys(ITEMS).length+' 种物料、'+ids.length+' 条自动配方、'+Object.keys(equipment).length+' 种建造件与 '+TECHS.length+' 项科技逐项列在下方。');
p('## 从第一批氢到两层星茧');
p('1. 起步用铁矿烧制磁铁，铜锭绕制磁线圈。开局材料足以造风机、熔炉和矿机。研究自动装配和矩阵研究站后生产蓝矩阵。\n2. 交付 8 蓝矩阵与 4 钢，研究油气精炼。井产 60 原油/分，可供两座 I 级炼油厂。联产的两个出口必须分流。早期一座联产厂、一座裂解厂、0.6 台石墨炉和 1.5 台研究站，稳态每分钟用 30 原油、30 煤生产 15 红矩阵。实际放 1 炉、2 站，间歇生产。若工厂还要树脂，保留轻质油，减少裂解，增加煤制石墨。\n3. 红矩阵解锁流体化工，树脂与钢材制黄矩阵。II 级工艺后加工钛、金刚石、硫酸、碳材料和半导体，晶片进入芯片、紫矩阵和处理器。\n4. III 级工业进入氘富集和聚变。先做聚变棒、引力透镜与曲率芯再跨星系，首航不需要稀有矿。时空矩阵、天然磁石和辉光晶矿共同开启系外材料工程。\n5. 100 枚独立太阳帆形成首层。外层只装填 40 枚火箭，每枚带 6 板。每板用两枚帆织成反射薄膜，另需桁架和两片光电薄片。研究消耗的太阳帆另列。');
p('## 总预算与运输');
p('工程净需求为 '+names(shell)+'。只算两层的工程组件时，联产 '+base.refine+' 批，加氢 '+base.treat+' 批，电解 '+base.split+' 批。全科技另需 '+names(researchOrder())+'。科研串行共 '+all.researchSeconds+' 秒，可与生产重叠。');
p('全流程合并科研、两层工程和最低系外任务，包含母星及两个外站共 3 座星际塔与 1 枚可复用货运火箭。先以整批聚合上游，再向上取整，库存、首发赠品与初始储存箱均不抵扣。厂房、升级、铺带、机甲补能及非必要航次单独核算。按联产油氢共享、保留早期余油供后续使用的基准路线，不保证每种排程都能耗尽尾料。');
table('原料|两层工程|科研单算|含科研及航行合算|另含示例 II 起步产线',Object.keys(sources).map(key=>{
  const id=key as ItemId;
  return [ITEMS[id].name,base.raw[id]??0,requirements(researchOrder()).raw[id]??0,all.bill.raw[id]??0,campaign(sets[1].cost).bill.raw[id]??0];
}));
p('天然磁石除了 40 枚火箭的控制节点，还要算运载器研究的 6 个节点及系外材料研究的 12 份。晶矿预算另含研究的 12 份。满载 '+cargoLimit+' 份，每种矿先勘探一次、再部署外站一次，每次系外任务耗 2 芯、1 棒。合计 '+names(all.fuel)+'。全科技和任务共消耗 '+all.bill.totals.warp+' 枚曲率芯。');
let journey=0;
table('默认种子 20261216|星系中心 AU|目标行星 AU|勘探秒|部署秒|采运趟数|运回|余量',(['lodestone','prism_ore'] as const).map(id=>{
  const sys=g.systems.find(s=>s.planets.some(v=>v.resources[id]))!;
  const j=sys.planets.findIndex(p=>p.resources[id]);
  const departure=planetDistanceAU(g.systems[0],sys,j,0);
  const sec=20+Math.ceil(2*departure/warpAUPerSecond);
  const n=all.trips[id];
  journey+=tripSeconds(sys)+sec*(n-1);
  return [ITEMS[id].name,fmt(distanceAU(sys)),fmt(departure),tripSeconds(sys),sec,n-2,(n-2)*cargoLimit,(n-2)*cargoLimit-all.bill.raw[id]!];
}));
p('示例按开局位置固定取样，7 次任务顺序执行约 '+journey+' 秒，派遣总用电 '+(7*launchMJ.inter)+' MJ。1 枚货运火箭可反复使用。每个仓的运入先预留容量，抵达后再入库。外站为被动接驳点，不拥有独立舰队、电网或完整地表工厂。原产物勾选随船采集后，发船时扣减目标储量，水无限。');
p('## 物流塔与飞行器');
p('高效电机与喷口解锁星系塔、轻型机身与行星运输机。聚变推进总成解锁密封货舱与货运火箭。曲率引擎解锁星际塔。小塔可跨行星，大塔可在此基础上跨星系。储存、发货、收货按物料分开设置，分拣器按指定物料出仓。机库中已派出的载具占位到返航，不会重复计费。');
table('塔型|货仓|运输机|货运火箭|储能 MJ|最大充电 MW|零到满秒|满编制造原料（含本塔）',(['tower','relay'] as const).map(k=>{
  const v=specs[k],mw=BUILDINGS[k].power/1000;
  return [BUILDINGS[k].name,v.slots+' × '+v.capacity,v.drone,v.freighter,v.mj,mw,fmt(v.mj/mw),names(requirements(addOrder({drone:v.drone,freighter:v.freighter},BUILDINGS[k].cost)).raw)];
}));
p('按球面大圆弧计算同星球两塔间距离，赤道周长等价 320 格。行星运输机载重 50 件，速度 '+droneSpeed+' 格/秒，起降与装卸 2 秒。货运火箭载重 600 件，本星系 '+systemSpeed+' AU/秒、装卸 8 秒，跨星系 '+warpAUPerSecond+' AU/秒、装卸 20 秒。各段往返时间 = 装卸秒数 + ceil(2 × 出发时单程距离 ÷ 速度)。星图压缩显示，调度使用原始 AU。恒星坐标由种子生成，行星绕各自恒星运动，轨道半径、初相位和公转周期均参与计算。勘探只知道恒星位置，部署和收发按两颗行星坐标差计算。航程在起飞时锁定，不做拦截轨道预测。');
p('每趟运输机、系内火箭、系外火箭依次扣 '+Object.values(launchMJ).join('、')+' MJ。货运火箭每趟用一根聚变棒，仅跨星系每趟再用两枚曲率芯。塔只用工厂余电，多塔按申请功率分摊。若能量不足先排队，不透支。每秒轮询一次，按匹配线路轮转派遣，接收仓按在途量扣除余量。');
p('单塔单线持续趟数/分 = min(60 × 载具数 ÷ 往返秒，60 × 可用充电 MW ÷ 每趟 MJ)。以下按满载、满编、额定充电上限，假设足量燃料、库存和卸货空间。突发量仅按满电和机库数取小，实际还受仓容、进出货速度和其他航线占用限制。');
const routes:[string,Range,number][]=[['96 格','local',18],['5 AU','system',48],['120000 AU','inter',44]];
table('塔型|示例单程|往返秒|首轮件数|机库趟/分|充电趟/分|持续件/分|棒/分|芯/分|III 级出带/臂需求',(['tower','relay'] as const).flatMap(k=>routes.filter(([,r])=>r!=='inter'||k==='relay').map(([label,r,sec])=>{
  const v=fleetRate(k,r,sec),l=logisticsRates(3);
  return [BUILDINGS[k].name,label,sec,v.burst,fmt(v.fleet),fmt(v.power),fmt(v.rate),fmt(v.rods),fmt(v.cores),Math.ceil(v.rate/l.belt)+' / '+Math.ceil(v.rate/l.sorter)];
})));
p('每塔有 7 个输入、5 个输出配额。五台 III 级分拣器合计约 1285.7 件/分。上表任一航线要求超过 5 台出料臂时，持续卸货将先碰到出口上限。建议拆分到多塔或使用仓储缓冲。最低发货量可选满载、半载、10% 或有货即发。小批量出货仍按整趟扣能源和燃料。');
p('## 三级物流与发射');
p('模拟频率 '+Math.round(1/STEP)+' Hz。速度倍率为 1、1.5、2.25，普通负载倍率为 1、2.1、4。传送带标称格速 = '+BELT_SPEED+' × 倍率，单件过格和最小间距 '+BELT_GAP+' 格分别取整到整帧。吞吐量 = 60 ÷ (向上取整(最小间距 ÷ 格速 ÷ 步长) × 步长)。分拣器逐件搬运，周期 0.48 ÷ 倍率同样向上取整到整帧。实测工况为箱到箱七段直带及机器到物流塔单臂，预热 10 秒再计 60 秒。汇流、端点、混料、缺电及堵塞会降低实际产量。');
table('级别|标称格/秒|单格秒|直带件/分|单臂件/分|单点矿/分|四点矿/分|单井或泵/分|弹射帆/分|强化帆/分',tiers.map(t=>{
  const v=logisticsRates(t),r=INDUSTRY_RATE[t];
  return [rank[t],fmt(BELT_SPEED*r),fmt(v.cellSeconds),fmt(v.belt),fmt(v.sorter),fmt(60*r/MINER_TIME),fmt(240*r/MINER_TIME),60*r,60*r/EJECTOR_TIME,120*r/EJECTOR_TIME];
}));
p('采矿覆盖同矿种最多按 4 点计速，III 级四点恰好占满一条同级直带。升级矿机时优先核对出矿带。弹射器以弹出帆计进度，火箭以抵达计进度。');
const seconds=g.systems[0].planets[0].orbitAU!/ROCKET_AU_PER_SECOND;
p('火箭飞行 = 母星轨道半径 ÷ '+ROCKET_AU_PER_SECOND+' AU/s。示例单程 '+fmt(seconds)+' 秒。在途可重叠，连续装填 40 枚时只需在最后一枚上追加飞行时间。发射台可缓存 4 枚火箭和 24 板。');
table('发射台|装填秒|箭/分|板/分|末箭达轨秒|III 级造箭机|III 级造板机|满载电力 kW',tiers.map(t=>{
  const sec=PAD_TIME/INDUSTRY_RATE[t],rpm=60/sec;
  return [rank[t],fmt(sec),rpm,6*rpm,fmt(sec*goal.rockets+seconds),Math.ceil(rpm/recipeRate('rocket',3).perMinute),Math.ceil(6*rpm/recipeRate('panel',3).perMinute),machinePower('launchpad',t)];
}));
p('## 一箭六板每分钟的稳态样例');
p('以下仅排外层 40 分钟的稳态供料，每道配方独立设线，不含首层、科研和任务。等级是起步下限，硬门槛优先。同级专臂按每种物料分别向上取整。单点矿机保守估算，系外矿预存。光伏按全场额定负载配足。设备费用含整机替换或逐级升级、采集、分拣、发射与光伏，未含前期过渡厂、储物箱和随地形变化的带长。活动能耗按净加工时间积分，普通机器空转也占额定电力。');
table('起步|满载 MW|加工采集发射 MJ|建造件制造标称秒|设备清单',sets.map((s,i)=>[rank[i+1],fmt(s.power/1000),fmt(s.activeMJ),fmt(s.craft),Object.entries(s.counts).map(([k,n])=>equipment[k as Kit].name+'×'+n).join('、')]));
for(const [i,s] of sets.entries())p(rank[i+1]+' 起步，制造与升级共需 '+names(s.cost)+'。');
table('原料|件/分|I 起步采集台/干线|II 起步采集台/干线|III 起步采集台/干线',sets[0].feeds.map((f,i)=>[ITEMS[f.id].name,fmt(f.perMinute),...sets.map(s=>(s.feeds[i].machines||'外运')+'/'+s.feeds[i].belts)]));
p('每工序台数 = 向上取整(总批次 × 单批秒数 ÷ 2400)。机器秒是工作量，各行并行，不可相加当作通关时间。每种原料独立干线数 = 向上取整(每分钟用量 ÷ 单带流量)，未按工厂空间计算支线。');
table('工序|批次|I 起步 级/台/机器秒|II 起步 级/台/机器秒|III 起步 级/台/机器秒',sets[0].rows.map((r,i)=>[RECIPES[r.id].name,r.batches,...sets.map(s=>{const x=s.rows[i];return rank[x.tier]+'/'+x.machines+'/'+fmt(x.seconds);})]));
p('## 逐件来源与去向');
p('生产列按配方列名索引。工程与全流程两列为对应路线内总产出，基础资源列净采量。副产物计入毛产出，零表示该路线未启用。');
function gross(b:typeof base,id:ItemId){
  return b.raw[id]??ids.reduce((sum,k)=>sum+(b.batches[k]??0)*(RECIPES[k].out[id]??0),0);
}
table('物料|来源工序或产地|用途|工程|全流程|功能', (Object.keys(ITEMS) as ItemId[]).map(id=>{
  const from=ids.filter(k=>RECIPES[k].out[id]).map(k=>RECIPES[k].name);
  const uses=ids.filter(k=>RECIPES[k].in[id]).map(k=>RECIPES[k].name);
  for(const b of Object.values(equipment))if(Object.hasOwn(b.cost,id))uses.push(b.name);
  if(TECHS.some(t=>t.cost[id]))uses.push('科研');
  if(Object.values(INDUSTRY_UPGRADE_COST).some(x=>x[id]))uses.push('升级');
  if(id.startsWith('kit_'))uses.push('建造');
  if(/_(2|3)$/.test(id))uses.push('整机升级');
  if(id==='freighter'||id==='drone')uses.push('机库');
  if(id in fuelMJ)uses.push('补能');
  if(id==='rod'||id==='warp')uses.push('航行');
  if(id==='rocket'||id==='panel')uses.push('发射台');
  if(id==='solar_sail')uses.push('弹射器');
  if(id in sources)from.unshift(sources[id]!);
  if(id==='hydrogen'||id==='deuterium')from.push('气态巨行星');
  return [ITEMS[id].name,from.join('、'),uses.join('、'),gross(base,id),gross(all.bill,id),ITEMS[id].desc];
}));
p('## 逐配方账本');
p('可用等级从最低级开始列到 III 级。单批时间 = 基础时间 ÷ 等级倍率。每分钟批次 = 60 ÷ 单批秒数。每分钟物料 = 每批数量 × 每分钟批次。每批 MJ = kW × 秒 ÷ 1000。负数表示供电。分拣器按各物料单独接线，进出分别统计。');
table('工序|研究|设备|单批投入|单批产出|工程批次|全流程批次',byTech.map(id=>{
  const r=RECIPES[id];return [r.name,recipeTech(id),BUILDINGS[r.building].name,names(r.in),names(r.out),base.batches[id]??0,all.bill.batches[id]??0];
}));
table('工序|等级|秒/批|批/分|每分进料|每分出料|kW|MJ/批|臂进/出',byTech.flatMap(id=>tiers.filter(t=>t>=minTier(id)).map(t=>{
  const v=recipeRate(id,t);
  return [RECIPES[id].name,rank[t],fmt(v.seconds),fmt(v.perMinute),names(v.input),names(v.output),fmt(v.power),fmt(v.energyMJ),v.feeds+'/'+v.exits];
})));
p('## 设备、背包和能源');
p('传送带、分拣器、熔炉与装配机每次升级消耗目标等级整机一件，可直接升至 III 级。其他设备 II 级每件追加 '+names(INDUSTRY_UPGRADE_COST[2])+'，III 级再追加 '+names(INDUSTRY_UPGRADE_COST[3])+'。制造队列的秒数为标称值，每件按模拟帧提交。');
table('建造件|研究|制造秒|成本|I / II / III kW', (Object.keys(equipment) as Kit[]).map(id=>{
  const b=equipment[id],name=TECHS.find(t=>id!=='sorter'&&t.unlocks.buildings?.includes(id))?.name??'开局';
  const kw=id==='sorter'?tiers.map(t=>fmt(sorterPower(t))).join(' / '):id==='spaceRelay'?BUILDINGS[id].power:id==='tower'||id==='relay'?'≤'+BUILDINGS[id].power:BUILDINGS[id].power<=0?BUILDINGS[id].power:tiers.map(t=>fmt(machinePower(id,t))).join(' / ');
  return [b.name,name,kitSeconds(id),names(b.cost),kw];
}));
table('手工制品|研究|秒|投入|产出',HAND_RECIPES.map(r=>[r.name,r.need?.map(tech).join('、')??'开局',r.time,names(r.in),r.out]));
p('交换站额定功率随速度线性增长。每次充电取电 333.333 MJ，存入 300 MJ，效率 90%。放电仅补缺口，低负载时延长放电时间。各区域独立结算，缺电时加工与分拣速度按本区供需比缩放。物流塔只分配本区余电。风机按风力、光伏按日照发电，表中为额定值。满载预算计入分拣器，空间电磁中继器另按每台 90 kW 计。');
p('机甲燃料表示可利用的游戏能量，各材料处理效率不同。'+Object.entries(fuelMJ).map(([k,n])=>ITEMS[k as ItemId].name+' '+n+' MJ').join('，')+'。');
p('基础飞行功耗为 '+IDLE_MW*1000+' + '+Math.round((CRUISE_MW-IDLE_MW)*1000)+' × 当前速度 / 本档巡航速度（kW），达到巡航速度时为 '+CRUISE_MW*1000+' kW。匀速、减速及无推力下落只计基础功耗。推进提速时，额外功耗为剩余功率裕量乘以实际正加速度与本档峰值加速度之比，最高为额定功率。同步圆轨道是无推力自由环绕，定速巡航功耗为零，只有按住加速时才计基础与加速功耗。深空静止时功耗为零。下表按每步 50 ms 从地表垂直加速至大气层外（'+ATMOSPHERE_HEIGHT+' m）并达到当地逃逸速度，不计补能。脱离后可单独启动速率芯，每枚可用 '+ITEMS.boost_cell.boost!.duration+' 秒。');
table('飞行模式|储能 MJ|巡航 m/s|加速 m/s|速率芯 m/s|峰值 MW|脱离用时 s|脱离耗能 MJ',FLIGHT_TIERS.map((f,i)=>{
  let alt=0,time=0,mj=0,v=stopped();
  const dt=.05;
  while(!clearsGravity(alt,v.up,v.up,true)){
    const step=flightStep(v,{east:0,north:0,up:1},i,dt,true,false,alt);
    v=step.velocity;
    alt+=v.up*dt;
    mj+=step.power*dt;
    time+=dt;
    if(time>120)throw Error(f.label+' 超出爬升时间预算');
  }
  return [f.label,f.capacity,f.cruise,f.speed,f.speed*BURST_FACTOR,f.peak,fmt(time),fmt(mj)];
}));
p('## 科研先后与解锁');
table('科技|直接前置|研究秒|消耗|解锁',TECHS.map(t=>[t.name,TECH_REQUIRES[t.id].map(tech).join('、')||'开局',t.time,names(t.cost),[...t.unlocks.buildings?.map(id=>BUILDINGS[id].name)??[],...t.unlocks.recipes?.map(id=>RECIPES[id].name)??[]].join('、')||t.desc]));
p('## 工艺假设和后续扩展');
p('油氢的基准路线设轻质油需求 L、氢需求 H。加氢批次 T = max(0, floor((L − 2H) / 5))，联产批次 R = ceil((L − 3T) / 2)，电解批次 E = max(0, H + T − R)。油料 2(R + T)，补氢耗水 2E。多出的轻质油或氢可暂存。早期裂解是解决余油积压的备选方案，启用后按每批次减少 2 份轻质油、增加 1 氢与 1 石墨重新配平。未启用裂解的总账将石墨全部按煤制计算。');
p('游戏单位代表一批有效工质或组件。氘来自含氘原料的富集，3 份氢表示分离工作量与原料包，未模拟同位素实际丰度。炼油、硫回收、制酸、碳材料处理省略了空气、催化剂、尾气、循环用水和废料。铁矿制普通磁铁代表选矿与磁化。射电脉冲星周围岩星的特殊磁性晶体、蓝巨星系辉光晶矿以及曲率器件均为科幻设定。火箭使用压缩航时，不做真实轨道力学推演。');
p('后续可把联产的轻质油和氢接入单介质液罐，按日照预测提前调度各区储能。若引入气巨星轨道采集，需对比每 600 份外运氘消耗的一根聚变棒与本地电解、富集的水耗和电费。增加回收配方时需单独定义返料率与补料量，避免把循环物料递归算成原矿。');
p('参考工艺节点与用途，星茧的解锁成本、配比及速度独立设定。来源包括 [等离子萃取精炼](https://wiki.biligame.com/dsp/等离子萃取精炼)、[原油精炼厂](https://wiki.biligame.com/dsp/原油精炼厂)、[能量矩阵](https://wiki.biligame.com/dsp/能量矩阵)、[硫酸](https://dsp-wiki.com/Sulfuric_Acid)、[石墨烯](https://dsp-wiki.com/Graphene)、[碳纳米管](https://dsp-wiki.com/Carbon_Nanotube)、[氢气](https://dsp-wiki.com/Hydrogen)、[磁铁](https://dsp-wiki.com/Magnet)、[单极磁石](https://dsp-wiki.com/Unipolar_Magnet)与[分馏](https://dsp-wiki.com/Fractionator)。');
const file='docs/industry-balance.md';
const result=out.join('\n');
if(process.argv.includes('--check')){
  if(readFileSync(file,'utf8').replaceAll('\r\n','\n')!==result)throw Error('请执行 npm run balance 更新账本');
}else writeFileSync(file,result);
