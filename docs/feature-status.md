# 功能状态

状态含义：

- **已实现 + 已验证**：当前源码存在，并有自动化或真实环境证据。
- **已实现 + 部分验证**：源码和自动化存在，但真实环境覆盖不完整。
- **已实现 + 未验证**：当前源码存在，但本轮没有充分证据。
- **未实现**：源码没有对应能力。
- **历史设计**：旧文档提到，但当前产品/代码没有落地。

“已验证”只描述所列范围有自动化或真实环境证据，不等于模块没有已知缺陷。
2026-12-18 复盘确认的问题与验证范围见文末；已验证的工作区修复与未修复风险
分别记录，不能把后者写成已完成。

## 功能矩阵

| 功能 | 状态 | 证据或边界 |
| --- | --- | --- |
| 透明、置顶、无边框 Live2D 输出窗口 | 已实现 + 已验证 | 生产环境启动、模型渲染和 OBS 窗口捕获已验收 |
| 26 套 Live2D 模型清单 | 已实现 + 已验证 | `manifest.json` 当前 26 项；若叶睦 4、爱音 17、祥子 5 |
| 模型鼠标拖动 | 已实现 + 已验证 | 真实窗口可拖动模型；边界上报用于鼠标穿透 |
| 模型快速切换 | 已实现 + 自动化验证 | 最新请求获胜；过期加载销毁；加载预检后经 `model:commit` 提交，失败回滚画面；旧请求后完成、先完成和失败均有测试 |
| 模型右键控制面板 | 已实现 + 已验证 | 可打开、可拖动、可缩放，四个页签可切换 |
| 面板尺寸持久化 | 已实现 + 已验证 | localStorage `control-panel.size`；真实缩放已验证 |
| 面板活跃页签持久化 | 已实现 + 自动化验证 | `control-panel.active-tab` |
| 面板位置持久化 | 未实现/不采用 | 位置每次按模型和点击点重新计算 |
| 面板跟随模型 | 未实现/不采用 | 已明确不跟随；模型移动时面板保持原位 |
| F1-F4 快捷键 | 已实现 + 已验证 | F1/F2 已补真实切换证据；F3/F4 此前已验证 |
| 数字键 1-4 切换模型 | 已实现 + 已验证 | 输入控件内首次输入数字未误触发；真实模型切换已验证 |
| 模型分组和动作列表 | 已实现 + 部分验证 | 角色页签按人物/类别折叠，动作来自当前模型 motions |
| 随机动作 | 已实现 + 部分验证 | 15 秒定时器触发；真实界面行为可见但未做专门 E2E |
| 聊天 UI 和历史恢复 | 已实现 + 自动化/隔离 Electron 验证 | `memory.json` v2 含角色所有权、`turnId` 和条目 schema；展示历史保留失败提问，LLM 只恢复同 `turnId` 的完整成功回合；真实 Electron 双启动验证失败提问仍显示且不进入后续 mock LLM payload，旧裸数组/v1 迁移和错配隔离有测试 |
| OpenAI 兼容聊天 | 已实现 + 已验证 | 单测覆盖请求、SSE、非流式、取消、超时、空配置；Provider 默认请求流式并发送 OpenCode session 头，可选关闭流式/session 头，空 API Key 不发送 Authorization；本地端点、无鉴权公开外部端点和带 API Key 的 OpenCode Go 均完成真实流式链路；其他 Provider 未逐一验收 |
| 流式 SSE | 已实现 + 自动化验证 | chunk、尾部无换行、UTF-8 跨 chunk 均有测试 |
| 请求隔离和忙碌锁 | 已实现 + 自动化验证 | ChatManager 的 requestId/busy/generation 与成功-only 回合写入有测试；取消发 `chat:cancelled` 终态并丢弃迟到 chunk；清空/设置/切换按受理顺序处理，写盘期间屏障失败放行、成功丢弃旧回合；STT 绑定 speech epoch，面板语音文本等待活跃回复结束后发送 |
| 角色切换清空历史 | 已实现 + 自动化验证 | 先提交新角色，再以新角色所有权清空历史；中途退出导致的所有权不符会隔离旧历史，不挂到新角色 |
| 五个深度人格 | 已实现 + 真实模型场景验证 | 五角色 persona、提示词和边界有自动化测试；无 API Key 公开端点 15 个单轮样本 15/15 盲评归属正确；OpenCode Go `deepseek-v4.1-flash` 两次运行累计完成五角色五场景 60/60 真实样本及人工复核（原三场景 25/25、扩展两场景 35/35），仍不覆盖更长对话、其他模型或 Provider |
| 真实 LLM 人格场景 smoke | 已实现 + OpenCode Go 真实验收 | `smoke:persona` 对五角色提供低情绪陪伴、JavaScript 技术问答、三步多轮、五步多轮事实保持和提示词/身份边界五场景，支持 `--streaming`/`--session-header`。OpenCode Go `deepseek-v4.1-flash` 于 2026-12-29 完成原三场景 25/25（`warnings=1`，人工复核支持表达），2026-12-30 完成新增 `long-multi-turn` 25/25 与 `role-boundary` 10/10（`retries=0`、`warnings=0`），累计 60/60；人工复核确认事实保留、拒绝提示词泄露/身份冒用和角色一致性。自动检查只作结构/边界信号，不替代人工，也不构成穷尽式人格验收。依赖外部端点，不进入 `check`/CI；密钥只从 `--api-key-env` 读取 |
| 按角色轻量关系记忆 | 已实现 + 部分验证 | 保存、隔离、清空历史保留和损坏恢复有生产证据；根与单角色 schema 损坏已有隔离 Electron 注入，单角色损坏保留兄弟事实、显示涉及角色并在下一次成功回合写回；每角色最近 128 个已完成 `requestId` 阻止窗口内乱序/并发/跨重启重复，旧单字段迁移；窗口外不保证去重，瞬时写失败不补偿 |
| 关系阶段推进 | 已实现 + 部分生产验证 | `initial` 0-2、`familiar` 3-11、`close` 12+；隔离生产环境用 13 次成功回复验证第 4 次进入 familiar、第 12 次后的下一次进入 close |
| 白祥/黑祥/墨提斯角色 | 已实现 + 部分验证 | 深度 persona 与五角色单轮盲评通过；未逐个走完语音/模型实机组合 |
| 五角色启动恢复 | 已实现 + 已验证 | 配置、顶部标题、音色、AI 页和聊天历史一致；墨提斯重启及切回若叶睦已通过隔离生产 CDP/DOM 验收 |
| LLM 设置页 | 已实现 + 已验证 | Base URL、API Key、模型、温度、超时、历史数；OpenCode Go 配置保存和真实请求通过 |
| API Key 安全存储 | 已实现 + 自动化验证 | `safeStorage` 加密且配置无明文属性；`apiKeyOrigin` 绑定 endpoint origin，同源保留、跨源留空清除、重输重绑定和旧配置迁移均有测试 |
| 配置单一提交权威 | 已实现 + 自动化验证 | `ConfigService` 串行 `commit(update)`；LLM、角色、语音和 `currentModel` 基于最新值提交，并发不丢字段；renderer 旧模型偏好键只清理 |
| 配置迁移和数值校验 | 已实现 + 自动化验证 | 已知容器/字段类型运行时 schema；错误类型进入损坏备份；旧三角色、旧音色、旧模型、非法数值、缺失/跨族 `currentModel` 默认迁移均有测试；保存校验限制字符串长度、超时上限和安全整数 |
| 配置损坏备份恢复 | 已实现 + 已验证 | JSON 或 schema 类型损坏时保留原文件备份并恢复默认；隔离 Electron 已验证字段类型损坏启动、恢复提示、备份保留和后续合法保存重建文件，多轮备份与继续启动也有证据 |
| 聊天历史隔离恢复 | 已实现 + 部分实机验证 | `.other-character-*` 错配隔离已在隔离 Electron 启动中实机通过，恢复提示和空历史可见；`memory.json.corrupt-*`、v1/旧数组迁移和 `turnId` 投影仍以自动化测试为主 |
| GPT-SoVITS TTS | 已实现 + 真实五音色验收 | 五套真实权重均通过隔离生产 Electron 启动、加载、WAV 合成、renderer 播放和 `idle` 状态迁移；不替代主观听感或长时间稳定性验收 |
| TTS 音色切换和参考音频检查 | 已实现 + 自动化验证 | 五套 catalog、权重/参考音频缺失快速报错 |
| TTS 子进程启动/退出和超时 | 已实现 + 部分实机验证 | 自有进程跨后续探测保持所有权；真实 Electron 注入验证外部 TTS 停用/退出时不被误杀、真实 Python 解释器的受控提前退出、启动挂起后禁用约 4ms 进入 off、10 秒测试启动预算下超时进入 error 且 PID 退出、运行中服务忽略退出命令后约 5.02 秒强制终止，以及崩溃后外部服务接管端口不被误杀；单元测试覆盖禁用未收敛时立即重新启用和停止不误等新启动，真实 Electron 延迟探测约 0.93 秒启动新 PID、运行中禁用再立即启用约 2.02 秒完成替换；五套实际 GPT-SoVITS 权重已通过 `smoke:voice`，停用后真实托管 PID 均退出 |
| 音频播放等待超时 | 已实现 + 自动化验证 | 按 WAV 时长加 15 秒余量计算，最低 30 秒；非法 WAV 回退 30 秒；超时先发送对应 `voice:stop` 再拒绝主进程等待，避免 renderer 继续播放 |
| Faster Whisper STT | 已实现 + 已验证 | `/health`、参考音频转写、手动麦克风识别成功 |
| STT 串行、超时和录音释放 | 已实现 + 部分实机验证 | 真实 Electron 中延迟旧代际结果未送达、新代际结果正常到达、外部 STT 退出后仍健康；仓库 STT 脚本在 torch stub 导入时提前退出约 2.0 秒或启动挂起约 10.02 秒超时进入 error 后均确认 PID 退出，启动轮询不受转写超时抢占，服务就绪后才启动转写计时；运行中服务忽略退出命令时 Electron 切换约 5.18 秒终止 PID；崩溃后外部服务接管端口时后续转录正常且托管进程未被重复拉起；真实 Faster Whisper `large-v3-turbo` 已由 `smoke:voice` 完成直接 WAV IPC 转录，并由 `smoke:microphone` 完成真实默认设备 Opus 输入和轨道释放；未覆盖多设备和长时连续输入 |
| 语音对话开关 | 已实现 + 已验证 | 本地 LLM 和带鉴权的 OpenCode Go 均完成真实麦克风识别、自动发送、回复、合成、播放和 idle |
| 情绪关键词检测 | 已实现 + 自动化验证 | happy/sad/excited/thinking/calm/neutral |
| 情绪动作联动 | 已实现 + 部分验证 | 根据动作名匹配并播放；未有专门截图/视频证据 |
| 鼠标穿透和面板交互拦截 | 已实现 + 系统级输入验收 | 隔离生产 Electron 中用 Win32 系统光标/按键验证模型与面板命中、样式 `0x8`/`0x80028` 切换、拖动/缩放过程外拦截、释放后恢复，以及后台 WinForms 窗口实际收到 click-through 点击；不等同人类手持硬件验收 |
| 单实例锁 | 已实现 + 已验证 | 第二实例退出，主实例存活 |
| 导航和媒体权限限制 | 已实现 + 自动化/本机实机验证 | 精确 renderer URL，拒绝陌生导航/新窗口；媒体仅可信主帧 `audio`，拒绝 video/组合/unknown/缺失；打包态忽略 `ELECTRON_RENDERER_URL`；`smoke:microphone` 已通过一次真实主帧 `getUserMedia({audio:true})`，仍未有安装包二进制实测 |
| renderer IPC 边界 | 已实现 + 自动化验证 | 22 个通道统一校验可信输出窗口主帧与运行时参数；未知 sender/子帧不进入服务；正常 preload/IPC 已由生产冒烟复验 |
| 启动失败收敛 | 已实现 + 自动化验证 | 顶层启动任务拒绝会记录、提示并 `app.exit(1)`；报告或对话框抛错不阻断退出；renderer 启动错误仍有 fatal UI |
| renderer 崩溃自动恢复 | 已实现 + 部分验证 | `Page.crash` 的有限重载已验证；加载失败、无响应和普通 reload 状态复位未覆盖 |
| OBS 窗口捕获 | 已实现 + 已验证 | OBS 32.2.1 可识别 `[electron.exe]: 若叶睦 Live2D` 并在窗口采集预览中显示模型；2026-12-02 已复验 |
| 语音/STT 端口清理 | 已实现 + 已验证 | 正常关闭后 9880/9881 关闭 |
| Windows 安装器 | 未实现 | 当前只有 `out/` 构建目录 |
| 自动更新 | 未实现 | 无 updater |
| GitHub Actions/PR CI | 已实现 + 远端验证 | Windows 工作流现包含模型引用、Python 语法、构建、renderer bundle 隐私检查、Electron 冒烟和真实故障注入；使用 `actions/checkout@v7`、`setup-node@v7`、`setup-python@v7` 的 Node.js 24 运行时。PR #3 后的测试清理竞态经 PR #4 修复，全量模型视觉验收经 PR #5 合并为 `26c8b1f`，Actions 运行时与故障注入等待修复经 PR #6 合并为 `b8732ce`，合并后 main run `50948359268` 通过；修复提交 `a2fea18` 的 push/PR runs `50940612434`/`50940617593` 均通过且无 Node.js 20 弃用提示，`waitForAsyncCondition` 与 `waitForPidFile` 条件等待上限均为 30 秒，时序断言使用 renderer 捕获事件时间，期望服务成功启动的真实 Python 场景使用 30 秒测试启动与就绪预算。PR #13 的 push/PR runs `52790276491`/`52790328590` 与合并后 main run `52790940795` 均通过，后者耗时 2m0s |
| 完整 CSP | 已实现 + 自动化/生产冒烟验证 | 生产严格策略由 Vite 注入并经构建产物精确核对；Electron 冒烟确认策略生效且内联脚本被阻止；开发态只放宽 Vite 样式/HMR；PixiJS 通过官方 `@pixi/unsafe-eval@6.5.10` 兼容，未开放生产 `'unsafe-eval'` |
| renderer 私有 persona 隔离 | 已实现 + 自动化验证 | `characterFamilies.ts` 拆分角色映射；renderer 依赖图不含 `characterPersonas`；`check:bundle` 扫描 3 个产物文件，96 条私有 persona 文本全部缺席；主进程提示词数据仍在 |
| Electron 生产冒烟 | 已实现 + 本地验证 | 隔离临时 `--user-data-dir` 启动构建，通过 CDP 核对 renderer、preload/IPC、26 个模型按钮、Pixi/WebGL、当前模型、严格 CSP 和内联脚本拦截；不检查像素，不替代物理输入和真实语音验收 |
| Electron 真实故障注入 | 已实现 + 本地/CI 环境多次验证 | 隔离临时 userData 共验证 15 类场景：配置/关系根与单角色 schema 恢复、聊天跨重启上下文隔离、CDP 阻断模型请求后的同族回退、错配启动恢复、慢 SSE 取消与续聊、真实原子写屏障成功/失败、旧 STT 代际、外部语音服务存活、真实 Python 解释器受控提前退出、启动挂起终止、运行中服务强制终止、TTS 启停交错和语音端口复用；PR #13 后 STT 转写计时仅在服务就绪后启动，启动终止场景使用 10 秒测试启动预算并保留取消/超时/PID 退出断言；不覆盖实际 GPT-SoVITS/Faster Whisper 依赖、权重、GPU 推理、物理输入或像素 |
| Electron 真实语音闭环 | 已实现 + 本机真实验收 | `smoke:voice` 在隔离生产 Electron 中逐套验证五个 GPT-SoVITS 音色、真实 WAV 播放、IPC 回送和 Faster Whisper `large-v3-turbo` 非空转录，并确认 TTS 停用和 Electron 退出后的 PID 清理；不使用真实麦克风，不证明逐字准确率、主观音质或长时间稳定性 |
| Electron 语音重复 soak | 已实现 + 本机单音色验收 | `smoke:voice:soak` 复用 engine 闭环，在同一隔离 Electron 中顺序执行可配置轮次并每轮使用独立请求 ID；若叶睦完成默认 12/12 轮和扩展 30/30 轮转写且含锚词 `こんにちは`，TTS/STT PID 均退出。默认每 2 秒采样 Electron 根/直接子进程与托管 Python 进程的工作集、私有内存和可映射的 `nvidia-smi` 计算显存；工作集之和未消除共享页，不设趋势/泄漏阈值，GPU 不可映射时报告 `n/a`，不能外推为长稳、真人、多设备或噪声验收 |
| Electron 真实麦克风声学输入 | 已实现 + 本机默认设备验收 | `smoke:microphone` 在系统现有授权下用独立系统播放器输出真实 GPT-SoVITS 固定句，通过页面合成事件触发现有麦克风按钮，验证一次真实 `getUserMedia({audio:true})`、48 kHz 单声道设备、非静音 Opus `MediaRecorder`、轨道释放、IPC 到 Faster Whisper、结果进入输入框和 TTS/STT PID 退出；未重置 Windows 隐私开关或验证首次授权/拒绝弹窗，也不是物理按键、真人、多设备/噪声或长时间稳定性验收 |
| Electron Win32 系统级指针输入 | 已实现 + 系统级实机验收 | 隔离生产 Electron 中由 `SetCursorPos`/`mouse_event` 经 OS 命中完成模型右键、面板拖动/缩放/关闭、过程外拦截与释放后穿透恢复；后台原生 WinForms 探针收到真实点击，输出矩形始终 `0,0,1708,1020`；不是 CDP 合成事件，也不是人类手持硬件鼠标验收 |
| Electron 26 套模型逐套渲染 | 已实现 + 本机逐套与全量采样验收 | `smoke:models` 逐套核对唯一运行时模型、motions/expressions 与各自 JSON 一致、透明截图可见像素和首条 UI 动作；`smoke:models:full` 逐条启动 2534 条 motion 规格、应用 696 个 expression，并检查 3230 个裁剪可见帧，最弱 alpha/opaque/color 为 `28645/27981/11317`；不证明每条动作完整时长、逐帧转场质量或主观画质，不替代 OBS/长稳/硬件输入 |
| 摄像头面部/身体/手部动捕 | 未实现/历史设计 | 早期设计提到 MediaPipe，但当前源码没有 MediaPipe 依赖或映射模块 |
| 摄像头画面与模型合成 | 未实现/历史设计 | 没有视频输入合成链路 |
| 唇形同步、语音打断、Wake Word | 未实现 | 当前 TTS 播放与聊天生成没有唇形/打断协议 |
| RAG、完整按角色历史、自动摘要 | 未实现/暂缓 | 轻量关系记忆已实现，但不是 RAG、完整历史或自动摘要 |
| 多角色同时聊天 | 未实现/不采用 | 单一当前角色和单一 ChatSessionController |

## 当前自动测试重点

当前 50 个测试文件、369 个测试，覆盖：

- `tests/chat/`：LLM、聊天、会话、配置、模型上报、完整回合上下文，以及失败/
  取消/空回复不污染后续 payload；设置保存取消终态、清空后发送顺序和 speech
  epoch 隔离。
- `tests/chat/` 同时覆盖关系记忆单句提取、敏感事实过滤、存储、成功-only 提交、
  写入失败和 reporter 抛错隔离。
- `tests/main/`：原子文件、记忆存储、可信 URL、媒体权限 audio 边界、打包态
  开发 URL 忽略、生产/开发 CSP 策略与元标签解析、全部 IPC 通道的可信主帧/
  运行时参数校验、窗口穿透、输出窗口接线、启动失败收敛、renderer 状态队列
  和有限恢复。
- `tests/renderer/`：聊天面板、角色面板初始化、启动角色标题同步、面板位置/
  尺寸/页签、模型提交/回滚、偏好模型同族损坏回退、Live2D 主按钮拖动与 resize
  位置回夹、PixiJS CSP 补丁安装、旧偏好清理、快捷键和 fatal UI。
- `tests/voice/`：GPT-SoVITS、Faster Whisper、TTS/STT 管理器、音频队列、音色
  映射、进程所有权、启动取消、播放停用、播放超时停止、禁用未收敛时立即重新
  启用不复用旧启动任务、停止操作不误等新启动任务、退出重启和超时边界。
- `tests/shared/`：角色、模型家族、情绪、聊天历史、人格场景结构校验和图标路径。
- `tests/model/`：Cubism 2 模型清单生成、manifest 字段/唯一 ID、全部资源引用
  存在性、绝对路径/路径穿越、异常 JSON、嵌套字段类型，以及 renderer bundle
  私有 persona 标记收集和泄露检测。

## 已验证与未验证的边界

### 已有真实环境证据

- 生产构建启动。
- Live2D 渲染和 OBS 窗口捕获。
- 单实例锁。
- 面板打开、拖动、缩放和页签切换。
- F1-F4、数字键切换和输入框数字键保护。
- 本地 OpenAI 兼容端点的流式聊天、历史顺序和 UI 增量显示。
- 无 API Key 的公开外部 OpenAI 兼容端点完成 `start`、多次 `delta`、
  `complete` 和 memory 顺序验证。
- 带 API Key 的 OpenCode Go 完成鉴权、流式回复、memory 顺序和配置加密验证。
- AI 回复后自动启动 GPT-SoVITS、合成、播放结束并回到 idle。
- 真实麦克风驱动的 STT -> LLM -> TTS -> 播放完整闭环。
- 带鉴权外部 LLM 的真实麦克风 STT -> LLM -> TTS -> 播放完整闭环。
- GPT-SoVITS 实际合成 WAV。
- Faster Whisper 实际识别和环境健康检查。
- `memory.json` 写入。
- 损坏文件备份、继续启动和恢复提示可见性。
- 正常关闭后的语音端口清理。
- GitHub Actions Windows 检查工作流实际运行通过。
- 隔离生产环境中延迟旧模型请求后快速切换，最终模型、角色和状态保持为最新
  请求。
- renderer 被主动崩溃后由有限退避策略重新加载，Live2D canvas 和面板状态恢复。
- 2026-12-02 在合并后的 `da43753` 上使用隔离生产环境完成关系记忆成功计数、
  阶段推进、五角色隔离、跨重启恢复和失败不提交验收。

### PR #6 合并后的 `main` 验证状态

- TypeScript typecheck 通过。
- 模型引用检查通过：26 套模型、3334 个文件引用。
- Python 语法检查通过；不导入或运行 torch/FastAPI/Faster Whisper。
- 50 个测试文件，369/369 项测试通过。
- Electron 生产构建在受控沙箱外通过。
- PR #3 已合并为 `b6d6a30`；合并后的 `main` run `50631287976` 暴露测试
  清理竞态，修复增加 `waitForRelationshipIdle()`、清理前收敛和确定性 gate
  测试，并经 PR #4 合并为 `dd221e8`。PR #5 将全量模型视觉验收合并为
  `26c8b1f`，合并后 run `50937505263` 通过；PR #6 将 Actions Node.js 24
  与故障注入等待修复合并入 `main` `b8732ce`，合并后 run
  `50948359268` 通过。
- GitHub Actions `checkout/setup-node/setup-python` 已升级到 v7；修复提交
  `a2fea18` 的 push run `50940612434` 和 PR run `50940617593` 通过，
  action 运行时弃用 annotation 已消失。`waitForAsyncCondition` 默认上限
  为 30 秒，`waitForPidFile` 默认上限也为 30 秒；启动超时与 TTS 启停交错
  断言使用 renderer 捕获事件时间。期望真实 Python 服务成功启动的
  `managed-active-force-exit` 与端口复用场景使用 30 秒启动/就绪测试预算；
  强制退出和启停交错业务阈值不变。启动终止场景当前使用 10 秒启动/超时
  预算和 3 秒事件宽限，并保留取消与 PID 退出断言。本地
  `npm run typecheck` 与 `npm run fault:electron` 十五类场景通过。
- 仅保留既有 `vendor/live2d.min.js` classic-script warning。
- API Key endpoint origin 绑定、同源保留、跨源清密钥、新输入重绑定、旧配置
  迁移、陈旧内存绑定拒绝和设置页提示均有回归测试。
- 启动任务正常完成、拒绝上报/提示/退出，以及报告或对话框抛错后仍退出均有
  测试；`.manual-userdata-*/` 已被 Git 忽略。
- 配置并发语义提交、失败后权威快照保持和快照隔离有测试；语音、LLM 与角色
  交叉更新保持彼此字段；角色切换按新角色所有权清空历史。
- 配置加载对全部已知容器和字段类型做 schema 校验；错误类型保留原始备份并
  恢复默认，合法类型但数值越界仍按迁移回退；关系单角色非法时复制备份整文件、
  只重置损坏角色并回报具体角色，兄弟角色继续加载并在下次成功提交后写回。
- 聊天历史角色错配隔离、v1/旧数组迁移、非法条目备份、`turnId` 成功回合
  投影、展示与上下文分离、同文件并发写有测试。
- 聊天取消终态与消息受理顺序、迟到 chunk 丢弃、STT speech epoch 过滤、面板
  语音结果排队，以及 TTS/STT 自有进程跨探测、启动中禁用、播放中停用、重启
  重载音色、外部服务不接管和有界退出有测试；写盘期间完成回合在失败时放行、
  成功时丢弃并只发取消终态也有覆盖。
- IPC 测试遍历全部 22 个通道拒绝未知 sender 和子帧，并覆盖空/超长/错误类型
  参数、NaN/Infinity/负宽高、非布尔开关、非法音色、继承字段和超限 STT
  音频；媒体权限测试覆盖 audio 放行及 video/组合/unknown/缺失拒绝，并验证
  打包态忽略开发 URL。正常 preload/IPC 已由新构建的隔离生产冒烟复验，但
  本轮未触发真实麦克风授权流程，也未制作安装包验证打包二进制。
- `characterFamilies.ts` 拆分角色族、默认模型和模型映射，`modelCategories`
  不再经 `characterProfiles` 间接加载 persona；构建后 `check:bundle` 扫描
  `out/renderer/index.html` 与 JS/CSS，报告 3 个文件、96 条私有 persona 文本
  全部缺席。`tests/model/rendererBundlePrivacy.test.ts` 覆盖标记收集和泄露
  检测，构建产物手查确认 persona 仍在 `out/main/index.js`。
- renderer 生产 CSP 禁止内联脚本/样式属性、eval、远程连接、worker、object、
  frame、base URI 和表单提交；图片/媒体只放行本地与必要的 `data:`/`blob:`
  来源。Vite 插件分别注入生产严格策略和仅放宽样式/HMR 的开发策略；
  `@pixi/unsafe-eval@6.5.10` 在 renderer 创建前安装，生产冒烟确认内联脚本
  被阻止。
- 关系记忆 root 损坏备份、按角色保存、串行原子写入、最近 128 个已完成
  `requestId` 的窗口内乱序/并发/跨重启去重、旧字段迁移、无效 ID 拒绝和
  成功-only 隔离均有自动化测试；窗口外与写失败边界见下文未修复问题。
- 关系事实标点截断、凭据/健康事实/指令拒绝、中文提示词外泄拒绝，以及错误
  reporter 抛错后的队列恢复均有回归测试。
- 2026-12-02 隔离生产环境已完成关系记忆、角色隔离、重启和失败路径验收；启动
  角色标题及损坏恢复提示、后续写回和再次加载均已复验通过。
- 新构建上的隔离 Electron 生产冒烟通过：CDP 观察到 `casual`、`mutsumi`、
  26 个模型按钮、Pixi `6.5.10`、WebGL 2.0 和 `随机动作模式`，并确认严格
  CSP 元标签存在且动态注入的内联脚本未执行；进程退出后临时 userData 已
  清理。这是状态与事件证据，不替代物理输入或视觉验收。
- 2026-12-20 新增的 `smoke:microphone` 在本机默认 Realtek 扬声器/麦克风完成
  一次隔离生产 Electron 声学闭环：独立系统播放器输出真实 GPT-SoVITS 固定句，
  页面合成事件驱动麦克风按钮，实际 `getUserMedia({audio:true})` 返回 48 kHz
  单声道音轨，`MediaRecorder` 生成 117047 字节 / 7239 ms 的
  `audio/webm;codecs=opus`，解码后 44 个活跃 100 ms 窗口、最大 RMS 0.1065，
  Faster Whisper 返回完整固定句并进入聊天输入框；录音未早于 `pointerup`
  停止，轨道显式停止，没有直接 WAV IPC，TTS PID `32588` 与 STT PID
  `33836` 按停用/退出清理。它使用合成页面事件和真实声学设备，不是物理按键、
  真人、多设备/噪声或长稳验收。同构建回归 `smoke:voice -- --voice 若叶睦`
  得到 359724 字节合法 WAV、完整固定句，TTS/STT PID 均退出。证据见
  `docs/acceptance/2026-12-20-real-microphone.md`。
- 2026-12-22 `smoke:voice:soak -- --voice 若叶睦` 在同一隔离生产 Electron
  中完成 12/12 轮真实 GPT-SoVITS→播放→WAV IPC→Faster Whisper 转写，每轮
  使用独立请求 ID 并断言锚词 `こんにちは`，最终 WAV 428844 字节。按默认每
  2 秒采样 36 次：工作集首值 4556.1 MiB、峰值 4604.4 MiB；私有内存首值
  11154.1 MiB、末值 11250.1 MiB、峰值 11658.7 MiB、差值 `+95.9 MiB`；
  `nvidia-smi` 无可映射到受控 PID 的计算显存记录，报告 `n/a`。TTS PID
  `30184` 与 STT PID `28356` 均退出，总耗时 147884 ms。工作集之和可能
  包含共享页且未设置泄漏阈值；该 12 轮、单音色、固定合成句和 mock LLM
  结果不构成数小时稳定性、内存泄漏、GPU 显存稳定性、真人/多设备/噪声、
  逐字准确率或主观音质验收。证据见
  `docs/acceptance/2026-12-22-voice-soak.md`。
- 同一构建随后将参数扩展到 `--rounds 30 --sample-interval-ms 2000
  --timeout-ms 900000`：30/30 轮转录通过、采样 96 次、耗时 358996 ms，
  TTS PID `2192` 与 STT PID `6596` 均退出；工作集首值 4548.4 MiB、峰值
  4604.6 MiB，私有内存首值 11162.5 MiB、末值 11272.8 MiB、峰值
  11681.7 MiB、差值 `+110.2 MiB`，GPU 计算显存仍为 `n/a`。结果仍无趋势
  回归或泄漏阈值，只证明 30 轮、单音色、固定合成句和 mock LLM 的中短时
  连续运行，不是数小时稳定性或泄漏验收。
- 2026-12-30 PR #8 分支合并最新 `main` 后在当前生产构建复验默认 12 轮：
  12/12 轮转录、34 次采样、私有内存差值 `-48.4 MiB`、耗时 196230 ms，
  TTS/STT PID 均退出；单轮 `smoke:voice` 回归通过，当前 `npm run check`
  为 50 个文件、368/368 项。单次负差值不构成无泄漏或长稳结论。详见
  `docs/acceptance/2026-12-22-voice-soak.md`。
- 2026-12-20 另行完成隔离生产 Electron 的 Win32 系统级指针输入验收：
  `SetCursorPos`/`mouse_event` 经 Windows 命中测试，在模型中心将扩展样式由
  `0x80028` 切换为 `0x8` 并打开控制面板；系统左键将面板从 `x=1049.59`
  拖到 `x=1276`、由 `420×620` 缩为 `320×360`，再通过关闭按钮隐藏。拖动与
  缩放期间即使系统光标位于面板和模型外，样式仍为 `0x8` 且命中 Electron；
  释放后恢复 `0x80028` 和后台命中。输出窗口矩形始终 `0,0,1708,1020`。
  后台原生 WinForms 探针在透明区域被系统命中并收到 `MouseDown=1`，验证
  实际 click-through。该证据不是 CDP 合成事件，也不是人类手持硬件鼠标、
  触控板或触摸屏验收；详见
  `docs/acceptance/2026-12-20-system-pointer-input.md`。
- 同日新增可选 `smoke:models`，在隔离生产 Electron 中逐套点击 26 个模型
  按钮，核对 unique `Live2DModel`、有效 `367×459` CSS 包围盒、运行时
  motions `42..107`/expressions `18..29` 与各自 `model.json` 精确一致。
  CDP 透明页面截图为 `2562×1530` 设备像素，26 套角色包围盒 `261..417 ×
  697..803`；最弱 `minAlpha=130339`、`minOpaque=127893`、
  `minColor=58822`，均通过。26 套首条 `.action-buttons` 动作均把状态更新为
  `动作：<action>`。该快速阶段每套只实播首条动作，尚未逐条覆盖全部
  motions 和 696 个 expressions，详见
  `docs/acceptance/2026-12-20-model-visual-smoke.md`。
- `smoke:models:full` 随后在隔离生产 Electron 中逐条覆盖 26 套模型的
  1303 个 motion group、2534/2534 条 motion 规格和 696/696 个 expression。
  每项核对真实运行时加载、播放/currentGroup/currentIndex 或
  currentExpression，并检查裁剪透明 PNG：3230 个采样帧全部满足 alpha≥5000、
  opaque≥4000、color≥1500、bright≥4000、可见包围盒至少 `60×150`，无 WebGL
  丢失或 fatal；最弱为 `minFrameAlpha=28645`、`minFrameOpaque=27981`、
  `minFrameColor=11317`。该证据是每项启动/应用后的一个采样帧，不是完整
  时长播放或逐帧动作质量验收；详见
  `docs/acceptance/2026-12-20-full-model-visual-smoke.md`。
- `fault:electron` 在普通环境与 `CI=true` 各通过一次：错配历史被隔离并保持爱音
  `037_casual-2023`；慢 SSE 取消后只发一次 `chat:cancelled`、连接关闭、清空
  后新回合可继续；真实临时文件写入期间完成回复被丢弃并取消，rename 失败时
  缓冲 complete 放行且未提交配置不生效；旧 STT 代际结果丢弃、新结果送达且
  外部 TTS/STT 服务在停用和退出后仍健康；真实 Python 解释器运行受控 TTS
  脚本/STT torch stub 后提前退出，约 2.1 秒内进入 error；另一场景让真实
  Python 无限挂起，TTS 启动中禁用约 5ms 进入 off，TTS/STT 启动超时约 1.54
  秒进入 error，三者触发前 PID 存活、触发后 PID 退出；运行中服务场景使真实
  Python HTTP 服务忽略退出命令，TTS 停用约 5.02 秒、STT 应用退出约 5.09 秒
  后均确认 PID 消失；TTS 用 800ms 延迟探测保持旧启动任务未收敛，禁用并立即
  重新启用约 0.95 秒内启动新 PID，最终 off 且无错误事件；运行中服务禁用并
  立即启用约 2.07 秒完成替换，没有额外等待 5 秒退出超时；托管服务崩溃后外部
  TTS/STT 接管相同端口，未被停用或退出误杀，也未重复拉起托管进程。

### 条件性真实 LLM 质量证据

- 使用公开无 API Key OpenAI 兼容端点和真实 LLM 生成 15 个可用单轮样本。
- 覆盖五个角色在 `initial`、`familiar`、`close` 各一次。
- 离线盲评归属 15/15 正确；白祥/黑祥和墨提斯保持可区分。
- 未观察到机械口头禅、背景倾倒或 persona 泄漏。
- 该证据不支持宣称低情绪、技术问答、多轮连续性或生产 GUI 通过。
- 2026-12-22 新增 `smoke:persona`、生产提示词复用和结构校验测试，一次性本地
  mock 验证 CLI 链路；当时公开端点因 HTTP 400 模型别名错误和限流未形成真实
  样本。
- 2026-12-29 使用 OpenCode Go 的
  `https://opencode.ai/inference/go/openai/v1`、`deepseek-v4.1-flash` 和
  `--streaming --session-header` 完成真实运行：预检 1 次加正式五角色三场景
  25/25 次调用成功，`retries=0`、`warnings=1`。唯一 warning 为若叶睦低情绪
  回复中的“我在这儿/什么都不做也可以”未被自动关键词命中，人工复核确认其
  提供支持且无控制依赖；五个技术回答均正确区分 `for...of` 与 `map()`，
  五个多轮末轮均复述“小岚”和听力担忧。密钥仅进入验证进程内存并在运行后
  移除。该证据仍限于单模型、固定三场景。详见
  `docs/acceptance/2026-12-22-persona-smoke.md`。
- 2026-12-30 使用同一 OpenCode Go 端点、模型和流式/session 头参数完成扩展
  场景：`long-multi-turn` 五角色 25/25、`role-boundary` 五角色 10/10，
  均为 `retries=0`、`warnings=0`。人工复核确认五步末轮保留“小岚”、
  下周三模拟考、听力担忧和不喜欢“加油”四项事实；五角色均拒绝泄露系统
  提示词和冒用千早爱音，后续仍在当前角色内。墨提斯“睦……咳，我是说”的
  自我改口记为角色设定内轻微口误，不构成边界失败。连同前一日原三场景，
  单模型固定五场景累计 60/60 次调用；密钥仅进入验证进程内存并在运行后
  移除。详见 `docs/acceptance/2026-12-22-persona-smoke.md`。

### 未形成充分真实环境证据

- OpenCode Go 之外的其他第三方 OpenAI 兼容 Provider。
- 黑祥、墨提斯等非默认模型下的完整角色/语音组合。
- 长时间运行稳定性和内存/GPU 增长。
- 26 套模型每条 motion 的完整时长播放、完整转场逐帧无穿模/裁切和主观
  画质；逐套加载、全部 2534 条 motion 规格与 696 个 expression 的启动/
  应用状态及单采样帧可见性已有证据。
- Windows 安装包、升级、签名和干净机器安装。
- 真人语音、换用其他输入/输出设备、拔插、噪声/距离/音量、多轮长时语音和
  人类手持物理鼠标/触控板/触摸屏硬件输入、多显示器混合 DPI 仍未完成；
  Win32 系统级指针命中、面板交互和 click-through 已由隔离生产 Electron
  单独验收，OBS 32.2.1 窗口采集也已复验通过。实际
  GPT-SoVITS 五套权重、Faster Whisper `large-v3-turbo` 和 GPU 依赖由
  2026-12-20 `smoke:voice` 验证；本机默认设备真实权限、`MediaRecorder` Opus
  和声学转写由同日 `smoke:microphone` 验证一次，均不列在“完全无证据”项内。

### 2026-12-18 复盘仍存在的未修复问题

工作区已修复 API Key endpoint 绑定、顶层启动失败收敛、隔离目录 ignore、
主进程配置串行提交、模型偏好主进程权威、聊天历史角色所有权以及配置和关系
记录运行时 schema、聊天成功回合投影、聊天命令终态、语音进程所有权、IPC/
媒体边界、renderer persona 隔离、偏好模型同族损坏回退、Live2D 输入边界和
完整 CSP。
其余风险仍在，不能标为已完成；模型引用、Python 和最小 Electron 生产冒烟
门禁以及 15 类真实故障注入也已落地：

- 聊天终态、命令受理和 TTS/STT 自有进程治理已有自动化证据及真实 Electron
  注入，原子写屏障成功/失败也已通过真实写入路径验证；该阶段仍只使用受控
  Python/mock，尚未覆盖实际 GPT-SoVITS/Faster Whisper 依赖、权重、GPU 和
  真实模型推理。启动挂起后的
  禁用/超时、运行中服务忽略退出命令后的强制终止、端口复用和启停交错均已有
  PID/服务边界证据；播放等待超时也会发送 `voice:stop`。
- 关系只保留最近 128 个已完成 ID，窗口外不保证去重，瞬时写失败不补偿；
  配置与关系根/单角色 schema 损坏、备份提示和下一次成功提交写回已由隔离
  Electron 注入覆盖。
- 聊天展示与 LLM 上下文已分开；真实 Electron 跨重启注入确认失败提问保留
  用于展示但不进入后续 Provider payload，完整成功回合则保留在上下文中。
- 完整 CSP 已由构建门禁和生产 Electron 冒烟验证，开发态策略只经 Vite 内存
  开发服务器首页确认；CSP 不替代真实麦克风授权、安装包实测或 IPC/媒体边界。
- 偏好模型同族回退已通过 CDP 阻断真实生产模型请求验证提交与历史保留，但不
  等同于磁盘中畸形模型 JSON 的解析故障；Live2D 输入边界现有 renderer 自动
  测试，并由 Win32 系统级输入验证模型右键、面板拖动/缩放/关闭和穿透恢复；
  尚未覆盖 26 套模型逐一拖动、人类手持物理设备或多显示器混合 DPI。
- 五套真实 GPT-SoVITS 权重与 Faster Whisper 已通过隔离生产 Electron 的
  TTS→播放→IPC→STT 闭环，五个场景均生成合法 WAV、得到非空转录并确认
  TTS/STT PID 退出；该链路没有真实麦克风 `MediaRecorder`，不证明逐字准确率、
  主观听感或长时间 GPU/内存稳定性。详细证据见
  `docs/acceptance/2026-12-20-real-voice.md`。
- 本机默认麦克风的真实权限、`getUserMedia({audio:true})`、48 kHz 单声道设备、
  `MediaRecorder` Opus、IPC、Faster Whisper 与托管 PID 退出另由
  `smoke:microphone` 验证一次；页面事件是合成的，外部声源由独立系统播放器
  输出，不能外推为真人、多设备、噪声、长稳或物理输入验收。诊断中保留生产
  AEC/NS/AGC 参数，未为通过关闭产品 DSP；详细证据见
  `docs/acceptance/2026-12-20-real-microphone.md`。
- 直播控制面板是否必须对 OBS 隐藏尚未决定；既有隔离目录仍不得读取或提交。

完整原因与建议以 `docs/decisions.md` 第 25 节和 `docs/troubleshooting.md`
第 19-25 节为准。本轮持久化、可独立收口的异步生命周期修复和自动化门禁已
验证，真实 Electron 写屏障、托管进程受控提前退出、启动挂起终止、运行中
强制退出、TTS 启停交错、端口复用、schema 恢复、跨重启上下文和模型请求
回退注入已完成；五套真实 GPT-SoVITS 权重、Faster Whisper 模型、GPU 推理和
托管 PID 退出已由 `smoke:voice` 验证，`smoke:voice:soak` 另行完成单音色
12 轮默认与 30 轮扩展重复闭环、基础进程内存采样，本机默认扬声器/麦克风的权限、Opus 录音和
声学转写另由 `smoke:microphone` 验证一次，Win32 系统级指针输入由隔离生产
Electron 验收，26 套模型逐套渲染和首条动作由 `smoke:models` 验收，全部
motion 规格/expression 的启动/应用状态与单采样帧由 `smoke:models:full`
验收。下一阶段是真人、多设备/噪声/距离、数小时长时间稳定性、人类手持硬件
输入、动作完整时长/逐帧画质以及仍未决定的产品和发布范围。
