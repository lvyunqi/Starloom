# 资产展示页（showcase）

给 AI / 自动化测试用的只读渲染台：把星茧的程序化资产摆到一块中性底座上，按参数截图。普通玩家入口（`index.html`）里没有任何链接指向它，也不受它影响。

- 地址：`showcase.html`（开发：`http://localhost:5173/showcase.html`；构建后：`dist/web/showcase.html`）
- 代码：`src/showcase/config.ts`（纯配置）、`src/showcase/main.ts`（页面与 API）、`src/render3d/showcase.ts`（场景）
- 测试：`tests/showcase.test.ts`（配置与资产清单）、`tests/e2e/showcase.mjs`（无头 Chrome 验收）

## 能展示什么

| 类别 | id |
| --- | --- |
| 建筑（24 种，`geoKit` / `researchCore` / `powerModels`） | `miner` `pump` `well` `smelter` `assembler` `refinery` `chemical` `separator` `lab` `thermal` `nuclear` `fusionPlant` `wind` `solar` `tank` `storage` `tower` `relay` `exchange` `ejector` `launchpad`，以及电网杆塔 `pole`（电线杆）`pylon`（输电塔）`spaceRelay`（太空中继） |
| 矿藏 / 流体（7 种，`oreKit`） | `iron_ore` `copper_ore` `coal` `stone` `titanium_ore` `oil` `water` |
| 其他 | `robot`（工程机甲，`robot.ts`）、`belt`（一段地面传送带，`beltKit.ts`） |

资产全部来自游戏现成的生成器，不另做模型。建筑的默认缩放与主场景一致（`src/render3d/scale.ts` 的 `machineScale`，从 `Stage` 里抽出来共用），所以展示页里看到的比例就是游戏里的比例。建筑自带的发光件、转子 / 摆动件（`animKit`）、风机叶片、机甲姿态都会还原；研究与装配类建筑在当前版本里的表现是：

- **`smelter` / `assembler` 的 `tier`**：1 是基础机身，2 / 3 会叠加 `geoKit` 里的 `*_2` / `*_3` 升级框体（青色 / 金色镀层），和主场景按 `tile.tier` 选的实例几何一致。它换的是几何体，不是整体染色。
- **`lab`（矩阵研究站）**：外壳、芯、玻璃罩和光环不是普通的顶点色网格，而是 `powerLights.ts` 里那套按 `instanceMatrix` / `instanceColor` 着色的着色器材质。展示场景为每座研究站建一个合成的「已供电、正在产一种矩阵」的瓦片并绑定这些材质，所以展示的是亮起、带流动光带的研究站。`tint` 选矩阵颜色：`blue`（默认，电磁）`red`（能量）`yellow`（结构）`purple`（信息）`green`（时空）。
- **`pole` / `pylon` / `spaceRelay`**：杆塔的发光环同样走 `PowerLights` 的着色器材质，展示场景把它们标成电线杆（周期性脉冲）而不是故障红色。

## 确定性

- 默认 `play: false`、`time: 0`：同一配置连续渲染得到逐字节相同的 PNG，方便像素对比。`time` 是动画时钟（秒），影响转子、叶片、机甲姿态、传送带箭头纹理的相位，以及研究站 / 杆塔着色器里的脉冲与流动光带。
- `play: true` 时按真实帧间隔推进时钟。
- 渲染器 `preserveDrawingBuffer: true`，`screenshot()` 可在任意时刻取当前帧。
- 自动布局用实测包围盒排成多行货架，整块居中；相机自动取景按包围盒八个角在视图基上投影计算距离，所以任何宽高比都能拍全。

## URL 参数

```
showcase.html?asset=miner@0,0&asset=relay@30,0,10&height=8&yaw=25&pitch=20&distance=120&hud=1&bloom=0
```

| 参数 | 含义 |
| --- | --- |
| `asset` / `assets` | 资产。`assets=wind,robot` 是逗号分隔的简写；`asset=type@x,z` 或 `type@x,z,lift` 是显式落位（`x` 向右、`z` 朝向观众、`lift` 是相对底座的抬升）。`all` / `buildings` / `ores` 展开为整组。可重复。 |
| `scene` | 一段 JSON（URL 编码），等价于 `setConfig` 的入参。给了 `scene` 就忽略其它参数。 |
| `height` | 底座顶面高度（世界单位，可负）。资产随底座一起升降；相机的默认注视点也跟着走。 |
| `yaw` `pitch` `distance` `fov` `target` `eye` | 相机。`yaw/pitch` 为角度；`target=x,y,z` 是注视点；`eye=x,y,z` 直接给相机位置（优先级最高）。省略 `distance` 时自动取景。 |
| `view` | 机位预设：`front`（yaw 0 / pitch 10）、`back`、`side`、`top`（0 / 88）、`iso`（35 / 25）。显式的 `yaw/pitch` 会覆盖预设。 |
| `time` `play` | 动画时钟（秒）与是否让它自己走。 |
| `bg` `pedestal` `grid` `hud` `bloom` `gap` `rowWidth` `dpr` | 背景色 `#rrggbb`、底座、网格、左上角信息条、泛光、自动布局间距、每行最大宽度、像素比（`dpr` 是 `pixelRatio` 的别名）。 |

布尔参数写 `1/0` 或 `true/false`。任何非法值都会让页面停在错误提示（`#label`）里，`window.showcase.error` 给出原因，不会悄悄画一张空图。

## 浏览器 API（`window.showcase`）

页面加载后 `await window.showcaseReady` 得到同一个对象。所有会改画面的方法**同步重绘**，返回归一化后的完整配置副本；非法入参抛 `ShowcaseConfigError`，且不改变现状。

```js
await window.showcaseReady;
showcase.setHeight(20);                                   // 底座顶面高度
showcase.setAssets([                                     // 字符串或完整规格
  { type: 'relay', x: 0, z: 0, lift: 12, rotY: 30 },
  { type: 'smelter', tier: 2, x: 26, z: 0 },
  'wind',
]);
showcase.setTime(1.25);                                   // 冻结在 1.25 秒的动画相位
showcase.setCamera('iso');                                // 或 { yaw, pitch, distance, fov, target, eye }
showcase.setConfig({ height: 8, bloom: false, hud: true }); // 局部补丁，未写的字段保持
showcase.reset({ assets: ['miner'] });                    // 回到默认画廊再套补丁
showcase.info();                                          // 见下
showcase.screenshot();                                    // 当前帧 PNG data URL
showcase.render();                                        // 手动重绘一帧
```

`info()` 返回 `{ version, config, assets, camera, focus, size, elapsed, renderer, error }`：

- `assets[i]`：`{ type, index, x, y, z, lift, rotY, scale, bounds: { min:[x,y,z], max:[x,y,z] } }`。`x/y/z` 是资产原点（底座顶面 + `lift`）的世界坐标；`bounds` 是当前姿态下**可见**几何的世界包围盒（隐藏的待机喷焰不算，随时间变化的姿态会刷新）。做截断判断、找重叠、对齐高度都用它。
- `camera`：`{ eye, target, yaw, pitch, distance, fov }`，实际生效的值。
- `renderer`：`{ calls, triangles, pixelRatio }`，最近一次绘制的统计（含泛光的多趟渲染）。

辅助方法：`project([x,y,z])` 把世界点投到画布 CSS 像素；`pick(px,py)` 返回该像素下最近的资产下标（背景 / 底座为 `null`），适合断言「点到的就是这个资产」。`dispose()` 释放全部 GPU 资源并停用页面，可重复调用。

### 资产规格

| 字段 | 说明 |
| --- | --- |
| `type` | 必填，上表中的 id。 |
| `x` `z` | 底座上的落位（世界单位）。省略则参与自动布局；只给一个时另一个仍自动。 |
| `lift` | 相对底座顶面的额外高度（默认 0），可为负。最终高度 = `height + lift`。 |
| `rotY` | 绕竖直轴旋转，角度制。 |
| `scale` | 统一缩放。省略时用游戏内比例（建筑 `machineScale`、机甲 1.9、矿藏 0.53、传送带 3.2）。 |
| `tier` | 1 / 2 / 3，只对 `smelter` `assembler` 生效：2 / 3 叠加升级框体几何（见上）。 |
| `tint` | 只对 `lab` 生效：`blue`（默认）`red` `yellow` `purple` `green`，决定研究站矩阵与光带的颜色。 |
| `phase` | 该资产动画的相位偏移（弧度）。 |
| `pose` | 仅 `robot`：`{ phase, speed, steer, landing, blend, tilt, bank, climb, throttle }`，填进 `robotMotion.Gait` 后交给 `poseRobot`；`speed:1` 是行走循环，`blend:1, throttle:0.8` 是飞行姿态与喷焰。 |

### 配置字段

`assets` `height` `time` `camera` `background` `pedestal` `grid` `hud` `bloom` `play` `gap` `rowWidth` `pixelRatio`。默认值见 `src/showcase/config.ts` 的 `DEFAULT_CONFIG`：24 种建筑全摆、`height:0`、`time:0`、`play:false`、`bloom:true`、`pedestal:true`、`grid:true`、`hud:false`、`gap:4`、背景 `#0a0f1c`。

## 自动化示例

```js
// Playwright（无头 Chrome，SwiftShader 也能跑）
await page.goto('http://127.0.0.1:4173/showcase.html');
await page.evaluate(() => window.showcaseReady);
await page.evaluate(() => {
  showcase.reset({ assets: [{ type: 'relay', lift: 10 }, { type: 'assembler', x: 30, z: 0 }], height: 5 });
  showcase.setCamera({ yaw: 30, pitch: 20, distance: 130, target: [0, 20, 0] });
  showcase.setTime(2);
});
const info = await page.evaluate(() => showcase.info());
await page.screenshot({ path: 'relay.png' });
// 或直接取帧：const dataUrl = await page.evaluate(() => showcase.screenshot());
```

命令行验收（需先 `npm run build`，设置 `CHROMIUM_PATH`）：

```bash
node tests/e2e/showcase.mjs
```

脚本会在 `tests/e2e/artifacts/` 留下 13 张参考图（默认画廊、高度 + 抬升、正 / 顶视图、时间相位、显式落位、冶炼炉三档、装配机三档、研究站三色矩阵、矿藏、机甲 / 传送带 / 风机、开关选项、URL 场景）。

## 隔离约定（改之前先看）

- **不碰游戏状态**：展示页不 import `src/main.ts`、`Stage`、`SaveService` 或 `platform/*`；没有 `window.__starloom`。它只用 `geoKit` / `animKit` / `oreKit` / `robot` / `robotMotion` / `beltKit` / `powerLights` 和 `scale.ts`。`powerLights` 在这里只被当作着色器材质库，喂的是合成的「已供电」瓦片和空电网，不读真实存档。
- **不写存储**：不用 `localStorage` / `sessionStorage` / IndexedDB，不注册 Service Worker，不带 manifest。`vite.config.ts` 里的 `showcaseWithoutPwa()` 在 PWA 插件之后把注入的 manifest / 注册脚本从 `showcase.html` 剥掉。
- **不进离线缓存**：`workbox.globIgnores` 排除 `showcase.html` 与 `assets/showcase-*.{js,css}`，`navigateFallbackDenylist` 不让导航回退把 `/showcase.html` 换成游戏首页。共用 chunk（如 `powerLights-*.js`）会被主站缓存，这是正常的，它本身不含任何展示页逻辑。
- **玩家入口无感**：`index.html` 不含 `showcase` 字样；游戏内没有按钮、菜单或快捷键进入。
- **不改共享资产**：`geoKit` / `animKit` / `oreKit` 的几何和 `PowerLights` 的材质是全局缓存，展示页只读。机甲、传送带甲板、研究站的单实例网格（`InstancedMesh`，自有实例缓冲）、底座、网格各自新建并随重建 / `dispose()` 释放；共享的 kit 几何与材质在 `dispose()` 里也不释放（主场景可能还在用）。
- **动画确定性**：`play:false` 时没有任何 `requestAnimationFrame` 驱动的变化；`time` 只来自配置。`tick` 和 `setTime` 都会把同一个 `time` 写进 `PowerLights.update(..., true)`，所以研究站和杆塔的着色器相位也是确定的。

## 边界与已知限制

- 这是**静态陈列**，不是游戏模拟：不跑 `tick`、不产货、不耗电、不连传送带。传送带只有一段带流动箭头的甲板，箭头相位跟着 `time` 走。研究站按「满电、正在生产」合成，不表现断电 / 停产时的红灯状态。
- 研究站只画当前这一层的方壳与芯（`geoKit` 的 `lab` 单层几何）；游戏里多层堆叠的 `floors` 不在展示范围。
- 自动布局按实测包围盒的外接矩形排，不做旋转打包，也不做碰撞求解；想精确摆放就自己给 `x/z`。研究站的单实例网格针对「一个站位一座」单独建，`info().bounds` 已把它算进去。
- 建筑上没有分拣器、管道、货架层级等组合结构；这些在 `planning.ts` / `Stage` 里，没搬过来。
- 主场景的昼夜、星球环境光、泛光参数没有复刻：这里是固定的三点布光 + 中性摄影棚环境（`RoomEnvironment`）和同样的泛光强度 0.22。看的是资产本身，不是它在某颗星球上的最终观感。
- 每张截图都是重新走一遍渲染管线，没有做帧缓存；重建（改 `assets` / `height` / `gap` / `rowWidth` / `pedestal` / `grid`）会把所有资产重新构建一遍，适合几十个资产以内的检查。
- Android 壳不链接展示页；它是给浏览器 / 无头环境用的。
