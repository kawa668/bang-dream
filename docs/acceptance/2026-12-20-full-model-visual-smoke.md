# 2026-12-20 26 套模型全量 motions 与 expressions 视觉验收

## 目标

在现有 `smoke:models` 逐套加载、透明截图和首条 UI 动作证据之外，逐条覆盖
仓库当前 26 套模型中的全部 motion 规格和全部 expression：

- 核对每套源 `model.json` 的 motion group、组内规格数量、expression 数量
  与运行时管理器完全一致。
- 逐条强制启动每个 motion group 下的每个规格，核对加载缓存、播放标志、
  `currentGroup` 和 `currentIndex`。
- 逐个应用 runtime expression，核对加载结果和 `currentExpression` 索引。
- 每次启动/应用后截取角色区域的透明 PNG，确认仍有足量 alpha、不透明、
  彩色和较亮像素，且没有 WebGL 丢失或 fatal UI。
- 保留原有快速验收路径：逐套点击模型按钮、整页透明截图，并通过现有动作
  按钮和 IPC 触发一次首条动作。

## 命令与方法

全量命令为可选验收，不加入默认 `npm run check` 或 CI：

```powershell
npm run smoke:models:full
```

快速命令保持原用途：

```powershell
npm run smoke:models
```

`scripts/model-visual-smoke.ts --full` 复用 `scripts/electronHarness.ts`：

1. 在系统临时目录创建仓库外 `--user-data-dir`，移除
   `ELECTRON_RENDERER_URL`，启动 `out/` 生产 Electron。
2. 从 `src/renderer/public/models/manifest.json` 和每个模型的 `model.json`
   计算已排序 group、每组件规格数、规格总数、expression 数和动作按钮数。
3. 每次点击模型按钮前记录当前运行时 `Live2DModel` 对象身份；等待新模型
   对象替换后再核对活动按钮、`#panel-model`、动作按钮名称全集、唯一模型、
   有效包围盒、WebGL 和 fatal 状态。这样不依赖可能被 15 秒随机动作覆盖的
   状态栏文案。
4. 快速路径继续通过 `#panel-action-groups .action-buttons button` 和 IPC
   触发首条现有动作。
5. 全量路径依次对每个 motion 调 `stopAllMotions()` 后执行
   `model.motion(group, index, 3)`，要求返回 true、已加载、正在播放且
   `currentGroup/currentIndex` 精确匹配；再按 0 到 N-1 应用
   `model.expression(index)`，要求返回 true、已加载且 `currentExpression`
   索引精确匹配。
6. 每一项等待 100 ms 后，以模型包围盒加 48 CSS px 边距、0.5 倍缩放调用
   `Page.captureScreenshot`，在 renderer 中解码 PNG 并检查像素指标。

裁剪可见帧阈值为：alpha 不小于 16 的像素至少 5000 个、alpha 不小于 128
的像素至少 4000 个、彩色像素至少 1500 个、较亮像素至少 4000 个；可见包围盒
至少 `60×150` 像素。整页截图仍沿用快速验收原有阈值和包围盒范围。

## 最近一次通过结果

环境为 Windows、150% 显示缩放、Electron `37.10.3` 和当前生产构建：
实现提交为 `ffa7cfe`。

```text
Full model visual smoke passed: models=26, motionGroups=1303,
motions=2534/2534, expressions=696/696, visualFrames=3230,
minFrameAlpha=28645, minFrameOpaque=27981, minFrameColor=11317,
allActions=true, tempCleaned=true
```

覆盖统计：

- 若叶睦 4 套：515 条 motion 规格、75 个 expression，共 590 个逐项帧。
- 千早爱音 17 套：1399 条 motion 规格、476 个 expression，共 1875 个逐项帧。
- 丰川祥子 5 套：620 条 motion 规格、145 个 expression，共 765 个逐项帧。
- 最大模型 `341_event_297_story_01`：212 条 motion 规格与 29 个 expression，
  共 241 个逐项帧全部通过。
- 每套模型同时继续通过快速路径的唯一运行时模型、整页透明截图与首条 UI
  动作检查。

运行后 Electron 进程和 `live2d-model-visual-smoke-*` 临时目录均为 0 遗留。

## 边界

- 逐项通过证明每个 motion 规格可由真实运行时启动、每个 expression 可由
  真实运行时应用，并在启动/应用后的一个采样帧中保持足够可见像素。
- 不表示每条 motion 已播放到自然结束，也不证明完整时长内的转场平滑、
  无穿模、无裁切、动作语义或主观画质；不统计每条 motion 的全帧序列。
- 当前产品 UI 没有逐个 expression 的用户入口，因此 expression 逐项证据来自
  renderer 内真实 `Live2DModel.expression()`/expressionManager 链路，而不是
  新增产品按钮。
- 全量命令依赖可见桌面 WebGL，不加入默认 `check` 或 CI；不替代 OBS 输出
  像素、Win32/人类硬件输入、真实语音、真人多设备/噪声环境或长时间显存、
  内存稳定性验收。
