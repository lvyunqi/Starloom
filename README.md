# 星茧 Starloom

**第三人称 3D 星球自动化工厂：驾驶工程师机器人，在整颗行星上铺设产线，造出 100 枚太阳帆点燃星茧。**

原创的「戴森球计划式」玩法游戏。Three.js / WebGL2，完整球面星球，手机**横屏**游玩；可当 PWA 安装，也有 Capacitor Android App。

- 🌐 **在线玩**：<https://lvyunqi.github.io/Starloom/>（手机请横屏）
- 📱 **Android APK**：GitHub Actions 的 `starloom-apk` artifact / Releases 自动附带（应用内锁定横屏）
- 📄 架构设计：[ARCHITECTURE.md](ARCHITECTURE.md)

## v2 大改（本轮）

- **整球面、大星球**：`R=160→260`，经纬网格从 44×34 的可建带扩成 **96×48 的整球面等距柱状网格**（`LAT_SPAN=180°`）——南北极、背面、赤道全都能建厂。地表不再是一格格的方糖块：底层是连续着色、带噪声起伏的海洋/草原/岩地/冰盖球体；矿脉是贴球面的色块（新增 27 处矿脉，跨国际日期线的也不撕裂）。
- **网格只在放置时出现**：平时看不到格线，进入建造模式才显示经纬网格、幽灵预览（建筑实心半透明模型）+ 可放/不可放绿色/红色提示。
- **第三人称工程师机器人**：头部/面罩/肩甲/背包/发光线圈 + 程序化步行摆动。左下**虚拟摇杆**（或 WASD/方向键）驾驶机器人沿球面切向行走、自动贴地、朝移动方向转身；相机围绕机器人（俯仰、距离、阻尼平滑跟随）。
- **操作顺手了**：拖动屏幕是「抓住星球」——向右滑，世界跟着手指向右移（相机反向绕行）；双指捏合 / 滚轮缩放；点击建筑打开检查面板；摇杆与相机可同时用双指。
- **自动放置**：选中建筑后点「⚡ 自动放置」，机器人走到哪就把当前建筑放到脚下——传送带会按行走方向自动转向。也可以继续传统「选建筑 → 点格子」。
- **光效升级**：PBR 金属材质 + 程序化环境反射（PMREM）+ ACES 电影色调映射 + **UnrealBloom 辉光**（建筑指示灯、熔炉炉窗、机器人核心、传送带箭头会微微发光）；暖色主光 + 冷色轮廓光 + 半球光；两层星空 + 远日耀斑 + 大气层辉光 + 缓慢漂移的云层。低端设备连续 2 次测得 <22fps 会自动关闭后处理并降到 1x 像素比。
- **模型精修**：9 种建筑全部重做（各 15–25 个零件）：采矿机=四柱钻塔+螺旋钻头；熔炉=砖红底座+烟囱+橙色炉窗；装配机=齿轮组+机械臂；研究站=悬浮紫色矩阵+双环；风机=三叶；光伏=倾斜电池板；货栈=集装箱+龙门吊；弹射器=轨道炮管。传送带=金属带体+发光箭头。
- **矿脉有真模型了（Codex gpt-6.3-astra 建模）**：四种矿都是程序化手工质感的低多边形矿石堆：铁矿=钢蓝碎岩+冰冷晶体亮点；铜矿=橙金矿块嵌在墨绿围岩+铜绿锈斑；煤矿=近黑切面煤块+稀疏青蓝晶点；石矿=米灰层叠板岩+石英闪光。由 `src/render3d/oreKit.ts`（Codex 产出，约 4,460 三角/套，每个矿种一个 merged geometry）逐格实例化到球面并按纬度压缩，**靠近机器人 175 单位内用精细模型，远处自动换 80 三角的低模轮廓**（`oreLod.ts`），所以既好看又不掉帧。
- **手机横屏**：竖屏时显示「请横屏游玩」引导页；页面首次触摸会尝试 `screen.orientation.lock('landscape')`；Android 清单设 `sensorLandscape`。横屏布局重排（紧凑顶栏、摇杆在左下、自适按钮在右下、建造坞缩小并居中）。
- **面板稳定**：检查面板与科技树改为原地更新 DOM（不再每 0.2 秒重建），菜单/胜利面板不再周期重建；滚动条保持不动，点按钮不脱手。

## 操作（横屏手机）

| 输入 | 作用 |
|---|---|
| 左下摇杆 / WASD / 方向键 | 驾驶工程师机器人（相对屏幕方向移动） |
| 拖屏 | 抓世界转视角：向右滑 → 世界跟着手指右移；向上滑 → 抬高视角 |
| 双指捏合 / 滚轮 | 缩放（72–330） |
| 点建筑 | 打开检查面板（换配方、收取、拆除退款、转向） |
| 建造坞 | 选建筑 → 点地图格子放置；或点「⚡ 自动放置」后边走边放 |
| 传送带 | 选传送带后按住拖过格子连续铺设（自动拐弯）；方向键改朝向；也可自动放置沿行走轨迹铺 |

## 玩法

- 整颗行星 96×48 格。采矿机→电弧熔炉→装配机→矩阵研究站→传送带→物流货栈→风机/光伏→电磁弹射器。
- 17 种物品、16 个配方、8 项科技逐级解锁。研究出「戴森球理论」后造太阳帆并送入**电磁弹射器**，发射 100 枚 → 星茧完成（顶部 ☀ 进入星茧视图看环绕恒星的太阳帆壳）。
- 电力：风机 300kW / 光伏 600kW，供电不足全场按比例降速。

## 功能

- **3D**：Three.js r170；球面数学在 `src/geo/sphere.ts`（纯函数），渲染层只做 x 镜像让「东」在屏幕右边。
- **存档**：每 3 秒防抖自动存 + 10 秒兜底 + 切后台/关闭页立即存。Web 用 localStorage、App 用 Capacitor Preferences。主槽 + 备份槽，坏主档自动回退备份；恢复后暂停自动存直到玩家手动保存/重置，防覆盖唯一好档。所有写入串行排队；只把**合法**主档轮换进备份。导出/导入 `.starloom.json`（校验完整，包含机器人位置和相机视角）。
- **PWA**：Workbox 预缓存（含 texture），可加桌面离线玩。
- **Android**：Capacitor 6 工程（`android/`），锁定横屏，GitHub Actions 自动构建 APK。

## 本地开发

需要 Node 20+。

```bash
npm install
npm run dev        # Vite 开发服务器
npm test           # Vitest：模拟/球面几何/存档/进程（32 个）
npm run build      # tsc --noEmit && vite build → dist/web
npm run test:e2e   # Playwright 横屏手机视口 40 项断言（需先 build；设 CHROMIUM_PATH）
```

App 构建：

```bash
npm run cap:sync   # vite build + cap sync android
cd android && ./gradlew assembleDebug   # 需 JDK 21 + Android SDK（本机没有，由 GitHub Actions 构建）
```

工作流：`ci.yml`（vitest+tsc+build）、`deploy-web.yml`（main → GitHub Pages）、`build-android.yml`（push main → 上传 `starloom-apk` artifact）。

贴图是脚本程序化生成的：`scripts/gen_planet_albedo.py`（1024 星球贴图）、`scripts/gen_clouds.py`、`scripts/gen_planet_textures.py`。

## 结构

```
src/
  game/       纯 TS 模拟（data, types, mapgen, sim, index）
  geo/        sphere.ts：整球面等距柱状映射/方向四元数/ray-sphere 拾取/slerp
  render3d/   geoKit.ts 程序化建筑 · robot.ts 工程师机器人 · oreKit.ts 矿脉模型(Codex) · oreLod.ts 远景低模 · stage.ts 场景/相机/机器人/后期
  input/      gestures.ts 触控手势 · joystick.ts 虚拟摇杆+键盘
  ui.ts styles.css   HUD/建造坞/检查/科技/库存/存档面板/横屏引导
  platform/   storage.ts · native.ts
  save/       envelope.ts · service.ts
  main.ts     组装 + 30Hz 固定步长 + 帧循环 + 持久化
tests/        sim/geo/save/progression tests · e2e/run-e2e.mjs（横屏 844×390）
android/      Capacitor Gradle 工程
.github/workflows/  ci · deploy-web · build-android
public/textures/    planet_albedo.png · clouds.png
```

## 验证

- `npx vitest run`：**32 passed**（4 个文件）。
- `npx tsc --noEmit`：无错误。
- `npm run test:e2e`（Chromium SwiftShader 软件 WebGL，**844×390 横屏**手机视口）：**40 passed, 0 failed**，零 console/page error。覆盖：首次帮助、机器人模型、摇杆可见、高质量+Bloom 挂载、**3D 矿脉模型实例化（精细+远景 LOD）**、**W 前进 / 摇杆向前向右 / 松开归零**、**拖屏右滑 → yaw 减小（世界跟着手指向右）**、滚轮缩放、点按放风机/采矿机/熔炉、检查面板、拖铺传送带拐弯、铁锭送达货栈、自动放置沿线铺带（含 LOD 组校验）、科技树研究+滚动保持+装配机解锁、自动存档刷新恢复（含机器人位置）、导出/导入/非法导入拒绝、星茧视图与返回、竖屏提示、无报错。
- 端到端测试为了在无 GPU 的 headless SwiftShader 下稳定跑，deviceScaleFactor 设为 1 并用条件等待；真机（有 GPU）仍用 devicePixelRatio 2 与 Bloom。
- 截图在 `tests/e2e/artifacts/`（v2-*、gallery-*、land-*）。

## 已知限制

- 没有真正的脚印 IK / 脚踩地形起伏（地面是光滑球面，机器人贴球面走）；没有武器/建造动作动画。
- 无音频；无多人。
- 贴图由噪声生成（不是美术手绘），被云层/光照覆盖后整体是风格化的「低多边形 + 发光」观感，并非戴森球计划同级的资产精度。
- 戴森球视图是环绕恒星的太阳帆壳 + 线框，不是逐片拼的壳。
- 机器人长时间走会绕到球背面；用「自动放置」或点地图放置即可，不需要手动找路。
- 矿脉模型是程序化网格（非手绘贴图），近距离细看是低多边形风格；目前只有 4 种矿的静态矿堆，无动态反光/采集破碎动画。