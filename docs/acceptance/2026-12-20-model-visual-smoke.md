# 2026-12-20 26 套 Live2D 模型逐套渲染与动作验收

## 目标

补足“已检查 26 套模型文件引用，但尚未逐套在真实生产 Electron 中加载、
渲染并播放动作”的证据缺口。验收覆盖每套模型的：

- 通过现有模型按钮走真实模型切换、主进程提交和 UI 状态更新链路。
- 唯一当前 `Live2DModel` 运行时对象、有效缩放和可交互包围盒。
- `model.json` 与实际运行时 `motions`、`expressions` 元数据数量一致性。
- CDP 截图中存在足量非透明、不透明、彩色和亮度像素，并具有合理角色包围盒。
- 当前模型的现有动作按钮和首条动作经 IPC 被真实接受并显示对应动作状态。

## 方法与命令

新增可重复运行的可选命令：

```powershell
npm run smoke:models
```

`scripts/model-visual-smoke.ts` 复用 `scripts/electronHarness.ts`：

1. 在系统临时目录创建仓库外 `--user-data-dir`，移除
   `ELECTRON_RENDERER_URL`，启动 `out/` 生产 Electron。
2. 等待 renderer、preload/IPC、PixiJS、WebGL、26 个模型按钮和初始模型就绪。
3. 按 `src/renderer/public/models/manifest.json` 顺序逐套点击
   `[data-model-id]` 现有按钮，不直接调用模型管理内部函数。
4. 每次等待并核对：活动按钮与 `#panel-model` 均为目标 ID；状态为该服装的
   可用动作数；Ticker 监听器中恰有 1 个 `Live2DModel`；包围盒有效；
   WebGL 未丢失且无 fatal UI。
5. 读取 `model.internalModel.motionManager.definitions` 和
   `internalModel.settings.expressions`，要求数量与对应源 `model.json`
   的 motions/expressions 精确一致。
6. 通过 CDP `Page.captureScreenshot` 截取透明页面的 PNG，在本页中经允许的
   `data:` 图片与 2D canvas 解码，统计 alpha/RGB 与可见像素包围盒。当前
   150% 显示缩放下截图为 `2562×1530` 设备像素，不按 CSS 逻辑像素混淆。
7. 点击 `#panel-action-groups .action-buttons button` 中当前模型的首条真实
   动作按钮，等待状态精确变为 `动作：<action>`。
8. 任一模型超时、fatal、数量不符、截图为空、包围盒异常或动作被拒绝即失败。
   退出时关闭 Electron 并删除临时 user-data 目录。

像素断言阈值为：alpha≥16 至少 20000 像素、alpha≥128 至少 10000 像素、
RGB 最大最小差≥16 的彩色像素至少 1500 个、RGB 最大值≥48 的较亮像素至少
20000 个；可见包围盒宽 120 到 1800、高 320 到 1000 设备像素。

## 最近一次通过结果

环境为 Windows、150% 显示缩放、Electron `37.10.3` 和仓库当前生产构建。
26 套模型全部逐套通过：

```text
Model visual smoke passed: models=26, minAlpha=130339, minOpaque=127893,
minColor=58822, allActions=true, tempCleaned=true
```

覆盖清单与结果范围：

- 若叶睦 4 套：`casual`、`event`、`school_summer`、`school_winter`。
- 千早爱音 17 套：`037_*` 全部模型。
- 丰川祥子 5 套：`341_*` 全部模型。
- 运行时模型包围盒均为约 `367×459` CSS px，截图中实际非透明角色包围盒为
  `261..417 × 697..803` 设备像素。
- 逐模型非透明像素最少 `130339`，不透明像素最少 `127893`，彩色像素最少
  `58822`，较亮像素最少 `105970`；最大值均有充分余量，没有空白或单色
  剪影式通过。
- 运行时 motions 定义数覆盖 `42..107`，与 26 份 `model.json` 逐套精确一致；
  expressions 元数据覆盖 `18..29`，也逐套一致；动作按钮数覆盖 `40..105`。
- 26 套首条动作均被 IPC 接受：`event` 与 `341_event_297_story_01` 为
  `maskon_nf01`，若叶睦其余三套为 `mts_nf01`，其余模型为 `nf01`，每套
  状态均精确显示对应 `动作：<action>`。

最近一次完整 `npm run check` 同时通过：49 个测试文件、358/358 项测试、
26 套模型 3334 个引用、Python 语法、生产构建、3 个 renderer 文件 96 条私有
persona 文本缺席和严格 CSP；仅保留既有 `vendor/live2d.min.js`
classic-script warning。运行后临时目录和 Electron 进程均无残留。

## 边界

- 每套模型实际播放的是一条现有首条动作，不是全部 motions 的逐动作视觉与
  时长验收；动作列表数量和运行时定义数量已逐套核对。
- expressions 已核对运行时加载数量与 `model.json` 一致，引用文件存在性由
  `check:models` 覆盖；当前产品没有让用户直接逐个播放模型 expressions 的入口，
  本轮未逐条应用 696 个 expression 做视觉验收。
- 像素统计能发现模型未渲染、全透明、近似单色或严重尺寸异常，不等同于主观
  审美、每个动作无穿插、逐帧视觉质量或长时间显存/内存稳定性。
- 该命令要求可见桌面 WebGL 的 Electron 环境，不加入默认 `npm run check` 或
  CI；不替代 Win32 系统指针、人工硬件输入、真实语音、OBS 输出像素或安装包
  验收。
