# 星茧 Starloom

**在 3D 星球上建自动化工厂，造出 100 枚太阳帆完成戴森球。**

原创的「戴森球计划式」自动化工厂游戏：一颗真正的 3D 星球（Three.js / WebGL2），经纬网格作模拟网格，触摸操作，手机浏览器和 Android App 都能玩。不使用《戴森球计划》的名称、美术与素材。

- 🌐 **在线玩（手机浏览器 / PWA）**：<https://lvyunqi.github.io/Starloom/>
- 📱 **Android APK**：GitHub Releases / Actions 的 `starloom-apk` artifact（下载后可侧载安装）
- 📄 架构设计：[ARCHITECTURE.md](ARCHITECTURE.md)

## 玩法

- 在一颗球面星球的 44×34 经纬网格上建厂：采矿机、电弧熔炉、装配机、矩阵研究站、传送带、物流货栈、风机、光伏、电磁弹射器。
- 物品链：铁矿/铜矿/煤/石矿 → 铁锭/铜锭/磁铁/钢材/石墨/晶格硅/玻璃 → 齿轮/磁线圈/电路板 → 太阳帆；同时做蓝/红/黄/紫四种科技矩阵。
- 8 项科技逐级解锁；最终把 100 枚太阳帆射入恒星轨道，完成「星茧」（戴森球）。
- 电力约束：供电不足时全场按比例减速。

### 操作（手机）

| 手势 | 作用 |
|---|---|
| 单指拖动 | 旋转星球 |
| 双指捏合 | 缩放（桌面可用滚轮） |
| 轻点建筑 | 打开检查面板（换配方、收取、拆除退款） |
| 底部建造坞 | 选建筑 → 点地图放置；幽灵变绿可放、变红会 toast 原因 |
| 建造模式按住拖动（传送带） | 一次铺一整条线，拐弯会自动转向；方向键可改朝向 |

顶部有电力、星茧进度、科技、库存、菜单；点 ☀ 进入星茧视图看太阳帆环绕恒星。

## 功能清单

- **3D 星球**：球面光照、星空、大气层、程序化低多边形建筑（InstancedMesh 实例化）、球面传送带、带上的物品在两个格心间球面插值滑动、弹射粒子、星茧视图。
- **触摸 & 鼠标**：Pointer Events 手势识别（非依赖 OrbitControls），解析 ray-sphere 拾取格子的 O(1) 算法。
- **自动存档**：每 3 秒防抖自动保存（另有 10 秒兜底），切后台 / 关闭页面立即保存。所有存储写入串行排队；主存档损坏时自动从备份恢复并暂停自动保存，直到用户手动保存/重置，避免覆盖唯一的好档。
  - Web：`localStorage`
  - Android App：`@capacitor/preferences`（原生 SharedPreferences，不随浏览器缓存清理）
  - 主槽 + 上一份备份快照，坏档自动回退备份；存档带版本号与格式校验。
- **导入 / 导出（Web 与 App）**：菜单 → 存档管理。导出为 `.starloom.json` 下载（App 内走系统分享）；导入支持选文件或粘贴文本，显示摘要确认后替换，并把当前进度写入备份。非法/不兼容存档拒绝且不改现状。
- **PWA**：vite-plugin-pwa（Workbox）预缓存，可添加到主屏幕离线玩。
- **Android App**：Capacitor 原生壳，GitHub Actions 自动构建 APK。

## 本地开发

需要 Node 20+。

```bash
npm install
npm run dev          # Vite 开发服务器（--host 已开，手机可局域网访问）
npm test             # Vitest：模拟核心、存档、球面几何（32 个）
npm run build        # tsc --noEmit && vite build → dist/web（PWA）
npm run test:e2e     # Playwright 手机视口端到端（需先 build；CHROMIUM_PATH 指向 Chromium）
```

### App 构建

```bash
npm run cap:sync     # vite build + cap sync android（把 dist/web 拷贝到 android 工程）
cd android && ./gradlew assembleDebug   # 需要 JDK 21 + Android SDK
```

本机没有 JDK / Android SDK，APK 由 GitHub Actions 的 `Build Android APK` 工作流用 Ubuntu runner 自带 SDK 构建：push main 自动跑，产物为 `starloom-apk` artifact，Release 发布时自动附加 `starloom.apk`。首版 APK 成功构建（约 4.1 MB）。

## 架构速览

```
src/
  game/        纯 TS 模拟：data.ts · types.ts · mapgen.ts · sim.ts · index.ts （不碰 DOM / 不 import three）
  geo/         sphere.ts：tileDir/tilePoint/tileQuat/beltQuat/raySpherePick/sphericalLerp（纯数学）
  render3d/    geoKit.ts 程序化建筑几何 · stage.ts 场景/实例化/粒子/星茧视图/OrbitCamera
  input/       gestures.ts Pointer Events 手势
  ui.ts        HUD、建造坞、检查面板、科技树、库存、菜单、存档面板、帮助、胜利
  platform/    storage.ts StorageAdapter + WebStorageAdapter · native.ts 自动选择 Preferences
  save/        envelope.ts（格式/校验/摘要）· service.ts（防抖自动存、双槽备份、导入安装）
  main.ts      组装 + 固定步长 30Hz 模拟 + 渲染循环 + 持久化钩子
  styles.css   移动优先深空工业风 UI
tests/         sim.test.ts · geo.test.ts · save.test.ts · progression.test.ts · e2e/run-e2e.mjs
android/       Capacitor 生成的 Gradle 工程
.github/workflows/  ci.yml · deploy-web.yml · build-android.yml
```

- **模拟**：`tick(state, dt)` 推进传送带/机器/研究/弹射；固定步长 1/30 s 累积，最多补 5 步。
- **拾取**：相机射线解析求交球面 → 经纬度 → 格子，空格也能精确点中。球面经度做了一次 x 镜像，使网格 +x 在默认视角里朝屏幕右方。
- **存档**：`SaveEnvelope { format:'starloom-save', version:1, savedAt, game, view }`；`game` 不含 `_map` 缓存和事件队列（种子重建地图）。

更完整的设计与权衡见 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 验证

- `tests/sim.test.ts`：采矿机→传送带→熔炉→货栈全链路、供电、机器直连、拆除退款、科技、传送带间距、弹射器与戴森完成、存读档。
- `tests/geo.test.ts`：经纬↔方向往返、经度环绕、四元数朝向、ray-sphere 拾取、slerp。
- `tests/save.test.ts`：信封、校验、摘要、防抖、双槽备份回滚、导入安装、写入失败。
- `tests/progression.test.ts`：研究→装配机→研究站→蓝矩阵闭环。
- `tests/e2e/run-e2e.mjs`（390×844 手机视口，Chromium WebGL）：30 项断言全通过——首次引导、点按放置、检查面板、拖动铺带并拐弯入库、旋转/缩放、科技研究解锁与滚动位置保持、自动存档刷新恢复、导出下载、导入替换、非法导入拒绝、星茧视图与返回按钮、横屏、零 console 错误。

## 已知限制（v1）

- 单颗星球、固定 44×34 可建带；无星际航行/多星球/物流塔/蓝图。
- 建筑为程序化低多边形；无实时阴影、无 PBR。物品在格间沿球面插值，不是沿弯曲传送带轨道逐曲线运动。
- 戴森球是进度可视化 + 星茧视图，不是逐片建造的 3D 壳。
- 无音频。
