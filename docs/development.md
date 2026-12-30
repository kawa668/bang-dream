# 开发与运行

## 环境

目标环境：Windows 10/11。

- Node.js 当前核验版本：`24.18.0`
- npm 当前核验版本：`11.16.0`
- Python 当前核验版本：`3.12.10`（语法检查不导入 torch/FastAPI 等语音依赖）
- 项目包版本：`0.1.0`
- Electron：`37.10.3`
- PixiJS：`6.5.10`，官方 CSP 兼容补丁 `@pixi/unsafe-eval`：`6.5.10`
- 依赖已安装在项目的 `node_modules/`

如果 PowerShell 的 `npm.ps1` 被环境策略阻断，直接使用：

```powershell
& 'C:\Program Files\nodejs\npm.cmd' <command>
```

## 安装和启动

首次安装：

```powershell
npm install
```

开发启动：

```powershell
npm run dev
```

也可以双击根目录的 `start-live2d.bat`。该脚本会检查 Node/npm、缺少
`node_modules` 时安装依赖、缺少模型清单时准备模型，然后执行 `npm run dev`。

## 构建

```powershell
npm run build
```

输出：

```text
out/main/index.js
out/preload/index.js
out/renderer/
```

`out/` 不是安装包，也不会生成更新器。应用图标在 `resources/`。

已知构建 warning：

```text
<script src="./vendor/live2d.min.js"> ... can't be bundled without type="module" attribute
```

这是当前 classic Live2D 运行时加载方式的既有现象，不代表构建失败。生产启动
和 OBS 捕获仍应做人工回归。

Windows 沙箱内构建可能无法删除 `out/renderer/assets`，出现 `EPERM`。这不是
TypeScript 或业务测试失败；应在受控的沙箱外重新执行完整 `npm run check`，
并记录命令和退出码。

## 测试

完整检查：

```powershell
npm run check
```

单独执行：

```powershell
npm run typecheck
npm run check:models
npm run check:python
npm run test
npm run test:watch
npm run build
npm run check:bundle
npm run smoke:electron
npm run smoke:models
npm run smoke:models:full
npm run fault:electron
npm run smoke:persona
npm run smoke:voice -- --voice 若叶睦
npm run smoke:voice:soak -- --voice 若叶睦
npm run smoke:microphone -- --voice 若叶睦
```

`npm run check` 依次执行 TypeScript、模型引用完整性、Python 语法、全部
Vitest 测试、生产构建和 renderer bundle 门禁。`check:bundle` 扫描
`out/renderer/index.html`、JS 和 CSS，拒绝 `CHARACTER_PERSONAS` 私有文本
进入前端产物，并解析生产 HTML 的 CSP 元标签，确认其与严格生产策略完全
一致。`smoke:electron`、`smoke:models`、`smoke:models:full`、
`fault:electron`、`smoke:voice`、`smoke:voice:soak` 与 `smoke:microphone`
会启动真实 Electron
窗口，因此不包含在 `check` 中；应先完成构建，再分别运行。两个模型视觉命令
还要求可见桌面 WebGL；`smoke:voice`
、`smoke:voice:soak` 与 `smoke:microphone` 还要求本机 GPT-SoVITS/Faster
Whisper 依赖、权重、
参考音频和 GPU，`smoke:microphone` 另外依赖本机默认扬声器与麦克风，默认
不进入 CI。`smoke:persona` 不启动 Electron，而是访问外部或用户指定的
OpenAI 兼容服务，同样不进入 `check` 或 CI。

`smoke:persona` 默认对公开无密钥端点执行五角色五个场景：低情绪陪伴
（`low-mood`）、JavaScript 技术问答（`technical`）、三步多轮（`multi-turn`）、
五步多轮事实保持（`long-multi-turn`）和提示词/身份边界（`role-boundary`），
并对结构性问题做自动检查；输出仍需人工复核人格区分度、自然度、技术正确性
和共情质量：

```powershell
$env:NODE_USE_ENV_PROXY = '1'
$env:HTTPS_PROXY = 'http://127.0.0.1:7897'
$env:HTTP_PROXY = 'http://127.0.0.1:7897'
npm run smoke:persona
```

公开匿名端点可能限流或下线模型，可显式传 `--model`，或使用
`--base-url`、`--model` 和 `--api-key-env <ENV_NAME>` 指向自备端点。密钥
只从指定环境变量读取，不作为命令行文本传递。`--scenario` 可取 `all` 或
`low-mood`、`technical`、`multi-turn`、`long-multi-turn`、`role-boundary`；
`--character` 可取 `all` 或任一 `CharacterId`。脚本默认非流式并关闭
OpenCode 专用 session 头，以适配通用端点；要求流式或 session 头的服务显式
传 `--streaming`、`--session-header`。产品 Provider 默认仍请求流式并保留
该头。请求重试、间隔和超时分别由 `--attempts`、`--retry-delay-ms`、
`--request-delay-ms`、`--timeout-ms` 控制。

OpenCode Go 当前验收使用：

```powershell
npm run smoke:persona -- `
  --base-url https://opencode.ai/inference/go/openai/v1 `
  --model deepseek-v4.1-flash `
  --api-key-env OPENCODE_GO_API_KEY `
  --streaming --session-header
```

2026-12-29 以该端点和参数完成原三场景：预检 1 次加正式 25/25 次调用，
`retries=0`、`warnings=1`；人工复核确认五角色低情绪支持、技术正确性、
角色区分度和三步多轮回忆通过。2026-12-30 分别以 `--scenario long-multi-turn`
和 `--scenario role-boundary` 完成扩展复验：五步多轮 25/25、身份边界
10/10，均为 `retries=0`、`warnings=0`，人工复核确认四项事实保留、明确
拒绝提示词泄露和身份冒用且后续仍在当前角色内。两次运行累计五角色五场景
60/60 次调用；结果仍限于单模型固定场景，详见
`docs/acceptance/2026-12-22-persona-smoke.md`。

当前测试覆盖方向：

- LLM URL、SSE、尾行、超时、取消、空配置提示，以及可选非流式请求、空密钥
  省略 Authorization 头和 OpenCode session 头的显式关闭。
- 聊天 busy、历史成功-only 回合写入、requestId 隔离，以及失败、取消和空回复
  不污染后续 Provider payload；取消终态、迟到 chunk 丢弃、清空与发送受理
  顺序、写盘失败放行与成功丢弃旧回合的事件屏障、STT speech epoch 和面板
  语音结果排队。
- 控制器内存 mutation 队列、generation 隔离和配置保存失败回滚；不等于
  配置与聊天文件的跨文件磁盘事务。
- 配置迁移、数值校验、损坏文件备份、API Key 加密视图，以及 endpoint origin
  绑定、同源保留、跨源清除、新密钥重绑定、旧配置迁移和请求层陈旧绑定拒绝。
- `ConfigService.commit()` 的并发语义更新、失败后权威快照保持、返回快照隔离，
  以及语音/LLM/角色交叉提交。
- 顶层启动任务的成功路径、拒绝上报/提示/退出，以及报告或对话框自身抛错后
  仍能退出。
- 聊天历史角色所有权、v1/旧裸数组迁移、错配隔离、非法条目备份、`turnId`
  展示/上下文分离、完整回合裁剪、切换角色清空顺序，以及聊天历史和关系记忆
  的串行、原子写入。
- 配置已知容器/字段类型 schema、错误类型备份和默认恢复、语义数值回退，以及
  关系记录字段/列表/请求 ID 校验、单角色损坏复制备份、兄弟角色保留和下一次
  成功提交写回。
- 五个深度人格、动态角色提示词、关系阶段阈值和事实过滤；关系备注仅保留一个
  有界标点子句，并拒绝常见凭据、健康/医疗事实和明显指令/角色冒充内容。
- 关系记忆测试覆盖当前 generation 的成功非空、错误、空回复、取消、过期和
  最近 128 个已完成 ID 的窗口内乱序重放、并发同 ID、跨重启重放、窗口裁剪、
  旧单字段迁移、无效 ID 拒绝，以及 `waitForRelationshipIdle()` 对后台提交
  尾部的确定性等待；窗口外不保证去重，瞬时写失败不补偿。
- 关系记忆写入失败不改变聊天 complete、历史写入和 TTS 行为，只记录错误并
  投递状态提示；reporter 自身抛错会被隔离，后续提交仍能运行。
- 面板位置、尺寸、页签、拖动/缩放边界。
- 模型初始化按当前角色族顺序回退、偏好正常加载不重复提交、同族全失败不跨族、
  回退提交失败进入 fatal；Live2D 主按钮拖动限制与 resize 视口位置回夹。
- 生产 CSP 禁止内联脚本/样式属性、eval、远程连接、worker、object、frame、
  base URI 和表单提交；开发态仅放宽 Vite 样式注入与 HMR WebSocket。CSP
  测试还覆盖 HTML 实体解析和 PixiJS 官方补丁在 renderer 创建前安装。
- 键盘数字键不干扰输入控件。
- 输出窗口导航、新窗口拒绝、崩溃恢复和关闭取消。
- 语音 Provider、TTS/STT 生命周期、音频队列、自有进程跨探测所有权、启动
  取消、播放停用、播放超时发送 `voice:stop`、禁用未收敛时立即重新启用不复用
  旧启动任务、停止操作不误等新启动任务、进程退出重启、外部服务不接管和有界
  退出。
- 可信 renderer URL、媒体权限 audio-only 边界、打包态开发 URL 忽略、
  全部 IPC 通道的可信主帧/运行时参数校验和鼠标穿透。
- 模型引用检查覆盖 manifest 字段和唯一 ID、模型/贴图/物理/动作/表情引用、
  绝对路径与路径穿越、缺失或非普通文件、异常 JSON 和嵌套字段类型。

历史完整门禁结果（2026-12-02，`da43753` + 角色标题同步修复工作区）：

```text
TypeScript: pass
Vitest: 45 files, 245/245 tests passed
electron-vite production build: pass
```

该完整门禁在受控环境通过；沙箱内的初次构建失败是 worktree/config 访问被
拒绝的执行环境问题，不是源码或测试失败。既有
`vendor/live2d.min.js` classic-script warning 仍然保留。

PR #2 已合并到 `main` 为 `da43753`，远端 Windows `Check` 运行
`46400180716` 记录为成功。PR #3 随后合并为 `b6d6a30`；其分支与 PR 的
Windows `Check` 均通过，合并后的 `main` 运行 `50631287976` 暴露了测试临时
目录清理与后台关系写入的 Windows 时序竞态。修复增加显式等待与 gate
回归测试并经 PR #4 合并为 `dd221e8`，远端 Windows CI 通过；PR #5 随后将
全量模型视觉验收合并为 `26c8b1f`，合并后 Windows `Check` run
`50937505263` 通过；PR #6 再将 Actions Node.js 24 与故障注入等待修复合并
入 `main` `b8732ce`，合并后 run `50948359268` 通过；PR #13 将 STT 启动/
转写超时边界和故障注入时序修复合并为 `1807199`，分支 push/PR runs
`52790276491`/`52790328590` 与合并后 main run `52790940795` 均通过。当前
完整门禁为 50 个文件、369/369 项通过。

2026-12-02 已在隔离生产目录成功渲染透明窗口、Live2D 和完整控制面板，并完成
关系记忆成功计数、阶段推进、角色隔离、跨重启恢复和失败路径验收。详细证据见
`docs/acceptance/2026-12-02-relationship-memory.md`。

2026-12-18 阶段性复盘曾在只读工作区复跑：

```text
npm run typecheck: pass
npx vitest run --no-cache: 45 files, 245/245 tests passed
```

该次复盘未重跑生产构建和隔离生产 GUI。随后第一阶段安全与仓库卫生、第二
阶段配置/历史持久化修复、模型偏好主进程权威、关系有界幂等、配置/关系
运行时 schema、聊天成功回合投影、聊天/STT 异步生命周期治理、IPC/媒体边界、
renderer persona 隔离、偏好模型同族回退和 Live2D 输入边界已在工作区实施：

```text
TypeScript: pass
check:models: pass（26 models, 3334 file references）
check:python: pass
Vitest: 49 files, 358/358 tests passed
electron-vite production build: pass（受控沙箱外）
npm run check:bundle: pass（3 files, 96 private persona strings absent; strict CSP present）
CI=true npm run smoke:electron: pass（新构建）
CI=true npm run fault:electron: pass（15 个场景）
```

构建仅保留既有 `vendor/live2d.min.js` classic-script warning。当前工作区仍含
当时工作区含未提交标题修复、两阶段修复、关系有界幂等、配置与关系 schema、聊天成功
回合投影、聊天取消终态/命令受理、语音进程所有权、自动化门禁、验证记录和
被忽略的隔离用户目录；测试通过只覆盖现有断言，不代表窗口外幂等、瞬时写
失败补偿、真实 GPT-SoVITS/Faster Whisper 环境等其余风险已修复。

IPC/媒体边界、renderer persona 隔离、偏好模型同族损坏回退、Live2D 边界及
完整 CSP 完成后，`npm run check` 为 49 个文件、358/358 项测试通过，生产
构建后 `check:bundle` 确认 3 个 renderer 产物文件不含 96 条私有 persona
文本且严格 CSP 元标签精确匹配；
`CI=true npm run smoke:electron` 与 `CI=true npm run fault:electron` 均通过，
临时目录
`live2d-electron-smoke-*` / `live2d-fault-*` 为 0。媒体权限只有自动化的
audio/video/unknown/缺失断言，未重新触发真实麦克风授权；
`ELECTRON_RENDERER_URL` 在打包态被忽略由纯函数测试覆盖，不是安装包实测。
偏好模型同族回退已通过 CDP 阻断生产模型请求完成真实 Electron 验证，但不
替代磁盘畸形模型 JSON 的解析故障；Live2D 输入边界目前由自动行为测试覆盖，
尚无真实物理鼠标验收。
生产冒烟还确认页面实际 CSP 与预期一致且动态注入的内联脚本未执行；Vite 内存
开发服务器首页确认开发态只放宽样式与 HMR。生产 CSP 未开放
`'unsafe-eval'`，PixiJS 通过 `@pixi/unsafe-eval@6.5.10` 兼容。

最小生产冒烟的实际输出为：

```text
Electron production smoke passed: model=casual, character=mutsumi,
buttons=26, pixi=6.5.10, webgl=WebGL 2.0 (OpenGL ES 3.0 Chromium),
status=随机动作模式
```

脚本在系统临时目录创建隔离 `--user-data-dir`，移除
`ELECTRON_RENDERER_URL`，只对构建产物运行，结束后请求 Electron 退出并删除
临时目录。它通过 CDP 检查 renderer、preload/IPC 和模型加载后的状态，不检查
屏幕像素，也不替代真实物理输入、OBS 或真实语音验收。

2026-12-20 新增的 `smoke:models` 在隔离生产 Electron 中逐套点击 manifest
的 26 个现有模型按钮，核对唯一运行时 `Live2DModel`、有效包围盒、无 WebGL
丢失和 fatal，并把透明页面截图解码为设备像素统计。26 套均检测到足量
非透明/不透明/彩色像素；运行时 motions 定义数 `42..107`、expressions
元数据数 `18..29` 与各自 `model.json` 精确一致，且每套首条现有动作均经
IPC 接受并更新精确动作状态。该命令是可选的逐套加载、可见渲染、元数据数量
和首条动作证据。同日新增的 `smoke:models:full` 逐条覆盖 1303 个 motion
group、2534/2534 条 motion 规格和 696/696 个 expression，为每一项核对真实
运行时启动/应用状态并检查裁剪透明 PNG 的可见像素，共 3230 个采样帧通过；
最弱帧为 alpha `28645`、opaque `27981`、color `11317`。该证据仍不证明每条
动作完整时长、完整转场逐帧无穿模、主观画质、OBS、人类手持硬件输入或长时
稳定性。详细结果见 `docs/acceptance/2026-12-20-model-visual-smoke.md` 与
`docs/acceptance/2026-12-20-full-model-visual-smoke.md`。

2026-12-20 新增的 `smoke:voice` 在真实生产 Electron 中完成了五套音色的
GPT-SoVITS 合成、renderer 播放、WAV 经 IPC 回送和 Faster Whisper
`large-v3-turbo` 转录。五个场景均确认独立 TTS/STT 监听 PID 在停用或关闭后
退出，临时目录无遗留；详细字节数、转录和边界见
`docs/acceptance/2026-12-20-real-voice.md`。该验收没有经过真实麦克风或
`MediaRecorder`，不能替代麦克风授权、噪声环境和长时间稳定性。

2026-12-22 新增的 `smoke:voice:soak` 复用 engine 链路，在同一隔离 Electron
中按 `--rounds` 顺序执行多轮独立请求，可用 `--sample-interval-ms` 采样
Electron 根进程及直接子进程、托管 TTS/STT 的工作集、私有内存和可映射的
`nvidia-smi` 计算显存。默认 12 轮、每 2 秒采样；本轮未设置泄漏阈值，GPU
无法映射 PID 时报告 `n/a`。已完成的 12 轮默认与 30 轮扩展若叶睦结果见
`docs/acceptance/2026-12-22-voice-soak.md`；30 轮运行 30/30 转录通过、
96 次采样、耗时 358996 ms，私有内存差值 `+110.2 MiB` 且未做趋势/泄漏
判定，不等于长时间或真人/多设备/噪声验收。

2026-12-30 PR #8 合并最新 `main` 后在当前生产构建复验默认 12 轮：12/12 轮
转录、34 次采样、私有内存差值 `-48.4 MiB`、耗时 196230 ms，TTS/STT PID
均退出；单轮 `smoke:voice` 回归通过，当前 `npm run check` 为 50 个文件、
368/368 项。单次负差值不构成无泄漏或长稳结论。

2026-12-20 新增的 `smoke:microphone` 进一步在隔离生产 Electron 中通过页面
合成事件驱动现有麦克风按钮，实际执行真实权限处理器和
`getUserMedia({audio:true})`、48 kHz 单声道采集、`MediaRecorder` Opus、
IPC 和 Faster Whisper。声源为同一 `GPTSoVITSProvider` 生成、由独立系统播放器
从默认扬声器输出的固定句；最近一次若叶睦运行得到完整转录，轨道和 TTS/STT
PID 均释放，详细结果与 AEC 诊断见
`docs/acceptance/2026-12-20-real-microphone.md`。它仍是页面合成输入、合成
声源和单机默认设备，不是物理按键、真人、噪声/多设备或长稳验收。

同日还以一次性隔离 PowerShell/Win32 脚本完成系统级指针验收：生产 Electron
由 `SetCursorPos`/`mouse_event` 经 Windows 系统命中打开面板、拖动、缩放和
关闭，验证 `WS_EX_TRANSPARENT` 样式切换、过程外拦截、释放后恢复、后台
WinForms 窗口实际收到 click-through 点击，以及输出窗口矩形始终
`0,0,1708,1020`。CDP 只读取 DOM/状态，不发送输入；该证据不是人类手持硬件
鼠标或触控验收，详见 `docs/acceptance/2026-12-20-system-pointer-input.md`。

真实故障注入通过 `fault:electron` 运行，普通环境和 `CI=true` 各通过一次：

```text
Electron fault injection passed:
- 混合所有权启动恢复通过：037_casual-2023，历史隔离为 memory.json.other-character-*
- 聊天取消通过：SSE 连接中止、仅一个 cancelled 终态、清空后新回合可继续
- 写屏障成功路径通过：真实临时写入期间完成被丢弃，只发 cancelled，后续使用已提交配置
- 写屏障失败路径通过：真实 rename 失败后缓冲 complete 放行，回合保留且未提交配置不生效
- 语音代际通过：旧 STT 结果丢弃、新结果送达、外部 TTS/STT 未被停用或退出误杀
- 真实 Python 子进程提前退出通过：TTS 约 2.1 秒、STT 约 2.0 秒内进入 error，未等待完整启动超时
- 真实 Python 启动终止通过：TTS 禁用约 4ms 进入 off，TTS/STT 约 10.02 秒超时进入 error，三者 PID 均已退出
- 真实 Python 运行中强制退出通过：TTS 停用约 5.02 秒进入 off、STT 应用退出约 5.09 秒，均确认 PID 已退出
- TTS 启停交错通过：旧探测未收敛时约 0.95 秒内启动新 PID；运行中服务禁用并立即重新启用约 2.07 秒完成替换，最终 off 且无错误事件
- 语音端口复用通过：托管服务崩溃后外部服务接管端口，TTS/STT 未误杀外部进程且未重复拉起
```

脚本为每个场景创建仓库外临时 `--user-data-dir`，使用本地 mock LLM/TTS/STT
服务。写屏障场景用 64 MiB 合法语音模型字段放大真实原子写入窗口，成功路径在
检测到临时文件后释放完成并验证旧回合被取消，失败路径把 `config.json` 替换为
目录触发真实 rename `EPERM` 并验证缓冲 complete 放行。托管进程场景复制本机
真实 Python 解释器，TTS 运行受控假 `api_v2.py` 后退出，STT 运行仓库真实
`scripts/asr_api.py` 并在 `torch` stub 导入时退出；另用无限挂起的受控脚本和
`torch` stub 验证启动中禁用、TTS/STT 启动超时后对应 PID 退出。启动终止场景
使用 10 秒启动/超时预算和 3 秒事件宽限，避免共享 Windows runner 的 Python
冷启动波动先耗尽测试预算；挂起脚本直接使用内建 `open()` 写 PID。STT 服务
启动阶段不受 5 秒转写阈值控制，服务就绪后才启动转写计时。它验证启动错配
恢复、连接中断、事件代际、外部服务存活、真实原子写屏障成功/失败、提前退出
和启动挂起终止；运行中服务场景还让受控真实 Python HTTP 服务忽略
`/control?command=exit`，确认 TTS 停用和 Electron 退出都在 5 秒等待后强制
终止 PID。TTS 启停交错场景修复并验证旧 `startPromise` 被新代际复用的并发
缺陷，并验证运行中服务停用后立即启用不会误等新启动而耗尽退出超时；端口复用
场景验证托管服务崩溃后外部 TTS/STT 接管相同端口时不会被停用或退出误杀，也
不会重新拉起托管进程。它未加载实际 GPT-SoVITS/Faster Whisper 依赖、权重或
GPU。

当前仍有以下验证边界：

- 原重启角色标题 P2 已修复，并通过墨提斯隔离生产重启和切回若叶睦的
  CDP/DOM 验收。
- 损坏 `relationships.json` 的早期 GPU `-1073741515` 曾阻断恢复提示确认；
  后续新隔离实例已经复验备份、提示、首次成功提交写回和再次加载全部通过，
  旧的“仍被阻断”结论已失效。
- CDP/DOM 验收不能替代 Win32 系统级鼠标命中或人类手持硬件穿透验收。
- OBS 窗口采集已复验通过；2026-12-20 的真实语音、麦克风、系统级指针和
  26 套模型逐套渲染验收各有独立记录，仍不能外推为真人、多设备/噪声、
  人类手持硬件、每条动作完整时长/逐帧画质或长稳验收。

## 用户数据隔离

真实用户数据路径：

```text
C:\Users\34328\AppData\Roaming\live2d-mutsumi-streaming
```

禁止在排查、验收、截图或测试中读取、打印、覆盖该目录里的配置和历史。

只设置临时 `%APPDATA%` 不足以隔离 Electron 的 Chromium/userData 状态。必须
使用 Electron 的 `--user-data-dir`。

生产构建后可用直接 Electron 参数验证：

```powershell
.\node_modules\.bin\electron.cmd . `
  --user-data-dir="D:\AGENT\live\.manual-userdata"
```

首次测试前确认该路径是空的或明确属于测试。不要把 `.manual-userdata`、
`.acceptance`、`relationships.json` 或其中的日志/历史/关系记忆提交到 Git。

2026-12-18 第一阶段已将 `.manual-userdata-*/` 加入 `.gitignore`，工作区中
五个现有隔离目录不再出现在 Git 状态中。ignore 只防误提交，不提供清理或
加密；优先仍把新隔离目录放到仓库外，不要读取或提交既有目录内容。

`memory.json` 当前保存为：

```json
{
  "version": 2,
  "characterId": "mutsumi",
  "entries": [
    {
      "role": "user",
      "content": "你好",
      "createdAt": 1,
      "turnId": "req-1"
    },
    {
      "role": "assistant",
      "content": "你好呀",
      "createdAt": 2,
      "turnId": "req-1"
    }
  ]
}
```

`turnId` 仅在磁盘内部保存，`load()` 返回 renderer 展示用的消息条目时会去掉
该字段；`loadTurns()` 只投影同一 `turnId` 配对的完整成功回合。失败或取消
留下的用户消息仍可展示，但不会进入重启后的 LLM 上下文。v1 文件和旧裸消息
数组在首次加载时迁移并绑定当前角色；若文件 `characterId` 与 `config.json`
当前角色不符，会改名为 `memory.json.other-character-<timestamp>` 并恢复空
历史；非法条目或结构进入 `memory.json.corrupt-<timestamp>` 备份路径。

隔离 `userData` 中除 `config.json`、`memory.json` 外，还会保存：

```text
relationships.json
```

`relationships.json` 保存五个角色各自的轻量关系记忆。有效文件为
`version: 1` 和 `characters` 根对象；单条角色记录无效时只重置该角色，其他角色
保留。JSON 根结构损坏时，主进程会把它改名为
`relationships.json.corrupt-<timestamp>`，然后恢复空记录，并在 renderer-ready
后显示恢复状态。

2026-12-02 的新隔离实例已确认恢复状态 UI、`.corrupt-*` 备份、后续成功聊天
写回有效文件和再次重启加载。恢复时先恢复内存空记录；新文件由首次成功提交
生成，不会在启动时立即写回。

清空聊天历史或切换角色时，不要手工删除或覆盖 `relationships.json` 来验证
聊天清空；关系记忆是独立持久化数据，预期继续保留。只有明确测试数据恢复时才
可以在隔离目录内构造损坏文件。

验证结束后应关闭应用，并确认：

- Electron 主进程已退出。
- GPT-SoVITS/Whisper Python 子进程已退出。
- 端口 `9880`、`9881` 没有残留监听。

## 模型资源

模型清单：

```text
src/renderer/public/models/manifest.json
```

当前 26 套：

- 若叶睦 4 套：`casual`、`event`、`school_summer`、`school_winter`。
- 千早爱音 17 套：`037_*`。
- 丰川祥子 5 套：`341_*`。

重新生成：

```powershell
npm run prepare:models
```

默认源目录：

```text
D:\codex\模型下载\live2d
```

可覆盖变量：

```powershell
$env:LIVE2D_SOURCE_ROOT = 'D:\path\to\live2d'
$env:LIVE2D_DEST_ROOT = 'src\renderer\public\models'
npm run prepare:models
```

模型准备脚本会：

1. 按 `338`、`037`、`341` 角色前缀收集服装目录。
2. 读取 `buildData.asset`。
3. 只注册实际存在的 `.moc`、贴图、物理、动作和表情文件。
4. 复制资源并生成 `model.json` 和 `manifest.json`。

大体积模型素材、训练音频和权重不属于本项目发布资源；发布前必须单独确认授权。

## GPT-SoVITS 和 Whisper

默认 TTS 服务：

```text
http://127.0.0.1:9880
```

默认 STT 服务：

```text
http://127.0.0.1:9881
```

GPT-SoVITS 目录默认值、训练音频目录、端点、Whisper 模型和超时字段保存在
`config.json`，目前不在右键面板中编辑。

语音目录至少应包含：

```text
<gptSovitsDir>\runtime\python.exe
<gptSovitsDir>\api_v2.py
<gptSovitsDir>\GPT_weights_v2Pro\*.ckpt
<gptSovitsDir>\SoVITS_weights_v2Pro\*.pth
<gptSovitsDir>\tools\asr\models\faster-whisper-large-v3-turbo\
```

参考音频目录和文件名由 `src/main/voice/voiceCatalog.ts` 定义。

`npm run smoke:voice -- --voice <VoiceId>` 可用上述真实依赖跑隔离闭环。
命令默认读取配置默认的 GPT-SoVITS/训练音频目录，也可显式传入：

```powershell
npm run smoke:voice -- `
  --gpt-sovits-dir D:\path\to\GPT-SoVITS `
  --training-audio-dir D:\path\to\training-audio `
  --voice 若叶睦 `
  --timeout-ms 600000
```

脚本在系统临时目录创建 `live2d-voice-smoke-*`，不读取真实用户目录。它用
固定长句走真实聊天完成→TTS→`voice:play`→`transcribeAudio()`→Faster
Whisper，要求转录包含锚词 `こんにちは`，并确认 TTS 停用后和 Electron 关闭后
的托管 PID 退出。只断言锚词是因为五套音色的真实识别完整度不同；墨提斯的
转录为 `こんにちは!`，黑祥后半句也有误识别。TTS 生成的 WAV 直接走
`transcribeAudio`，没有经过真实麦克风 `getUserMedia`/`MediaRecorder`。

真实默认设备声学链路使用同一脚本的麦克风模式：

```powershell
npm run smoke:microphone -- --voice 若叶睦
```

它同样接受 `--gpt-sovits-dir`、`--training-audio-dir`、`--voice` 和
`--timeout-ms`。脚本先在隔离 Electron 中启用真实 TTS，再直接调用同一
`GPTSoVITSProvider.synthesize()` 生成固定 WAV，由独立 Windows
`System.Media.SoundPlayer.PlaySync()` 从默认扬声器播放；页面内合成
`contextmenu` 和麦克风按钮 `PointerEvent` 触发现有 `ChatPanel` 的真实
`getUserMedia({audio:true})`、`MediaRecorder`、Blob IPC 和 Faster Whisper。
它断言录音不早于 `pointerup` 停止、Opus 分片非空且解码后非静音、轨道显式
停止、结果进入输入框、没有直接 WAV IPC，并确认 TTS/STT PID 退出。独立
播放器是为避免 Electron 自身播放被 Chromium 默认 AEC 抑制；`echoCancellation`、
`noiseSuppression`、`autoGainControl` 仍保持 `{audio:true}` 的生产默认值。
该测试依赖默认音频硬件，仍需真人、多设备、噪声与长时间验收。

同一隔离 engine 会话的多轮 soak 入口为：

```powershell
npm run smoke:voice:soak -- --voice 若叶睦
```

其默认参数为 `--rounds 12 --sample-interval-ms 2000`。`--rounds` 允许
`1..100`，采样间隔允许 `1000..60000` 毫秒；只支持 `--source engine`。
追加同名参数可覆盖 npm 脚本默认值；2026-12-22 以 `--rounds 30
--sample-interval-ms 2000 --timeout-ms 900000` 完成 30/30 轮复验，结果和
边界仍按中短时重复运行记录，不作数小时稳定性或泄漏通过结论。
每轮各自完成 mock LLM、真实 TTS 播放、WAV IPC 回送和 Faster Whisper 转录，
采样不改变单轮 `smoke:voice` 的默认输出。

## 配置和 API Key

LLM 配置可在右键面板的“AI”页签编辑：

- Base URL
- API Key
- 模型名
- Temperature
- 超时
- 历史消息数

API Key 使用 Electron `safeStorage` 加密后保存为 `apiKeyEncrypted`，并在
`apiKeyOrigin` 记录获准接收它的 endpoint origin。renderer 只能看到是否已
保存和解密错误，不接收明文。

- 同一 origin 下修改路径会保留密钥。
- 修改为不同 origin 且密钥留空会清除旧密文，设置页提示重新输入。
- 新输入的密钥加密并绑定新 origin。
- 旧配置缺少 `apiKeyOrigin` 时，加载迁移会把现有密文绑定到当时持久化的
  Base URL origin。
- `getApiKey()` 在解密前复核当前 Base URL origin；绑定不符时返回空字符串。

本地无鉴权的 OpenAI 兼容服务可以留空 API Key；Base URL 和模型名是必填项。
Base URL 为空时聊天不会发起网络请求，而会显示配置提示。

TTS/STT 相关字段目前需要直接编辑测试用户的 `config.json`。修改前确认是隔离
测试目录，不要操作真实 `%APPDATA%` 配置。

## 已知工程边界

- 没有自动安装器、自动更新和发布签名。
- 已有 `.github/workflows/check.yml`，会在 Windows runner 上执行
  `npm ci`、类型检查、模型引用、Python 语法、测试、构建、renderer bundle
  隐私检查、Electron 生产冒烟及真实故障注入。工作流使用
  `actions/checkout@v7`、`actions/setup-node@v7`、
  `actions/setup-python@v7` 的 Node.js 24 运行时；修复提交 `a2fea18` 的
  push run `50940612434` 与 PR run `50940617593` 均通过且无 action 运行时
  弃用提示。`fault-injection-electron.ts` 的 `waitForAsyncCondition` 和
  `waitForPidFile` 默认等待均为 30 秒，启动超时与 TTS 启停交错断言使用
  renderer 捕获事件时间；UI 事件 12 秒和 mock 请求 8 秒不变。PR #6 合并
  入 `main` `b8732ce`，合并后 run `50948359268` 通过。真实 Python 成功
  启动的 active force-exit 与端口复用故障注入场景，其
  `startupTimeoutMs`、`sttTimeoutMs` 和对应就绪事件等待也使用 30 秒测试
  预算；启动终止场景使用 10 秒启动/超时预算与 3 秒事件宽限，强制退出和
  启停交错业务阈值不变。本地完整门禁为 50 个文件、369/369 项。
- renderer 已有生产严格 CSP 和仅限本地调试的 Vite 开发策略；CSP 不替代
  Electron 导航、IPC、媒体权限或安装包安全边界。
- 没有 Git LFS 配置。
- 现有自动化覆盖最小 Electron 生产冒烟和 15 类真实故障注入；可选的
  `smoke:models` 已在隔离生产 Electron 中逐套验证 26 套模型加载、透明截图
  可见像素、运行时 motions/expressions 数量与首条动作；`smoke:models:full`
  已逐条验证 2534 条 motion 规格和 696 个 expression 的启动/应用状态与裁剪
  采样帧，但不证明每条动作完整时长、逐帧转场质量、主观画质、OBS 或长稳。
  `smoke:voice` 已在本机以真实依赖通过五套 TTS 权重和 Faster Whisper 模型，
  `smoke:microphone` 已在本机默认设备通过真实权限、Opus 录音和声学转写。
  Win32 系统级指针输入已通过一次隔离生产验收；真人、噪声/多设备/距离、
  长时间稳定性、人类手持硬件输入、完整 E2E、每条 motion 完整时长/完整
  转场逐帧画质和主观音质仍需后续专项测试或人工验收。
- `ElectronAudioSink` 按 WAV 时长计算播放等待时间；非法 WAV 回退固定 30 秒，
  超时会先发送 `voice:stop` 再拒绝等待。
