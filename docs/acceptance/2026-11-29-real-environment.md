# 2026-11-29 真实环境验收记录

> 历史状态说明（2026-12-02）：本文件记录 2026-11-29 至 2026-11-30 的验收，
> 其中 detached worktree、`2a1c236` 未推送、远程 CI 未运行和生产 GUI 阻断等
> 结论只描述当时状态。PR #2 已合并到 `main`，当前主线为
> `da43753cbc7cab59fd76375812ff2a134784ef44`；最新关系记忆验收见
> `docs/acceptance/2026-12-02-relationship-memory.md`。

## 范围

本记录总结 2026-11-29 在 Windows 本机对 Live2D 应用进行的真实环境验收。

基线：

- 优化完成后、P2 空 API 提示修复前的代码基线：`27947a0`
- 当前交接基线：`6d0de41`，tag `v0.1.0-review-hardening`
- 本项目在验收期间没有修改功能源码。

验收目录 `.acceptance/` 已按用户确认在后续清理命令中删除。本文件保留关键
结论，不保留原始用户数据或完整日志。不要把本文件当成可复现的测试夹具。

## PASS

### 构建与启动

- Electron 生产构建启动正常。
- 透明、置顶窗口正常创建。
- Live2D 模型正常渲染。
- 单实例锁有效：第二实例自动退出（退出码 0），主实例继续运行。

### UI 与交互

- 右键模型可打开控制面板。
- 面板可通过标题栏拖动。
- 右下角手柄可执行缩放，调整面板自身尺寸。
- 聊天、语音、AI、角色四个页签可切换。
- F3、F4 快捷键有明确切换证据。
- 数字键切换模型有明确证据。
- 输入框首次输入数字不会触发模型切换。
- OBS 可识别窗口：

```text
[electron.exe]: 若叶睦 Live2D
```

- OBS 预览中透明模型正常。

### 聊天与数据

- 无 API 配置时聊天不崩溃。
- 当时错误文本为底层 URL 错误：

```text
[Failed to parse URL from /chat/completions]
```

- 该问题之后已由提交 `f56b4ed` 修复为面向用户的配置提示。
- 聊天历史写入 `memory.json`。
- 验收期间写入的内容“今天天气不错”已确认存在。

### 配置/记忆损坏恢复

已生成：

```text
config.json.corrupt-1795940579652
memory.json.corrupt-1795940579671
```

- 应用在两类损坏文件存在后仍可启动。
- 备份文件存在和应用继续启动属于已确认结果。
- 恢复提示是否在全局状态区域可靠可见未完成确认。

### 语音

GPT-SoVITS：

- 启动成功。
- 权重加载成功。
- 实际生成 WAV 文件。
- 文件大小：`302124` 字节。
- RIFF/WAVE 头正确。

Faster Whisper：

- 启动成功。
- `/health` 返回：

```json
{"ok":true}
```

- 参考音频转写成功：

```text
ごめんなさいバンドを壊してギター下手でずっと謝りたかった
```

- 手动按住麦克风说“今天天气不错”后，界面成功识别。

### 进程和端口

- 正常关闭后，受管理的语音子进程被清理。
- 端口 `9880`、`9881` 在关闭后无监听。
- 验收期间的 Electron、Python、OBS 临时进程最终均已结束。

## PARTIAL / BLOCKED

以下保留补充验收前的原始状态。F1/F2 已在后文“补充验收”中更新为通过；
损坏恢复提示也已在本文件中记录后续修复和复验结果。

### 损坏恢复提示可见性

- 没有取得可靠截图证据。
- 可能被启动时“随机动作模式”状态或后续随机动作状态覆盖。
- 因此只能确认恢复逻辑执行，不能确认提示用户体验完整。

### F1/F2

- F3/F4 和数字键有明确证据。
- F1/F2 没有像 F3/F4 一样留下清晰的独立切换记录。
- 不应报告为全部快捷键已逐项通过。

### 鼠标穿透窗口自动化

- CUA 对透明、鼠标穿透窗口的右键和长按操作不稳定。
- 最终右键和麦克风通过人工/元素方式完成。
- 当前没有证据表明这是应用缺陷，更可能是自动化工具和窗口穿透机制的兼容问题。

## 隔离误用声明

首次验收只改临时 `%APPDATA%`，实际仍打开了真实用户目录：

```text
C:\Users\34328\AppData\Roaming\live2d-mutsumi-streaming
```

发现后立即停止，并改用 Electron `--user-data-dir` 隔离。

需要如实保留的事实：

- 没有读取或输出真实配置内容。
- 应用可能向该目录写入 Chromium 偏好等本地状态。
- 后续所有验收必须使用独立 `--user-data-dir`，不得重复该做法。

## 最新代码检查

P2 修复后，在 2026-11-29 17:00 左右再次执行：

```text
npm.cmd run check
```

结果：

- TypeScript 类型检查通过。
- 32 个测试文件通过。
- 167/167 项测试通过。
- Electron 生产构建通过。
- 仍有 `vendor/live2d.min.js` classic script warning。

这次检查验证的是代码、单测和构建；它没有替代完整的真实窗口/OBS/语音复测。

## 补充验收（2026-11-29 20:13-20:28）

### 基线与隔离

- 当前提交仍为 `6d0de41`，标签 `v0.1.0-review-hardening`。
- 在受控沙箱外重新执行 `npm.cmd run check`，完整通过：
  - TypeScript：通过。
  - Vitest：32 个测试文件，167/167 项通过。
  - Electron 生产构建：通过。
  - 仅保留既有 `vendor/live2d.min.js` classic script warning。
- 生产窗口使用以下隔离目录启动，未读取或写入真实
  `%APPDATA%\live2d-mutsumi-streaming`：

```text
D:\AGENT\live\.manual-userdata
```

### PASS

#### F1/F2 和数字键保护

- F2：模型从 `casual` 切换到 `event`。
- F1：模型从 `event` 切回 `casual`。
- 输入框聚焦后输入数字 `2`，输入框内容为 `2`，模型保持 `casual`。
- 结合此前 F3/F4 证据，F1-F4 四个固定模型快捷键均已有独立真实切换记录。

#### 损坏配置/历史恢复

- 向隔离目录注入损坏的 `config.json` 与 `memory.json` 后连续重启。
- 三次启动共生成 6 个备份文件：

```text
config.json.corrupt-*
memory.json.corrupt-*
```

- 每次均生成对应的两类备份，应用继续启动并创建默认配置/空历史。
- 原损坏文件被移走，未阻塞生产窗口和 Live2D 渲染。

#### 本地 OpenAI 兼容流式聊天

- 使用仅监听 `127.0.0.1:18990` 的测试端点，验证真实应用内的 HTTP、IPC 和 UI
  链路；该端点不是第三方/外部 LLM 服务，也未使用真实 API Key。
- 请求到达 `/v1/chat/completions`，包含当前角色的 system prompt、用户消息、
  `stream: true` 和 `x-opencode-session: ses_manual_stream_test`。
- UI 先显示流式中间内容 `流式`，最终显示 `流式回复成功`。
- `memory.json` 中两条请求形成两组严格顺序的 user -> assistant 记录。

#### AI 回复后自动 TTS

- 在隔离实例中开启语音回复，继续使用本地 OpenAI 兼容流式端点产生回复。
- 实际 GPT-SoVITS 服务启动并监听 `127.0.0.1:9880`。
- UI 状态完成以下转换：

```text
正在启动 GPT-SoVITS...
-> 正在合成语音...
-> 语音服务空闲
```

- 过程中未显示 TTS 错误，聊天按钮恢复可用。
- 正常关闭应用后，GPT-SoVITS Python 子进程退出，`9880`、`9881` 无监听。
- 本地测试端点随后关闭，`18990` 无监听。

### FAIL / PARTIAL

#### 损坏恢复提示修复前状态

- 备份和应用继续启动均成功，但面板全局状态区没有观察到配置/历史恢复文案。
- 打开面板时看到的是随机动作状态，例如：

```text
动作：nnf02
```

- 代码时序核对显示：恢复消息由主进程排队，并在 `did-finish-load` 时发送；
  此时 renderer 的 `app:status` 监听可能尚未注册，之后
  `random动作模式`/随机动作又会更新状态。因此当前无法把恢复提示记为通过。
- 本轮按要求只记录问题，未修改功能代码。

#### 损坏恢复提示修复验证

- 根因有两层：
  - 恢复消息在 `did-finish-load` 时发送过早，renderer 的 `app:status`
    监听可能尚未注册。
  - `CharacterPanel` 的异步清单刷新较晚再次上报“当前服装”，可能覆盖恢复
    消息。
- 修复采用显式 renderer-ready 握手：
  - 新增 `RendererStatusQueue`，ready 前按序排队。
  - renderer 完成状态监听、模型初始化和角色面板清单刷新后才发送 ready。
  - 主进程先投递 renderer 初始状态，再刷新配置/历史恢复消息。
- 自动化验证：
  - 状态队列覆盖 ready 前排队、ready 后立即发送、重复 ready 和初始状态顺序。
  - `CharacterPanel.waitUntilReady()` 覆盖清单初始化完成边界。
- 真实生产环境验证：
  - 同时注入损坏 `config.json` 和 `memory.json`。
  - 页面约 `455ms` 时最终状态为
    `聊天历史文件损坏，已备份原文件并恢复为空历史`。
  - 该结果早于 15 秒随机动作定时器，不再被启动阶段角色状态覆盖。
- 修复后最终完整检查：
  - TypeScript：通过。
  - Vitest：34 个测试文件，172/172 项通过。
  - Electron 生产构建：通过。
  - 仅保留既有 classic script warning。

#### 仍未完成

- 没有逐个人格/音色/模型组合和全部 26 套模型进行复验。

## 补充验收（2026-11-30）

验收时间：2026-11-30 09:36-09:50。

### 隔离环境

- 使用生产构建和全新隔离目录：

```text
D:\AGENT\live\.manual-userdata-20261130
```

- 未读取、写入或打印真实
  `%APPDATA%\live2d-mutsumi-streaming` 中的配置和历史。
- 外部网络通过 `http://127.0.0.1:7897` 代理。

### 外部 OpenAI 兼容流式服务

- 在应用的“AI”页签配置公开端点
  `https://text.pollinations.ai/openai`，模型 `openai`，不填 API Key。
- 该端点属于外部第三方服务，不是本项目本地测试端点。
- renderer 观测到完整事件顺序：

```text
start
-> delta: 流
-> delta: 式
-> delta: 成功
-> complete: 流式成功
```

- 最终 UI 显示 `流式成功`，聊天按钮恢复可用。
- 隔离 `memory.json` 中严格按 user -> assistant 顺序保存：
  `请只回复四个字：流式成功` -> `流式成功`。
- 本次验证覆盖外部网络、SSE 增量解析和 renderer 事件链；因使用无鉴权公开
  服务，没有覆盖带 API Key 的鉴权路径。

### 真实麦克风语音闭环

- 使用本地 OpenAI 兼容端点、实际 GPT-SoVITS 和 Faster Whisper。
- 开启“语音回复”和“语音对话”后，使用真实麦克风录制并识别。
- 最终识别文本为 `今天天气不错`。
- 识别结果自动进入 LLM，助手回复为 `语音闭环验收成功`。
- GPT-SoVITS 状态完成以下转换：

```text
正在合成语音...
-> 正在播放语音...
-> 语音服务空闲
```

- 录音、STT、LLM、TTS 和播放链路均实际执行，没有停留在单独模块验证。

### 带 API Key 的 OpenCode Go

- 使用新的隔离目录：

```text
D:\AGENT\live\.manual-userdata-20261130-auth
```

- 首次使用 `https://opencode.ai/zen/go/v1` 返回
  `HTTP 401 Invalid credential`。
- 根据 OpenCode Go 当前公开文档，将 Base URL 修正为：

```text
https://opencode.ai/inference/go/openai/v1
```

- 通过应用界面重新保存有效的 OpenCode Console API Key 后，鉴权请求成功。
- renderer 观测到：

```text
start
-> delta: 鉴权成功
-> complete: 鉴权成功
```

- 隔离 `memory.json` 中 user -> assistant 顺序正确。
- 隔离 `config.json` 中 `apiKeyEncrypted` 非空，且不存在明文 `apiKey` 属性。
- 使用该带鉴权外部 LLM 完成真实麦克风闭环：

```text
STT: 今天天气不错
-> OpenCode Go 流式 LLM
-> GPT-SoVITS 合成
-> 播放
-> 语音服务空闲
```

- 助手最终回复：
  `嗯，阳光很温暖。这样的天气，很适合练习吉他呢。`

### 清理

- 正常关闭 Electron 后，GPT-SoVITS、Faster Whisper 和本地测试端点均退出。
- `9222`、`9880`、`9881`、`18990` 均无监听。
- 两次隔离用户目录、临时配置、加密凭据、历史、缓存和临时音频均已删除，
  未提交到仓库。

### 快速模型切换竞态

使用生产构建和独立目录：

```text
D:\AGENT\live\.manual-userdata-20261130-switch
```

验收步骤：

1. 通过 `--remote-debugging-port=9222` 连接 renderer。
2. 将 `037_casual-2023` 的模型请求延迟 1.8 秒，使旧请求晚于后续请求完成。
3. 先请求 `037_casual-2023`，随后立即请求 `event`。
4. 观察面板标签、角色名和全局状态 7 秒。

结果：

- 标签变化为 `casual -> event`，没有回退到 `037_casual-2023`。
- 角色名保持 `若叶睦`。
- 最终状态为 `当前服装：event，可用动作 82 个`。
- 证明旧请求后完成时不会覆盖最新模型、角色和会话状态。
- 正常关闭后 `9222`、`9880`、`9881`、`18990` 均无监听，隔离目录已删除。

### WAV 播放超时

运行 `tests/voice/electronAudioSink.test.ts`，使用可控时钟验证：

- 45 秒 WAV 在 30 秒时仍在等待，在 60 秒时按“时长 + 15 秒余量”超时。
- 正常播放结束、播放错误和主动停止立即结算并清理计时器。
- 非法 WAV 回退到固定 30 秒超时。

该结果验证主进程计时逻辑；既有真实 GPT-SoVITS -> renderer 播放闭环继续作为
IPC 和 `<audio>` 播放链路证据。

### renderer 崩溃恢复

使用生产构建和独立目录：

```text
D:\AGENT\live\.manual-userdata-20261130-recovery
```

通过 `--remote-debugging-port=9222` 连接 renderer 后执行 DevTools
`Page.crash`：

- 崩溃前标签为 `casual`，状态为 `随机动作模式`。
- 约 3.5 秒后重新连接，页面 `readyState` 为 `complete`。
- 模型标签恢复为 `casual`，canvas 宽度为 `2562`。
- 全局状态恢复为 `当前服装：casual，可用动作 57 个`。
- 证明有限退避策略能够重新加载 renderer 并恢复 Live2D UI。
- 正常关闭后 `9222`、`9880`、`9881`、`18990` 均无监听，隔离目录已删除。

### 输出窗口边界拆分回归

使用独立目录：

```text
D:\AGENT\live\.manual-userdata-20261130-output-window
```

- 重构后的生产窗口正常启动，模型标签为 `casual`，canvas 宽度为 `2562`。
- 导航接线测试确认陌生 URL 被拦截，新窗口请求被拒绝。
- DevTools `Page.crash` 后页面重新加载，`readyState` 为 `complete`。
- 恢复后模型标签仍为 `casual`，状态为 `当前服装：casual，可用动作 57 个`。
- 正常关闭后相关端口均无监听，隔离目录已删除。

### 主进程 IPC 注册拆分回归

使用生产构建和独立目录：

```text
D:\AGENT\live\.manual-userdata-ipc-20261130-1359
```

验证方式：

1. 使用 `--remote-debugging-port=9222` 连接生产 renderer。
2. 通过 `window.api.reportStatus()` 发送状态，并等待 `onStatus()` 收到相同
   文本。
3. 通过 `window.api.requestModelSwitch('event')` 触发真实模型切换。
4. 通过 `window.api.getConfig()` 读取 AI 配置视图。

结果：

- 状态回环收到 `IPC验收-20261130-1359`。
- 面板模型标签从 `casual` 更新为 `event`。
- 切换前后 canvas 均为 `2562x1530`，Live2D 保持渲染。
- `config:get` 返回 `baseUrl`、模型、角色、温度、超时、历史和
  `hasApiKey` 字段，没有明文 API Key。
- 自动化覆盖 21 个通道注册，以及 renderer-ready、聊天、音色切换、播放回执、
  历史读取和配置保存分支。
- TypeScript 通过；39 个测试文件，195/195 项通过；生产构建通过。
- 正常关闭后 `9222` 无监听，隔离目录已删除。

## 2026-11-30 人格深化验收补充

### 自动化门禁

HEAD：

```text
cea41934b9b0b2d1843dd8701e5dd965d9614410
```

完整命令：

```powershell
npm run check
```

结果：

- TypeScript typecheck 通过。
- Vitest：44 个测试文件，240/240 项测试通过。
- Electron 生产构建通过。
- 仍存在既有 `vendor/live2d.min.js` classic-script warning。

初次沙箱内 build 因访问 worktree/config 受限失败，错误为 esbuild
`Cannot read directory` / `Could not resolve`。这不是源码、测试或既有
`out/renderer/assets` EPERM 问题；受控环境重跑完整命令通过。

新增自动化覆盖包括：

- 五个深度 persona 和动态 system prompt。
- `initial` 0-2、`familiar` 3-11、`close` 12+ 阶段阈值。
- 称呼、喜欢、不喜欢和明确备注的有限提取与敏感/超长过滤。
- `relationships.json` 按角色保存、串行提交、原子写入和重复 requestId 去重。
- JSON root 损坏备份后恢复空记录。
- 错误、空回复、取消、过期 generation 和重复 requestId 不提交。
- 关系写入失败不把聊天 complete、历史写入或 TTS 变成错误。

### 2026-11-30 关系记忆安全与队列修复

修复提交：`e400e23`，基于 `279f82f`。

- 备注只提取到首个句子/分句标点；明显提示词注入和角色冒充内容不会进入记忆。
- 常见 API/token 凭据格式及明确健康、过敏和医疗事实会被拒绝；普通偏好和事实仍可保留。
- 存储失败后即使错误 reporter 抛错，`waitForIdle()` 仍正常完成，下一次提交继续执行。
- 完整 `npm run check`：TypeScript 通过，44 个测试文件、243/243 项通过，生产构建通过。
- 构建保留既有 `vendor/live2d.min.js` classic-script warning；本次没有新增生产 GUI
  验收或远程 CI 结论。

后续残余修复提交：`2a1c236`。

- 增加中文提示词外泄命令拒绝：直接要求泄露、输出、展示、打印、复述、告诉、
  说出或公开系统提示词/隐藏指令的备注不会进入关系记忆。
- 红测先复现旧规则保留 `泄露系统提示词` 并失败 1/7；恢复规则后聚焦测试 7/7
  通过，完整 `npm run check` 再次通过 TypeScript、44 个测试文件 243/243 项测试
  和 Electron 生产构建。

### 真实 LLM 单轮盲评

- Endpoint：`https://text.pollinations.ai/openai`。
- Model：`openai`；无 API Key。
- Proxy：`http://127.0.0.1:7897`。
- 参数：`temperature 0.7`、`max_tokens 320`。
- 实际可用样本：15 个；每个角色在 `initial`、`familiar`、`close` 各一次。
- 端点限流导致 106 次批量请求失败；这些失败只说明测试端点不可用，不作为
  persona 质量证据。
- 匿名样本 `B01`-`B15` 在查看隐藏映射前完成盲评，归属 15/15 正确。
- 白祥/黑祥区分明显；墨提斯区分明显。
- 15/15 均先回答用户问题，未观察到机械 catchphrase、背景倾倒或 persona 泄漏。

本节是条件性质量证据。15 个样本均为单轮，没有覆盖低情绪、技术问题和多轮
连续性，因此不能写成完整 persona 验收通过。

### 生产 Electron GUI 阻断

隔离目录：

```text
D:\AGENT\live\.manual-userdata-persona-verify-20261130
```

启动命令：

```powershell
.\node_modules\.bin\electron.cmd . `
  --user-data-dir="D:\AGENT\live\.manual-userdata-persona-verify-20261130" `
  --remote-debugging-port=9223
```

启动在 renderer 阶段前失败：

```text
GPU process exited unexpectedly: exit_code=-1073741515
GPU process isn't usable. Goodbye.
```

软件渲染 fallback 也未能恢复启动。因此本轮没有完成：

- Live2D canvas 和生产模型渲染。
- 五角色生产 payload 与 renderer 实机切换。
- 3 次/12 次关系阶段实机持久化。
- 称呼跨重启保留。
- 切换角色再切回时清空 `memory.json` 但保留关系记忆。
- 失败、取消和迟到 generation 的生产行为。
- 配置、语音、STT、播放和模型切换生产 IPC。
- 损坏 `relationships.json` 的生产恢复状态。
- OBS 捕获。

清理结果：

- 启动的 Electron 进程已终止。
- `9223`、`9880`、`9881` 和临时端点 `18080` 均无监听。
- 隔离用户目录和临时工具已确认路径后删除。
- 真实 `%APPDATA%\live2d-mutsumi-streaming` 未被读取、列出、修改或作为启动
  目录。

### 发布状态边界

以下内容是 2026-11-30 当时的历史记录，已被 2026-12-02 的 PR #2 合并结果取代。

- 当前 detached worktree 的实现基线是 `e22bbcd`，实现 HEAD 是 `cea4193`。
- `cea4193` 尚未推送，远程 Windows CI 未运行。
- 本轮没有获得当前生产 GUI 的通过结论；后续应在可运行 GUI 的主机上复验
  持久化、五角色切换、IPC、渲染和 OBS，再补充低情绪、技术问题和多轮质量
  检查。
