# 星茧 Starloom · 架构设计 v3（3D · Web + App）

> 原创的「戴森球计划式」自动化工厂游戏。玩法类型参考，不使用其名称、美术与素材。
> 仓库：https://github.com/lvyunqi/Starloom （public，空库；gh 已登录 lvyunqi）

## 0. 一句话

**一套 TypeScript 源码（Three.js / WebGL2 + Vite），两个壳：**
- **Web**：PWA，GitHub Pages 自动部署 → `https://lvyunqi.github.io/Starloom/`，手机浏览器打开即玩、可安装到主屏幕、离线可玩；
- **App**：同一份产物用 **Capacitor** 包进 Android 原生 WebView，GitHub Actions 构建 APK。

**3D 方案：星球是真球体。** 一颗低多边形星球 + 轨道相机 + 贴地建造的工厂；建筑、传送带、矿机都在球面上，相机可以 360° 绕行。**模拟层仍是逻辑网格**（经纬度格），3D 只是它的球面投影——保持模拟可单测、可离线跑数万 tick。

## 1. 技术栈

| 层 | 选型 | 理由 |
|---|---|---|
| 语言 | TypeScript（strict） | 存档、状态、几何计算多，类型护栏必要 |
| 构建 | Vite（`base: './'`） | 产物可放 Pages 子路径，也可直接进 Capacitor WebView |
| 3D | **Three.js**（WebGL2，tree-shaking 按需 import） | 移动端 WebView 兼容最稳；不引 Unity/Godot（几 GB、无真机调试） |
| UI | 原生 TS + DOM/CSS 覆盖层 | 文本按钮原生可访问性最好，3D 画布之上叠 HTML |
| 离线 | `vite-plugin-pwa`（Workbox） | 预缓存 app shell、manifest、图标，可安装 |
| 原生壳 | `@capacitor/core` `android` `cli` + `preferences` `filesystem` `share` `app` `status-bar` | 同一 dist；Preferences → SharedPreferences |
| 测试 | Vitest（模拟 + 球面几何）+ Playwright（手机视口 E2E，含 WebGL 截图） | 几何映射、拾取都可纯函数单测 |

## 2. 3D 世界与坐标

### 2.1 星球与网格

- 球半径 R = 100 单位，球心在原点，Y 轴朝北极。
- **经纬度网格**：44 列（经度，0..360°，首尾相接）× 34 行（纬度，取 ±48° 的一条热带，约 3°/行）。
  - 列方向环绕：x = 0 与 x = 43 相邻（传送带和矿脉在经线处自然接上）。
  - 行方向不环绕（两端是极区，不建造）。极区之外的球体继续渲染成海洋/极地纹理，让星球是完整的球。
  - 格中心方向：`dir(x,y) = (cosLat·cosLon, sinLat, cosLat·sinLon)`；中心点 = dir·R。
  - 每格局部坐标系：up = dir（法线），east = normalize(cross(northPole, dir))，north = cross(dir, east)。建筑的本地 +Y 对齐 up，+Z 对齐「南」或东——统一由 `tileQuaternion(x,y)` 给出。
- **模拟仍是 (x,y) 网格**：`DIRS` 表示 +x（东）、+y（南），邻接函数 `neighbor(x,y,d)` 负责经度环绕。地图生成、传送带、配方、电力、科技与 v2 相同——这部分可以直接迁移已有 JS。
- **格子的 3D 外观**：每个格是球面四边形（细分 2×2 防球面折角），按地形/矿脉着色；整张地表合并成一个静态 BufferGeometry（约 1.2 万三角面，1 次 draw call）。矿脉颜色：铁蓝灰、铜橙、煤深灰、石米灰。
- 可选地形起伏：在每格中心沿法线抬一个小台地（矿脉略高）——用位移实现，不影响拾取（拾取用解析球面）。

### 2.2 拾取（不用逐网格 raycast）

- 指针 → NDC → 相机 Ray → **解析求交球面**（|origin + t·dir| = R）→ 命中点 → `atan2`/`asin` → 经纬度 → (x,y)。
- 落点不在网格带内（极区/超出）→ 返回 null。
- 优点：O(1)、不依赖渲染的 InstancedMesh 矩阵；空格子也能准确点中；拖动铺传送带时逐帧取 tile 序列（去重、相邻校验）。
- 反投影用于开发调试（把 tile 中心投到屏幕画调试点）。

### 2.3 场景组成

| 层 | 内容 | 性能手段 |
|---|---|---|
| 星空 | 2000 颗星的 `THREE.Points` + 背景色 | 静态 |
| 光照 | 方向光（恒星）+ 半球环境光；`MeshLambertMaterial` 为主 | 不开实时阴影；建筑底部用贴地的暗色圆盘做 blob 假阴影 |
| 星球 | 地表合并网格（顶点色）+ 大气层（背面 fresnel 球壳，additive 混合） | 静态，1–2 draw call |
| 建筑 | **每种一个 `InstancedMesh`**（低多边形程序化几何：矿机/熔炉/装配机/研究站/风机/光伏/货栈/弹射器） | 每种 1 draw call；风机叶片/压缩机用极便宜的 per-frame 矩阵更新；工作状态的发光用 per-instance color |
| 传送带 | 每格一个贴球面的短段（实例化），箭头纹理由几何或顶点色表达方向 | 1 draw call |
| 物品 | 在带上的物品用 `InstancedMesh` 小方块/八面体，位置 = 相邻格中心间球面 slerp → 贴地；颜色按物品 | 1 draw call，上限几千 |
| 特效 | 熔炉火花、弹射器拖尾、戴森球光环；选中环 & 放置幽灵 | 简单粒子 Points / 单网格 shader |

### 2.4 相机

- `OrbitCamera`：围绕球心；单指拖动 = 绕 Y 与俯仰旋转（俯仰限制 -80°..80°），双指捏合 = 距离（1.6R .. 5R），带阻尼惯性；双指同向移动也平移屏幕。
- 相机用球坐标 (θ 经度, φ 纬度, dist) 维护，自己算 lookAt；双击 = 让所选格/已有建筑居中（缓动）。
- 视野：建筑要有可读高度（格宽约 14 单位 → 放工具/镜头时调整 R 与建筑尺度）。
- 切换「恒星视图」：另一个 scene —— 发光恒星 + 由太阳帆组成的轨道环/戴森壳，随 `state.dyson.sails` 增长；完成时 100 枚点亮球壳。再切换回星球。

### 2.5 触摸与建造交互（3D）

- **单指拖动** = 旋转相机；**双指** = 缩放；**轻点** = 拾取格子（选中建筑或空地）。
- 建造模式：点建筑按钮 → 每帧对指针处球面拾取，在格上画幽灵（绿/红可放置，原因 toast）。传送带：按住并拖动 → 依次放置，自动定方向；松手结束。
- 传送带方向：放置时用拖动方向在格局部坐标系的 east/south 主轴分量决定 dir。
- 选中：在球面画高亮环 + 底部检查面板（配方切换、进度、缓冲、收集、拆除）。
- 返回键（Android）→ 退出建造模式 / 关闭弹窗 / 最小化。

## 3. 模块结构

```
Starloom/
  src/
    game/          data.ts  types.ts  mapgen.ts  sim.ts  actions.ts       ← 纯 TS，无 DOM、无 three
    geo/           sphere.ts（dir↔tile、quat、ray-sphere pick）  cameraPath.ts
    render3d/      stage.ts（renderer/scene/lights/循环）  terrain.ts  buildings.ts（程序化几何+InstancedMesh）
                   belts.ts  items.ts  effects.ts  orbitCamera.ts  ghost.ts  dysonScene.ts
    input/         gestures.ts（Pointer Events 抽象：tap/drag/pinch）  picking.ts
    ui/            hud  buildbar  inspector  tech  inventory  savepanel  tutorial  modal
    platform/      storage.ts（StorageAdapter）  native.ts  web.ts  appstate.ts
    save/          envelope.ts  validate.ts  migrate.ts  service.ts
    app/           controller.ts（输入→动作→状态→事件）  loop.ts
    main.ts
    styles.css
  tests/           sim.test.ts  geo.test.ts  save.test.ts  e2e/*.spec.ts
  android/         Capacitor Gradle 工程
  .github/workflows/ ci.yml · deploy-web.yml · build-android.yml
```

**不变量**：`game/` 与 `geo/` 不 import three、不碰 DOM —— 纯函数，Node 可测；`render3d/` 只读状态，改状态只能经由 `controller.dispatch(action)`。

## 4. 存档（同 v2，已按双端定稿）

```ts
interface StorageAdapter { read(key: string): Promise<string | null>; write(key: string, value: string): Promise<void>; remove(key: string): Promise<void>; }
```

| 平台 | 实现 | 位置 |
|---|---|---|
| Web / PWA | localStorage（异步包装） | 浏览器本地；启动时调 `navigator.storage.persist()` |
| Android App | `@capacitor/preferences` | 原生 SharedPreferences |

- **自动存档**：有改动才标脏；3 s 防抖 + 10 s 兜底；`visibilitychange→hidden`、`pagehide`、Capacitor `appStateChange→paused` 立即存。
- **双槽防坏档**：主槽 + 上一份完整快照；读档先校验，坏档自动回退备份并提示。
- **信封格式**：`{format:"starloom-save", version, savedAt, game:{seed,time,inv,tiles,done,active,dyson,stats,flags,view:{yaw,pitch,zoom}} }`。只存必要数据：不存地图（seed 重建）、不存事件/派生数据。相机视角放 `view` 方便回到原位。
- **校验 & 迁移**：`validate.ts` 逐字段类型/有限值/坐标范围检查；`migrate.ts` 有 v1→v2 迁移链；导入失败不改现状。
- **Web 导入/导出**：设置 →「存档」。导出：Blob 下载 `starloom-YYYYMMDD-HHmm.starloom.json`，另有「复制文本」兜底；导入：file input / 拖放 / 粘贴 → 校验 + 迁移 → 摘要确认（种子、时长、建筑数、戴森球进度、时间）→ 应用前先把当前进度写入备份。失败提示具体原因。
- **App 导入/导出**：`@capacitor/share` 或 `@capacitor/filesystem`（Documents 目录），导入用文件选择；同时保留文本粘贴。
- 首版存档大小估算 100–400 KB，localStorage 够用；设置（音效/震动/画质）单存 `starloom.settings`。

## 5. 渲染性能预算（中端手机）

- DPR 上限 1.5–2；`renderer.setPixelRatio`，低帧率时动态降分辨率。
- 同屏三角面预算 < 25 万；draw call < 40（建筑/带/物品/矿脉实例化）。
- 地表、星空缓存不重绘；每帧只更新实例矩阵的增量与物品位置；文字状态 5 Hz 更新。
- 关闭实时阴影与后处理；大气用 1 个半透明球壳；`powerPreference: 'high-performance'`；`antialias: true`（中端可关）。
- 页面隐藏时 `renderer.setAnimationLoop(null)`；恢复时重置累加器防止爆 tick。

## 6. 构建与发布（同 v2）

| 命令 | 产物 |
|---|---|
| `npm run dev` | Vite 开发，局域网可手机访问 |
| `npm run build` | `dist/web/` PWA（相对 base） |
| `npm run build:singlefile` | 可选单 HTML |
| `npm run cap:sync` | `vite build && cap sync android` |
| `npm run android:apk` | `android/gradlew assembleDebug`（本机需装 JDK21+SDK；当前本机没有，正式构建在 CI） |

GitHub Actions：`ci.yml`（测试+构建）· `deploy-web.yml`（main → Pages → `https://lvyunqi.github.io/Starloom/`）· `build-android.yml`（Temurin 21 + Android SDK → `assembleRelease`/debug → 上传 APK artifact，tag 时附 Release）。
`capacitor.config.ts`：`appId: com.lvyunqi.starloom`、`appName: 星茧`、`webDir: dist/web`；Android 开硬件加速 WebView（Capacitor 默认开）。

## 7. 玩法范围（3D 版）

- 一颗经纬网格星球（44×34 可建带 + 极地/海洋装饰），8 片矿脉（种子生成，经度环绕）。
- 9 种建筑：物流货栈、传送带、采矿机、电弧熔炉、装配机、矩阵研究站、风力涡轮机、太阳能板、电磁弹射器。
- 物品链：矿石→锭/磁铁/钢/石墨/晶格硅/玻璃→齿轮/磁线圈/电路板→太阳帆；蓝/红/黄/紫矩阵。
- 8 项科技；100 枚太阳帆 → 戴森球完成（恒星视图里球壳点亮）。
- 触摸：单指旋转、双指缩放、点选、拖铺传送带、检查面板（换配方/收集/拆除退款）。
- 第一版不做：星际航行、多星球、物流塔/无人机、蓝图、多人、服务器。

## 8. 验证计划

- Vitest：沿用 sim 测试；新增 `geo.test.ts`（dir↔tile 往返、经度环绕邻接、ray-sphere 拾取正确性、quat 朝向使 up==法线）。
- Playwright（Chromium 手机视口 390×844 DPR3，headless 需开 WebGL/SwiftShader）：canvas 有非空 WebGL 画面（读像素/截图）、放置建筑、拖铺传送带、时间推进产出、打开科技树研究、刷新后自动存档恢复、导出下载、导入恢复（含非法文件拒绝）、零 console error；横屏截图。
- CI：web build + APK build artifact 成功。

## 9. Codex（gpt-6.3-astra）分工

`subagent_codex`（本机 Codex 配 gpt-6.3-astra）做边界清晰的活：存档校验/迁移对抗 review、Capacitor/CI 配置审查、Playwright E2E 场景与球面几何测试；接口与主线由我写和合，同一文件不同时两边改。

## 10. 当前状态

- 已有草稿（未进仓库）：`src/data.js`、`src/sim.js`、`tests/sim.test.mjs`（第 4 个测试挂起待修）。
- 3D 版本的渲染、几何、输入、UI 全部尚未写。下一步：初始化仓库（git init + remote）→ TS/Vite/Three 骨架 → 迁移 sim → sphere 几何 + 相机 + 星球渲染 → 建筑/带/物品实例化 → UI/输入 → 存档 → PWA + Capacitor + Actions → E2E。
