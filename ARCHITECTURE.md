# 星茧 Starloom · 架构说明（1.35）

> 玩法灵感来自《戴森球计划》，非官方项目。代码主要由 AI 生成，仅供学习参考。

## 0. 概览

一套 TypeScript 源码，两个发布外壳：

- **Web**：Vite 构建的 PWA，部署在 GitHub Pages 自定义域名（`https://starloom.mryunqi.com/`），可安装、可离线。
- **Android**：同一份 `dist/web` 由 Capacitor 6 包进原生 WebView，由 GitHub Actions 构建、签名并发布。

3D 世界是一颗真实的球体；模拟层仍跑在逻辑经纬网格上，与渲染解耦。`src/game/` 和 `src/geo/` 不引入 Three.js，也不碰 DOM，可以在 Node 里直接测试；`src/render3d/` 只读游戏状态并绘制。

## 1. 技术栈

| 层 | 选型 |
| --- | --- |
| 语言 | TypeScript（strict） |
| 构建 | Vite 5（`base: './'`），产物输出到 `dist/web` |
| 3D | Three.js r170（WebGL2） |
| UI | 原生 TS 拼接 DOM，CSS 覆盖层叠在 canvas 上 |
| 离线 | vite-plugin-pwa（Workbox generateSW） |
| 原生 | Capacitor 6：`core` `android` `cli` `app` `preferences` `filesystem` `share` `status-bar`，以及自定义插件 `StarloomUpdate` |
| 测试 | Vitest（Node 环境，`tests/**/*.test.ts`）+ playwright-core 横屏 E2E |
| 配平 | `scripts/balance.ts` 从游戏数据重算 `docs/industry-balance.md` |

## 2. 世界与坐标

### 2.1 球面网格

- 球心在原点，Y 轴朝北极，半径 `SPHERE_RADIUS = 768`。
- 逻辑地图固定 `MAP_W = 384`、`MAP_H = 192`，覆盖整颗星球（`LAT_SPAN_DEG = 180`），每格约 0.9375° × 0.9375°。
- 经度方向首尾相接，`x = 319` 与 `x = 0` 相邻；`DIRS` 依次为北、东、南、西。
- 两极使用分段收束的环形网格（`src/game/rings.ts`）：越靠极点，每圈可用列越少，`pitch(y)` 按行返回列距，最靠近极点处为 64（每 64 列取一列），向赤道逐级降到 1。南北各最多 38 圈（`polarRows`），旧存档通过 `initRings` 保留已占用的行。
- 建筑占格不由网格环绕偏移计算，统一走 `src/game/layout.ts`：`owner`、`overlaps`、`blocked`、`footprint`、`snapColumn`。

### 2.2 几何与拾取

- `src/geo/sphere.ts` 是纯函数：`tileDir` 把 (x, y) 转成单位方向；`tileBasis` 给出 `up/east/south/north` 局地坐标；`tileQuat` 生成格子的朝向四元数；`tilePoint` 带高度偏移。
- 拾取不做逐格 raycast：相机射线与半径 768 的球面解析求交（`raySpherePick`），再转回经纬度格。
- 渲染层把 x 镜像（`stage.ts` 的 `SX`），让「东」显示在屏幕右侧；数学函数本身不镜像。

## 3. 模拟层 `src/game/`

纯 TypeScript，无 Three.js、无 DOM。

| 文件 | 职责 |
| --- | --- |
| `types.ts` | `GameState`、各类地块、物品/配方/科技定义、运输与工程状态 |
| `data.ts` | 常量、建筑与科技定义、飞行档位、步行速度、随身配方；物品和自动配方从 `resources/catalog.json` 读入 |
| `powerGrid.ts` | 按互联距离并网，分区结算用电、储能和物流塔余电。只在模拟步内消耗燃料 |
| `sim.ts` | 新游戏、解锁、放置/拆除、配方切换、电力统计、研究、`tick(state, dt)` |
| `rates.ts` | 固定步长 `STEP = 1/30`，设备产能、功耗与物流速率的换算 |
| `galaxy.ts` / `astronomy.ts` | 按种子生成星系（5/8/12 个星系，多种恒星与行星类型）及行星轨道、自转、日照、风力 |
| `mapgen.ts` / `deposits.ts` / `mineralFields.ts` / `coast.ts` | 地形、有限矿藏、矿田连通区域、水岸判定 |
| `mining.ts` / `production.ts` / `industry.ts` | 采矿扇区、生产诊断与统计、工业阶段与配方分级 |
| `logistics.ts` | 传送带、分拣器、货栈、直连与桥接 |
| `freight.ts` / `expedition.ts` | 物流塔货仓与航线、外站部署、机甲燃料与飞行、火箭发射 |
| `energy.ts` / `liquids.ts` | 蓄电池交换站、流体处理 |
| `construction.ts` / `stroke.ts` / `relocate.ts` | 批量建造与预览、拖铺笔画、整体搬迁 |
| `inventory.ts` / `walking.ts` / `dyson.ts` / `guide.ts` / `balance.ts` | 背包与制造队列、地表行走、星茧进度、引导、配平汇总 |

### 3.1 关键常量（1.24）

- 物品 81 种、自动配方 75 条、建筑 25 种、科技 48 项、随身配方 12 条；工业配方分属化工、精密、聚变、曲率、轨道五个阶段，并受 I / II / III 级设备限制。
- 地图 384×192；星茧目标 `SAIL_GOAL = 100` 枚太阳帆，外层 40 枚火箭、每枚 6 块集光板（共 240 块）。
- 传送带 1.5 格/秒，格内最小间距 0.28 格；机器输入缓冲 24、输出缓冲 16；弹射器容量 40。
- 小型储存箱每层四面各三个独立接口。分拣器按端点记录层号、朝向和通道。箱体每层高 10.3，带层间隔 6，按最近带层接驳，门前短段平滑过渡到箱口。原中心线保留为 2 号通道。采集口与箱体紧邻时，地面带可共用门前交点。熔炉与 4×4 装配站各有十二个分拣器接口。
- `game/beltRouting.ts` 在靠近目标口时按网格交点搜索，先比较步数，再比较转向次数。远处手绘路径和坡道保留。`game/tracks.ts` 为带面、货物和拾取提供同一条曲线。
- `game/clearance.ts` 负责矿点占地，采油井可压原油点。`game/worldUpgrade.ts` 迁移旧网格和矿量索引。新矿区留出一列或一排空地，已有 1.32 矿区沿用旧分布。
- `render3d/parts.ts` 提供几何基元，`factoryModels.ts` 组装金属仓、装配站和三联接口。`cargo.ts` 复用背包图标生成一张图集，批量绘制成品顶标、原矿和配方投影。
- 底层满后向上溢出，有独立出口的上层优先保留给该层出料。背包 40 格，每格 100 件，储存箱每层 24 格，最多 8 层。
- `flight.ts` 计算三轴速度、基础功耗与推进附加功耗。`orbit.ts` 计算反平方引力、逃逸速度和同步圆轨道。`stage.ts` 处理起降辅助、自动入轨和主动加速脱离，`main.ts` 每帧按飞行功率扣除能量。
- 飞行四档的巡航 / 加速上限依次为 22 / 28、24 / 34、32 / 56、46 / 84 m/s，储能依次为 120、150、200、280 MJ。步行速度 19 m/s，可研究到 28 m/s。
- 物流塔：星系塔 3 仓 × 3000、运输机 25、火箭 6、储能 300 MJ；星际塔 5 仓 × 10000、运输机 50、火箭 12、储能 1200 MJ。

### 3.2 主循环

`main.ts` 用 `requestAnimationFrame` 驱动画面，模拟以固定步长推进：每帧累加时间，按 `while (acc >= STEP && n < 5)` 调 `tick`，最多补 5 步，积压超过 4 步就清零。`visibilitychange`、`pagehide`、`beforeunload` 以及 Capacitor 切到后台时会立即保存并重置计时，恢复后从零累加，不会一次补很多帧。

## 4. 渲染层 `src/render3d/`

| 文件 | 内容 |
| --- | --- |
| `powerModels.ts` / `powerOverlay.ts` | 三种电杆模型、地表供电圈、互联预览与缺电标记 |
| `stage.ts` | `Stage` 与 `BotCamera`：场景、相机、星球、云层、建筑与货物实例、机器人、后期；对外提供 `sync`、`setBot`、`updateBot`、`setFlying`、`setGhost`、`setSelected` 等 |
| `geoKit.ts` / `animKit.ts` | 程序化建筑几何与动画部件，用 `mergeGeometries` 合并 |
| `beltKit.ts` | 传送带甲板、护栏与流动箭头贴图 |
| `robot.ts` | 工程机器人的建模与姿态 |
| `oreKit.ts` / `oreLod.ts` / `oreMarkers.ts` | 矿簇模型、远近 LOD 与动态环标记 |
| `biome.ts` | 生物群系、植被与地表细节 |
| `planning.ts` | 建造预览、幽灵蓝图、端口提示与拆除预览 |
| `launch.ts` / `launchShaders.ts` | 发射特效与恒星视图 `StellarScene`（太阳帆壳层、集光板） |
| `fleet.ts` / `orbits.ts` | 运输载具与星球轨道 |

渲染要点：

- 建筑、传送带、货物、矿簇、植被、粒子等大量使用 `THREE.InstancedMesh`。
- 画质：`setPixelRatio(min(devicePixelRatio, 2))`；后处理用 `EffectComposer` + `UnrealBloomPass`；连续两次采样帧率低于 22 时切到低画质并把像素比降到 1。
- 光照：半球天光 + 恒星方向光 + 冷色补光；星球贴图通过 `textureUrl()` 从资源包或 `./textures/` 读取 `planet_albedo` 与 `clouds`。
- `Stage.mode` 在 `planet` 与 `dyson` 间切换，后者交给 `StellarScene` 绘制。

## 5. 界面与输入

- `ui.ts`：HUD、建造坞、检查面板、科技、背包、存档、帮助、胜利面板等，面板集合为 `station / atlas / industry / fuel / stats / tech / inv / menu / save / help / victory / bag`。
- 拆分出的面板模块：`character.ts`（机甲燃料与速率舱）、`towerPanel.ts`（物流塔）、`survey.ts`（星图/工业配平）、`technology.ts`（科技树）、`mineralHUD.ts`（矿田标签）、`iconKit.ts`（SVG 图标）。
- 输入：`input/gestures.ts`（触控手势）、`input/joystick.ts`（虚拟摇杆与键盘）、`input/demolition.ts`（范围拆除）、`input/storage.ts`（储存箱拖放与拆分）。
- 开始界面、更新弹窗以及存档 / 帮助 / 胜利面板打开时暂停模拟，其余面板不暂停；Android 返回键依次关闭更新弹窗、拆除、面板、建造或选中。
- 资产展示页：`showcase.html` + `src/showcase/`（配置解析与浏览器 API）+ `src/render3d/showcase.ts`（场景）。独立的展示场景，只复用 `geoKit` / `animKit` / `oreKit` / `robot` / `robotMotion` / `beltKit` / `powerLights` 与共用的 `render3d/scale.ts`（`machineScale` 从 `Stage` 抽出，`assemblerScale` 仍在 `planning.ts` 并从 `scale.ts` 取值），不 import `Stage`、`src/main.ts`、存档或平台层。研究站与杆塔的着色器材质来自 `powerLights.ts`，喂的是合成的「已供电」瓦片。玩法入口没有链接；Vite 的 PWA 插件对它不注入 manifest / Service Worker，`workbox` 也不预缓存它。用法与隔离约定见 `docs/showcase.md`。

### 场景配乐

`src/music/score.ts` 读取当前视图、飞行高度、自动入库增量和发射事件。短暂查看星图不会切歌，首层完成后多余的太阳帆也不会再触发庆典。切换存档会重置事件计时。

`src/music/footsteps.ts` 复用音频上下文及总音量。巡行音效为 14 段等长切片，PWA 预缓存，首次交互后解码。腿部相位过零时左右交替落脚，音效提前播放机械预响。切后台、读档、离地与进入面板会取消待播脚步。构建后运行 `node tests/e2e/footsteps.mjs` 检查真实解码与行走、停步、静音、飞行。

`src/music/player.ts` 在首次交互时创建两个可复用的音频通道，以 Web Audio 控制增益。新曲播放成功后，在旧曲的小节边界开始交叉渐变。音频文件由 Vite 生成带哈希的地址，PWA 按需缓存。音量与静音保存在 `starloom.settings`，独立于世界存档。构建后运行 `node tests/e2e/music.mjs` 可检查实际解码、换曲、前后台和离线播放。

## 6. 存档与平台

### 6.1 存档

- 格式：`{ format: 'starloom-save', version: 1, savedAt, game, view }`。`makeEnvelope` 序列化时去掉 `events` 与 `_` 开头的缓存字段；`view` 保存相机 yaw / pitch / dist / 焦点格。
- 校验：`validateEnvelope` 逐字段检查，失败不改动现状。
- 服务：`SaveService` 管理 8 个存档位，每个槽都有主档和备份；自动保存 3 秒防抖、10 秒保底，写入排队串行；读档损坏时回退备份，并把 `suspended` 置位，暂停自动保存直到玩家手动保存或重置。
- 存储适配：Web 用 `localStorage`，Android 用 `@capacitor/preferences`；Web 首次启动会尝试 `navigator.storage.persist()`。
- 导入导出：支持 `.starloom.json` 文件、文本粘贴/复制，导入前先校验并写备份。

### 6.2 资源热更与 Android 自更新

- `resources/catalog.json` 和两张地表贴图可以独立于 APK 更新。`scripts/content.mjs` 把它们编码成 `resources.bin`：按顺序是 UTF-8 目录 JSON、行星底图、云图，每段前面 4 字节大端长度。
- `platform/resources.ts` 校验资源包：SHA-256、大小、版本、`format`，并约束目录只能改已有键的名称、描述、颜色、配方耗时与投入产出数量，不能增删键或改生产路线；验证通过后整包写入 IndexedDB `starloom-content` 的 `packs` 存储。
- `platform/updates.ts` 读取 Pages 上的 `version.json`，按需提示 APK 更新或资源更新；可跳过指定版本。APK 由自定义 Capacitor 插件 `StarloomUpdate` 下载、校验大小与 SHA-256 后交给系统安装。
- `MainActivity.java` 让 WebView 全屏绘制到刘海区域并隐藏系统栏；`AndroidManifest.xml` 锁定横屏（`sensorLandscape`），申请网络和安装应用权限。

## 7. 构建与发布

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | Vite 开发服务器 |
| `npm run build` | `tsc --noEmit && vite build` |
| `npm test` | `vitest run` 加 `scripts/balance.ts --check` |
| `npm run balance` | 重算并写出 `docs/industry-balance.md` |
| `npm run test:e2e` | 运行 `tests/e2e/run-e2e.mjs` |
| `npm run cap:sync` | 构建网页并同步到 Android 工程 |
| `npm run android:apk` | 本地尝试打包 debug APK（本机需 JDK 21 与 Android SDK） |

版本号维护在两处：`release-notes.txt` 与 `android/app/build.gradle` 的 `versionName`（当前 1.35）；`versionCode` 由工作流用 `GITHUB_RUN_NUMBER` 注入。

### 7.1 GitHub Actions

- `ci.yml`：在 PR 和推送 `main` 时执行 `npm ci`、`npm test`、`tsc --noEmit`、`vite build`，上传 `starloom-web`；PR 上再用 `scripts/content.mjs compare` 比较基线，只有客户端指纹变化时才构建 Android release。
- `build-android.yml`：推送 `main` 或手动触发。先运行 `content.mjs plan`，将本次提交的程序指纹与已发布的 `version.json` 比较；若只有资源变化，则跳过 Gradle 和签名，复用已发布 APK 并核对大小与 SHA-256。完整构建时执行构建、签名、核验证书指纹、写入 `version.json`，再由 `content.mjs publish` 生成 `resources.bin` 并部署到 GitHub Pages。
- 签名密钥保存在仓库 Secrets 中，发布前校验证书 SHA-256。

## 8. 测试

- 单测：`tests/` 下 36 个 `.test.ts` 文件，覆盖模拟、球面几何、存档、布局、物流、石化、能源、星系、科技图、配平等；`npm test` 末尾还会校验 `docs/industry-balance.md` 是否与当前数据一致。
- E2E：`tests/e2e/` 下按功能拆分的脚本（`run-e2e.mjs`、`factory.mjs`、`character.mjs`、`research.mjs`、`planet.mjs`、`cargo.mjs`、`launch.mjs`、`layers.mjs`、`outlets.mjs`、`music.mjs` 等），使用 playwright-core 连接本机 Chrome，在 844×390 横屏视口运行，需先构建并设置 `CHROMIUM_PATH`。`music.mjs` 还会检查实际音频输出、四首曲目缓存、切换过渡、前后台恢复和离线启动。`showcase.mjs` 用 1280×800 视口验收资产展示页（确定性、高度、机位、升级框体与矩阵染色、URL 参数、与 PWA / 游戏入口的隔离），参考图写到 `tests/e2e/artifacts/showcase-*.png`。

## 9. 已知限制

- 还没有独立操作音效、多人模式或游戏服务器。
- 地表是光滑球面，机器人没有脚印 IK 和建造动作；云层与贴图由脚本程序化生成，整体为低多边形风格。
- 外层星茧是进度驱动的壳层展示，不是逐块装配模拟。
- 单文件较大：`render3d/stage.ts`、`game/sim.ts`、`main.ts`、`ui.ts` 都在千行左右。
- 文档中的数值以 `src/game/data.ts`、`resources/catalog.json` 和 `docs/industry-balance.md` 为准；配平表由脚本生成，设计与当前代码若有出入，以代码为准。
