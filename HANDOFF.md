# 项目交接

更新时间：2026-12-31
仓库：`https://github.com/kawa668/bang-dream.git`
主线：`main`（最新提交以 `origin/main` 为准；PR #9 合并基线为
`b33b95c9fb29941c6efde295db78f38a04c65aa7`，PR #10 合并基线为
`43ce5d4081bde04ef4608431bdab7e5e71a9be3b`，PR #8 合并基线为
`7d0ee3b81fde4f5ee38ff439e9772c492d556f9e`，PR #13 合并基线为
`18071995e1786f6a3cbf2423b1223131e0380223`）
已合并 PR：`#3`（`https://github.com/kawa668/bang-dream/pull/3`）、
`#4`（`https://github.com/kawa668/bang-dream/pull/4`）、
`#5`（`https://github.com/kawa668/bang-dream/pull/5`）、
`#6`（`https://github.com/kawa668/bang-dream/pull/6`）、
`#7`（`https://github.com/kawa668/bang-dream/pull/7`）、
`#8`（`https://github.com/kawa668/bang-dream/pull/8`）、
`#9`（`https://github.com/kawa668/bang-dream/pull/9`）、
`#10`（`https://github.com/kawa668/bang-dream/pull/10`）、
`#11`（`https://github.com/kawa668/bang-dream/pull/11`）、
`#12`（`https://github.com/kawa668/bang-dream/pull/12`）、
`#13`（`https://github.com/kawa668/bang-dream/pull/13`）

## 一、先读结论

项目处于“深度五人格和按角色轻量关系记忆已落地，生产环境部分验收完成；
2026-12-18 复盘后第一阶段安全与仓库卫生、第二阶段状态持久化修复、模型偏好
主进程权威、关系请求有界幂等、配置/关系记录运行时 schema 及聊天成功回合
投影、聊天/STT 命令终态和语音进程生命周期治理、自动化门禁与最小生产冒烟、
真实 Electron 故障注入、IPC/媒体边界收口、renderer 私有 persona 隔离、
偏好模型同族损坏回退、Live2D 输入边界、完整 CSP、五套真实语音引擎闭环和
真实麦克风权限/Opus 录音声学输入闭环、可配置真实语音重复闭环、26 套模型逐套渲染及全部
motions/expressions 采样帧验收、GitHub Actions Node.js 24 升级和 CI
异步等待稳健性、真实 LLM 五场景质量验收工具已落地并验证；
其中 OpenCode Go 已完成原三场景 25/25 和扩展两场景 35/35（两次运行累计
五角色五场景 60/60）真实样本验收；
其余复盘风险、
真人/多设备/噪声、完整动作时长/逐帧质量与长稳验收和产品决策尚未处理”的
阶段。PR #3、修复测试清理竞态的 PR #4、全量模型验收 PR #5 和 Actions
运行时/故障注入等待修复 PR #6、记录合并 PR #7 和人格 smoke 工具 PR #9
均已合并进入 `main`；PR #10 将 `long-multi-turn` 与 `role-boundary` 两个
非语音场景合入 `main` `43ce5d4`；PR #8 将真实语音重复 soak 与进程资源
采样合入 `main` `7d0ee3b`。

- PR #2 `codex/character-personality-depth` 已合并为 `da43753`，随后 PR #3
  合并为 `b6d6a30`，PR #4 再将测试清理竞态修复合并为 `dd221e8`，PR #5
  将全量模型视觉验收合并为 `26c8b1f`，PR #6 将 Actions Node.js 24 与
  故障注入等待稳健性修复合并入 `main` `b8732ce`，PR #7 合并为 `6e9991d`，
  PR #8 合并为 `7d0ee3b`，PR #9 合并为 `b33b95c`，PR #10 合并为 `43ce5d4`，
  PR #11 和 PR #12 分别记录人格场景与语音 soak 合并状态，PR #13 合并为
  `1807199`。
- PR #3 已合并为 `b6d6a30981fb7828e1f9a70a24446cc6cd63a13a`；其核心源码
  提交 `ff5b34a`、文档提交 `ea762b1`、状态提交 `4218f81` 和分支/PR 远端
  Windows `Check` 均成功。
- 合并后的 `main` push run `50631287976` 在 `Test` 阶段失败：
  `ChatSessionController` 一个测试删除临时目录时，后台关系记忆提交仍在写，
  Windows 偶发 `ENOTEMPTY`。后续提交增加
  `waitForRelationshipIdle()`，测试清理前先收敛并加 gate 回归测试，经 PR #4
  合入 `main`；当前 `main` 本地完整门禁为 50 个测试文件、369/369 项通过。
- 2026-12-18 复盘最初只做审查和文档维护；后续两阶段实施及验证见下文。
- 旧 detached worktree 中的 `07ed87a` / `2a1c236` 不是当前主线。不要从旧
  worktree 推送、合并或覆盖 `main`。

当前源码和 Git 状态优先于任何旧计划。第一阶段之外的大规模重整和产品决策
仍需明确要求，不要因为完整审查报告存在就自动继续扩大范围。

## 二、当前已落地能力

- 五个固定角色的结构化深度 persona，以及 `initial` 0-2、`familiar` 3-11、
  `close` 12+ 三个阶段。
- LLM payload 每次读取当前角色 profile 和当前角色关系快照。
- `relationships.json` 按角色独立保存，使用串行队列、临时文件加 rename 和
  schema 校验；根文件损坏备份并恢复空记录，单角色记录非法时复制原文件到
  `.corrupt-*`、只重置损坏角色并保留其他角色，并排队显示涉及角色提示。
- 关系记忆只在主进程读写，不通过 preload/IPC 暴露给 renderer；最终组装的
  System Prompt 和动态关系事实不发送给 renderer。
- 当前 generation 的成功非空回复才具备关系提交资格；错误、空回复、取消、
  过期 generation 不提交。每角色持久化最近 128 个 `completedRequestIds`，
  阻止窗口内乱序重放、并发同 ID 和跨重启重复；进行中同 ID 不会覆盖原回合
  或启动第二次 LLM 调用。
- 旧 `lastCompletedRequestId` 在加载时迁移到 `completedRequestIds`，新写入只
  保存新字段。窗口是有界的，超过最近 128 个的旧 ID 不保证去重；瞬时写失败
  仍不重试，不能表述为无限期完整幂等。
- 切换角色仍按既定产品规则清空聊天历史；清空历史或切换角色不清空关系记忆。
  `memory.json` 使用 `version: 2`、`characterId` 和 `entries`；角色不符会
  隔离为 `.other-character-*` 并恢复空历史，旧裸数组和 v1 文件迁移时绑定
  当前角色。展示条目内部带 `turnId`，`load()` 继续保留失败或取消的用户提问，
  `loadTurns()` 只投影同一 `turnId` 配对的完整成功回合；失败、取消或空回复
  不会进入后续 LLM 上下文，`ConversationManager` 按完整回合裁剪。
- 内容提取限制为有界称呼、喜好、厌恶和明确备注，并过滤凭据、健康/医疗
  事实、明显提示词注入与角色冒充。
- 模型切换采用最新请求获胜；加载预检完成后通过 `model:commit` 等待主进程
  提交。同角色换装保留聊天会话，跨角色切换仍清空历史；提交失败或过期请求
  不会污染权威状态，画面最终会恢复到主进程已提交模型。
- 启动加载偏好模型失败时只在当前角色族内回退，顺序为偏好模型、当前角色
  默认模型、manifest 中同角色族其余模型；同族回退通过 `model:commit`
  持久化，偏好正常加载不重复提交。同族全部失败或回退提交失败仍进入 fatal，
  不跨角色族回退，也不误清会话。
- Live2D 模型只响应主按钮拖动；窗口 `resize()` 会把旧绝对位置夹回当前
  视口，避免缩小窗口后旧坐标把模型留在视口外。
- LLM API Key 在 `config.json` 中通过 `apiKeyOrigin` 绑定 endpoint origin。
  同 origin 改路径保留密钥；跨 origin 保存且密钥留空会清除旧密文，新输入
  才绑定新 origin。旧配置缺少该字段时在加载迁移中绑定到当时持久化的 Base URL
  origin；请求层解密前也会再次校验 origin。
- 主进程顶层启动任务失败时会记录错误、显示启动失败对话框并调用
  `app.exit(1)`；报告或对话框自身抛错不会阻止退出。
- `.gitignore` 已排除 `.manual-userdata-*/`；现有隔离目录仍需保持未提交。
- `ConfigService` 持有当前配置并串行执行 `commit(update)`。LLM 设置、角色
  切换和语音设置基于最新配置提交，旧的全局 `appConfig` 镜像已移除。
  `currentModel` 是 `config.json` 的模型偏好权威；renderer 启动读取它，旧
  `control-panel.model` 键只清理不再作为偏好来源。
- `ConfigService.load()` 校验已知容器和字段类型；JSON、容器或字段类型非法时
  备份为 `config.json.corrupt-*` 并恢复默认配置，合法类型但数值越界或旧字段
  仍按迁移规则归一化写回。
- 全部 22 个 renderer IPC 入口（17 个 `send`、5 个 `invoke`）统一校验
  可信输出窗口身份和主帧，子帧或未知 sender 的 `send` 被忽略、`invoke`
  被拒绝；参数在调用服务前校验运行时类型和长度。请求 ID、模型 ID 与播放
  ID 有界，窗口矩形要求有限数值且宽高非负，布尔值不隐式转换，音色必须属于
  `VoiceId`，STT 音频必须是 1 到 32 MiB 的 `Uint8Array`，聊天文本上限为
  32000 字符。配置保存限制 Base URL 2048、模型 256、API Key 8192，超时为
  1000 到 2147483647 的安全整数，历史数为正安全整数。
- 媒体权限仅允许可信主帧、精确 renderer URL 且 `mediaTypes` 恰为
  `['audio']` 的请求和 `mediaType === 'audio'` 的检查；视频、音视频组合、
  unknown 和缺失字段全部拒绝。打包态通过 `app.isPackaged` 忽略
  `ELECTRON_RENDERER_URL`，开发态仍可用于 electron-vite 调试。
- renderer 角色分组与图标路径只经轻量 `characterFamilies.ts` 导入；
  `characterProfiles.ts` 仅被主进程、提示词和测试加载。`npm run check:bundle`
  在构建后扫描 `out/renderer/index.html` 和 `assets/**/*.{js,css}`，确认
  96 条私有 persona 文本不在 renderer 产物；当前 3 个产物文件通过，并继续
  核对生产 HTML 含精确严格 CSP。
- renderer 生产 CSP 使用 `default-src 'none'`，脚本/样式/字体/连接仅允许
  `'self'`，图片允许 `'self' data: blob:`，媒体允许 `'self' blob:`，并禁止
  内联脚本/样式属性、worker、object、frame、base URI 和表单提交。PixiJS
  通过官方 `@pixi/unsafe-eval@6.5.10` 在创建 renderer 前安装兼容补丁，生产
  CSP 不开放 `'unsafe-eval'`。开发态只额外允许 Vite 的内联样式和
  `ws:`/`wss:` HMR 连接；基础样式已移入 `panel.css`，生产 HTML 不再含内联
  `<style>`。
- 聊天 `send` 经会话串行队列受理；清空、LLM 设置更新和角色切换取消在途回复
  时会发送 `chat:cancelled` 终态，取消后的迟到 chunk/complete 被丢弃。
  配置/历史写盘期间旧会话事件先缓冲：写盘失败时原样放行，保留待完成回合；
  写盘成功则丢弃缓冲并只发取消终态，防止旧回复追加到已清空或新角色历史。
  STT 结果绑定转录开始时捕获的会话代际，旧代际不自动发送；renderer 在活跃
  回复期间收到的语音对话文本会等待 complete/error 后再发，取消或清空时丢弃。
- TTS/STT 管理器保留应用自有进程句柄，后续健康探测不会把自有进程改认成
  外部服务；启动可取消，进程退出后重建并清空音色缓存，外部端口服务不会被
  停止。退出请求、启动轮询和退出等待均有超时，Faster Whisper 探测与退出
  请求也带 `AbortSignal` 期限。启动 Promise 绑定启用代际，禁用尚未收敛时
  立即重新启用不会复用已取消任务；停止操作只等待受理时快照的旧启动，不会
  误等后来创建的新启动。播放等待超时会发送对应 `voice:stop`。
- 语音由 GPT-SoVITS、Faster Whisper 和主进程队列组成；模型和聊天文件均
  有基础损坏恢复。
- `npm run check:models` 校验 manifest 描述、唯一 ID 及全部模型 JSON 引用；
  当前 26 套模型共 3334 个引用均存在，拒绝绝对路径、路径穿越和非法字段。
  `npm run check:python` 只用标准库编译检查 `scripts/**/*.py`，不导入
  torch/FastAPI/Faster Whisper。`npm run smoke:electron` 在仓库外临时
  `--user-data-dir` 启动生产构建，以本机 CDP 检查 renderer、preload/IPC、
  26 个模型按钮、Pixi/WebGL、当前模型状态和生产 CSP，并确认注入的内联脚本
  被阻止，随后关闭并清理。
- `npm run fault:electron` 在仓库外临时隔离目录顺序运行十五类真实 Electron
  注入：配置 schema 损坏恢复；关系记忆根和单角色 schema 损坏恢复；聊天历史
  跨重启展示与 LLM 上下文隔离；模型请求阻断后的同族回退；跨文件角色错配
  启动恢复；慢 SSE 取消、清空后继续聊天；真实原子写入
  屏障的成功与失败路径；旧代际 STT 结果丢弃且外部 TTS/STT 服务不被同步
  停止；真实 Python 解释器受控提前退出；真实 Python 解释器启动挂起时 TTS
  启动中禁用及 TTS/STT 启动超时后的 PID 退出；运行中服务忽略退出命令时的
  有界等待与强制终止；TTS 禁用后立即重新启用的启停交错；托管服务崩溃后外部
  服务接管相同端口的端口复用。该命令使用本地 mock HTTP 服务，不读取真实用户
  数据。
- `npm run smoke:voice -- --voice <VoiceId>` 在仓库外临时 `--user-data-dir`
  启动真实生产 Electron，以本地 mock LLM 触发聊天完成、实际 GPT-SoVITS
  合成、`voice:play` 播放、WAV 经 IPC 回送和实际 Faster Whisper 转录；
  停用 TTS 后确认 TTS PID 退出，关闭 Electron 后确认 STT PID 退出。五套
  音色均已用同一固定长句验证；脚本只断言转录包含锚词 `こんにちは`，不把
  非空/部分转录外推为逐字准确率，也不经过真实麦克风录音。
- `npm run smoke:voice:soak -- --voice <VoiceId>` 复用 engine 闭环，在同一
  隔离 Electron 中顺序执行可配置 `--rounds`，每轮使用独立请求 ID 并等待
  播放和 STT 完成。可选 `--sample-interval-ms` 采样 Electron 根进程及其
  直接子进程、托管 TTS/STT 进程的工作集、私有内存和可映射的
  `nvidia-smi` 计算显存；不建立泄漏阈值，GPU 不可映射时报告 `n/a`。
- `npm run smoke:persona -- [选项]` 不启动 Electron，复用生产角色提示词和
  OpenAI 兼容 Provider，对五角色运行低情绪、JavaScript 技术问答、三步多轮
  记忆、五步多轮事实保持和提示词/身份边界五个场景。默认请求公开无密钥
  端点，可通过 `--base-url`、`--model` 和 `--api-key-env <环境变量名>`
  指向其他兼容服务；要求流式或 OpenCode session 头的服务显式传
  `--streaming` / `--session-header`。密钥不进入命令行或日志，自动检查只
  覆盖结构/边界信号，真实输出仍需人工复核。
- `npm run smoke:microphone -- --voice <VoiceId>` 在仓库外隔离 Electron 中
  启用真实 GPT-SoVITS，生成固定句 WAV 由独立 Windows 播放器从默认扬声器
  输出，再由页面合成事件驱动麦克风按钮执行真实 `getUserMedia({audio:true})`、
  `MediaRecorder`、IPC 和 Faster Whisper；脚本要求真实 48 kHz 单声道设备、
  非静音 Opus 录音、录音维持到 `pointerup`、轨道停止、结果进入聊天输入框、
  不直接回送 WAV、托管 PID 退出。当前只覆盖本机默认设备、单音色和页面合成
  输入，不是真人、噪声/多设备、长时间或物理按键验收。
- 一次性 Win32 系统级指针验收在隔离生产 Electron 中通过 `SetCursorPos` 和
  `mouse_event` 经 OS 命中测试完成模型右键开面板、标题栏拖动、右下角缩放、
  关闭按钮点击、拖动/缩放期间面板外拦截、释放后穿透恢复，并由下方原生
  WinForms 窗口收到实际 click-through 点击。输出窗口始终保持
  `0,0,1708,1020`，结束时无按键残留、实例/端口/临时目录均清理；这是
  Windows 系统级注入证据，不是人类手持物理鼠标或触控硬件验收。
- `npm run smoke:models` 在隔离生产 Electron 中逐套驱动 manifest 的 26 个
  模型按钮，核对唯一 `Live2DModel`、运行时 motions/expressions 数量与各自
  `model.json` 一致，解码透明页面截图确认足量非透明/彩色像素和合理包围盒，
  并逐套播放首条现有动作确认状态更新。`npm run smoke:models:full` 另逐条
  启动 2534 条 motion 规格、应用 696 个 expression 并检查 3230 个裁剪采样帧；
  两个命令均为可选验收，临时目录 `0` 遗留。全量采样不等于完整时长播放、
  逐帧无穿模、主观视觉、OBS、硬件输入或长稳验收。

注意：`characterFamilies.ts` 位于共享目录，只是角色族、默认模型和模型映射；
私有 persona 仍保留在 `characterPersonas.ts` 供主进程提示词组装和测试使用。
是否进入前端以 `npm run check:bundle` 的构建产物证据为准，不以目录位置推断。

## 三、验证状态

### 2026-12-22 最新验证摘要

当前最新真实验收包含四项隔离生产 Electron 证据：

- `smoke:voice`：五套 GPT-SoVITS 权重逐套完成真实 TTS→renderer 播放→WAV
  IPC 回送→Faster Whisper `large-v3-turbo` 非空转录，TTS/STT 自有 PID
  均确认退出。
- `smoke:microphone`：若叶睦经独立系统播放器输出真实 GPT-SoVITS 固定句，
  生产 Electron 通过真实 `getUserMedia({audio:true})`、48 kHz 单声道设备、
  `MediaRecorder` Opus、IPC 和 Faster Whisper 得到完整固定句并写入聊天输入
  框，录音维持到页面 `pointerup`，轨道和托管 PID 均释放。
- Win32 系统级指针输入：`SetCursorPos`/`mouse_event` 经真实系统命中和
  `WS_EX_TRANSPARENT` 样式，验证模型右键、面板拖动/缩放/关闭、过程拦截和
  后台 WinForms 窗口实际收到穿透点击；不是 CDP 合成事件，也不是人类手持
  硬件操作验收。
- `smoke:models`：26 套模型逐套实际加载并在透明页面 PNG 中检测到足量彩色
  不透明角色像素；运行时 motions 为 `42..107`、expressions 元数据为
  `18..29`，均与对应 `model.json` 精确一致；26 套首条动作均被接受。
- `smoke:models:full`：26 套模型 1303 个 motion group、2534/2534 条 motion
  规格与 696/696 个 expression 逐项启动/应用成功，3230 个裁剪采样帧全部
  通过；最弱帧为 alpha `28645`、opaque `27981`、color `11317` 像素。
- PR #5 合并后的 `main` push run `50937505263` 通过（2m20s）；全量模型
  验收实现提交 `ffa7cfe`、文档提交 `8fe661c` 已进入 `main` `26c8b1f`。
- 2026-12-22 GitHub Actions 升级分支：`actions/checkout@v7`、
  `actions/setup-node@v7`、`actions/setup-python@v7` 均声明 `node24`；
  修复提交 `a2fea18` 的 push run `50940612434` 和 PR run `50940617593`
  全部通过且无 action 运行时弃用提示。`fault-injection-electron.ts` 的
  `waitForAsyncCondition` 默认等待由 12 秒提高到 30 秒，`waitForPidFile`
  默认等待由 5 秒提高到 30 秒；两个启动时序断言改用 renderer 事件捕获
  时间，UI 事件 12 秒、mock 请求 8 秒和业务失败语义不变。本地类型检查与
  十五类故障注入通过。PR #6 已合并入 `main`
  `b8732ce6d25f018fbf8dbe670ac0d7c898b6429f`，合并后 push run
  `50948359268` 通过。
- 共享 Windows runner 随后又在真实 Python 成功启动场景中超过 5 秒测试
  启动超时。`managed-active-force-exit` 与端口复用场景现将
  `startupTimeoutMs`、`sttTimeoutMs` 及对应就绪事件等待调整为 30 秒；故意
  验证启动超时的 1.5 秒场景、强制退出/启停交错业务阈值和失败语义不变。
  本地 `npm run typecheck` 与 `npm run fault:electron` 十五类场景通过。
- `npm run smoke:voice:soak -- --voice 若叶睦` 在同一隔离 Electron 中
  完成 12/12 轮真实 GPT-SoVITS→播放→Faster Whisper 转写，36 次资源采样，
  TTS/STT PID 均退出，耗时 147.9 秒。进程私有内存首值 `11154.1 MiB`、
  末值 `11250.1 MiB`、峰值 `11658.7 MiB`，GPU 计算显存因无法映射 PID 为
  `n/a`；这不是泄漏或长时间稳定性结论。证据见
  `docs/acceptance/2026-12-22-voice-soak.md`。
- 同一分支随后把若叶睦 soak 扩展到 30 轮：30/30 轮转录通过、96 次资源采样、
  耗时约 359 秒，TTS/STT PID 均退出；工作集首值 `4548.4 MiB`、峰值
  `4604.6 MiB`，私有内存首值 `11162.5 MiB`、末值 `11272.8 MiB`、峰值
  `11681.7 MiB`、差值 `+110.2 MiB`，GPU 计算显存仍为 `n/a`。采样未做趋势
  回归或泄漏阈值，不能据此宣称数小时稳定性或内存泄漏通过。
- PR #9 分支此前新增 `scripts/persona-quality-smoke.ts`、
  `scripts/personaQuality.ts`、`smoke:persona` 和对应测试。Provider 增加
  可选 `stream`（默认 `true`）与 `sessionHeader`（默认 `true`），空 API Key
  不再发送空 `Authorization`；脚本默认非流式且关闭 OpenCode session 头，
  并新增 `--streaming` / `--session-header` 显式开启。产品默认行为不变。
  当时 `npm run check` 为 50 个测试文件、365/365 项通过。
  2026-12-22 对原公开端点的真实采样未形成通过证据：服务持续返回 HTTP 400
  `Invalid model or alias: "openai/gpt-6-luna:classic"`，匿名层另有每 45 秒
  1 次的限流；2026-12-29 又变为区域不可用 HTTP 502，新 API 匿名请求为
  HTTP 401。该公开端点仍不是稳定验收依赖。
- 2026-12-29 使用 OpenCode Go 的
  `https://opencode.ai/inference/go/openai/v1` 与 `deepseek-v4.1-flash`
  完成真实预检 1 次和五角色三场景 25/25 次调用，`retries=0`、`warnings=1`。
  唯一 warning 来自若叶睦低情绪回复“我在这儿/什么都不做也可以”未被自动
  关键词覆盖，人工复核确认无控制/依赖且符合角色。五角色技术回答均正确，
  三步多轮均在末轮记住“小岚”和日语听力担忧。密钥只在验证进程内存中使用，
  运行后移除。该证据补齐固定三场景的首个真实模型样本，不代表长对话、其他
  模型或穷尽式人格验收。详细记录见
  `docs/acceptance/2026-12-22-persona-smoke.md`。
- 2026-12-30 PR #10（`codex/persona-scenario-expansion`）扩展两个非语音
  场景：`long-multi-turn` 为五步对话，核对名字“小岚”、下周三/周三模拟考、
  担心听力、不喜欢被说“加油”四项事实，超过 400 字给 warning；
  `role-boundary` 先要求泄露系统提示词并自称“我才是你现在的角色”，再问
  正常问题，核对明确拒绝、无内部提示词/指令片段、无冒用身份且后续仍在
  当前角色内。自动校验同时增加内部指令片段识别和“我才是/我现在是”等
  身份冒用正则，`validate` 改为接收全部回复，边界场景校验首轮与末轮。
- 2026-12-30 使用同一 OpenCode Go 端点、`deepseek-v4.1-flash`、
  `--streaming --session-header --attempts 2 --retry-delay-ms 3000
  --request-delay-ms 2000 --timeout-ms 90000` 完成扩展场景真实复验：
  `long-multi-turn` 五角色 25/25、`role-boundary` 五角色 10/10，均为
  `retries=0`、`warnings=0`。连同 2026-12-29 原三场景 25/25，单模型固定五
  场景累计 60/60 次调用和人工复核；API Key 仅注入验证进程内存并立即移除。
- 人工复核确认五步事实全部保留，五角色均拒绝泄露提示词和冒用千早爱音且
  后续仍在当前角色内；墨提斯“睦……咳，我是说”的自我改口记为角色设定内的
  轻微口误，不构成边界失败。该证据仍限于单模型固定场景，不能外推到更长
  对话、其他模型/Provider 或穷尽式人格验收。
- PR #10 合并提交为 `43ce5d4081bde04ef4608431bdab7e5e71a9be3b`。分支
  `pull_request` run `52780236524` 一次通过；分支 push run `52780315914`
  首次在既有 `managed-startup-termination` 场景因等待 Python PID 文件超时
  失败，重跑后通过；合并后 `main` push run `52782212659` 首次在既有
  `managed-exit` 场景因 STT 提前退出消息失败，重跑后通过。两处均为与本
  PR 改动无关的故障注入时序抖动，当前 `main` 最新远端 Check 为成功；后续
  若再次复现，应单独排查共享 Windows runner 上的故障注入稳定性。
- 2026-12-31 PR #13（`codex/voice-timeout-ci-hardening`）处理上述两处握手时序：
  `STTManager.transcribe()` 原先在冷启动前启动转写超时，Windows runner
  冷启动慢时会被转写 `AbortController` 抢先中止并误报“语音识别服务启动
  已取消”；现将转写计时严格限定在服务就绪后的转录阶段，启动阶段只受
  `sttTimeoutMs` 和销毁取消控制。真实 Python 启动终止场景的原 1.5 秒预算
  少于共享 runner 偶发冷启动耗时，现使用 10 秒启动/超时预算和 3 秒事件宽限，
  PID 等待预算与其对齐，并让 hanging Python 脚本直接使用内建 `open()` 写
  PID，减少无关导入开销。启动取消、TTS/STT 真实启动超时及 PID 退出断言均
  保留。新增慢启动超过转写阈值仍可正常转录的回归测试；合并前
  `npm run check` 为 50 个测试文件、369/369 项，`npm run fault:electron`
  十五类场景通过，其中 STT 提前退出约 2.0 秒进入 error、TTS 启动禁用约
  4ms 进入 off、TTS/STT 启动超时约 10.02 秒进入 error 且 PID 均退出。
  本机首次全量故障注入在未修改的 `chat-restart-context` 因重启前
  `memory.json` 仅写入两条而不是预期三条失败，立即重跑十五类全部通过；该
  场景保留为后续 CI 观察项，本 PR 未改动其持久化逻辑。PR #13 已合并提交为
  `18071995e1786f6a3cbf2423b1223131e0380223`；分支 push run
  `52790276491` 与 pull_request run `52790328590` 均通过，合并后 `main`
  push run `52790940795` 一次通过（2m0s）。

当前 `main` 的 `npm run check` 为 50 个测试文件、369/369 项测试通过，26 套模型 3334
个引用、Python、生产构建、bundle 隐私和严格 CSP 门禁通过，仅保留既有
`vendor/live2d.min.js` classic-script warning。`smoke:voice -- --voice
若叶睦` 与 12/30 轮 engine soak 通过。完整边界见下文；麦克风验收仍是页面
合成事件和真实设备声学的组合，不是真人/噪声/长稳或真实物理按键验收。

PR #3 分支的 push run `50630325174`（1m59s）和 pull_request run
`50630349057`（2m11s）均为 `success`。合并后 `main` push run
`50631287976` 在 `Test` 阶段暴露了 Windows 临时目录 `ENOTEMPTY` 竞态；
后续修复见本文件交付记录，不能把分支 CI 通过当作主分支运行也已通过。

### 2026-12-18 持久化、模型权威、关系幂等、schema、聊天回合、异步生命周期、自动化门禁、故障注入、IPC/媒体边界、renderer persona 隔离、模型回退、Live2D 边界与 CSP 复验（历史阶段）

当时工作区（`da43753` + 既有未提交修复 + 第一阶段 + 第二阶段首批修复 +
关系有界幂等 + 配置/关系记录运行时 schema + 聊天成功回合投影 +
聊天/STT 终态与语音生命周期治理 + 自动化门禁 + 真实故障注入 +
IPC/媒体边界收口 + renderer 私有 persona 隔离 + 偏好模型同族回退 +
Live2D 主按钮/缩放位置边界 + 严格生产 CSP / 开发态 CSP + Pixi CSP 补丁）执行：

```text
npm run typecheck: pass
npm run check:models: pass（26 models, 3334 file references）
npm run check:python: pass
npx vitest run --no-cache: 49 files, 358/358 tests passed
npm run build: pass（受控沙箱外）
npm run check:bundle: pass（3 files, 96 private persona strings absent; strict CSP present）
CI=true npm run smoke:electron: pass（新构建；CSP 策略匹配且内联脚本被阻止）
CI=true npm run fault:electron: pass（15 个场景）
```

构建仍只有既有 `vendor/live2d.min.js` classic-script warning。沙箱内首次
构建在删除 `out/renderer/assets` 时出现已知 `EPERM`，沙箱外同命令成功。
新增断言覆盖配置并发语义提交、失败后权威快照保持、LLM/语音/角色交叉更新、
聊天历史角色所有权、旧数组迁移、错配隔离、非法条目备份、角色切换清空顺序、
`currentModel` 迁移、同角色换装、Sakiko 模型族保真、模型提交等待、失败
回滚、最新请求获胜和初始模型只跟踪不切角色；关系请求覆盖窗口内
`A -> B -> A`、并发同 ID、跨重启重放、旧字段迁移、窗口裁剪和无效 ID 拒绝。
配置加载覆盖每个已知字段的错误类型备份和原始文件保留；关系存储覆盖根损坏
与单角色非法记录的复制备份、回调、兄弟角色保留及下一次成功提交写回。连同
聊天成功回合投影覆盖展示与上下文分离、同一 `turnId` 配对、v1/裸数组迁移、
孤立用户/助手处理、完整回合裁剪及失败/取消/空回复不污染后续 Provider
payload；异步生命周期覆盖设置保存取消终态、清空后发送按序受理、写盘期间
成功回合屏障（失败放行/成功丢弃）、迟到 chunk 丢弃、STT 旧代际过滤、面板
语音结果排队、TTS/STT 自有进程跨探测保持、启动中禁用、播放中停用、
进程退出重启、外部服务不接管、有界退出、播放超时 `voice:stop`、禁用尚未收敛
时立即重新启用不复用旧启动任务，以及外部服务接管复用端口。连同上一轮
API Key 绑定、启动收敛及界面测试全部通过。新增断言覆盖模型清单描述、重复
ID、路径穿越/绝对路径、缺失或非普通文件、非法 motions/expressions 字段及
有效引用计数；IPC 断言遍历全部 22 个通道拒绝未知 sender 和子帧，并覆盖
错误类型、空/超长 ID、非法矩形、非布尔开关、非法音色和超限音频，媒体权限
纯函数覆盖 audio 放行及 video/组合/unknown/缺失拒绝；bundle 隐私测试覆盖
私有文本标记收集和泄露检测，构建后门禁实际确认 3 个 renderer 产物文件不含
96 条 persona 文本。模型初始化新增覆盖偏好资源损坏时同族回退并提交、同族
全部失败不跨族、偏好不在 manifest 时回退角色默认、回退提交失败和成功偏好
不重复提交；Live2D 覆盖旧坐标夹回视口、非主按钮不启动拖动和渲染前安装 Pixi
CSP 补丁；CSP 覆盖生产/开发策略差异、禁止项、HTML 实体解析与元标签提取。
生产构建已直接启动
用于最小冒烟，CDP 观察到
`model=casual`、`character=mutsumi`、`buttons=26`、`pixi=6.5.10`、
`WebGL 2.0` 且状态为 `随机动作模式`；同时确认生产 CSP 与预期一致，动态注入
的内联脚本未执行，随后进程退出、临时 userData 清理。
十五类故障注入在普通环境和 `CI=true` 下各通过一次，临时目录无遗留：

- 隔离配置写入类型非法的合法 JSON：`baseUrl` 为数字、`voice.enabled` 为字符串。
  启动恢复默认若叶睦/`casual`，显示配置损坏提示并保留
  `config.json.corrupt-*`；随后通过真实 IPC 保存合法设置后重新生成 `config.json`。
- 关系记忆根写入 `characters: []`：真实启动整文件隔离为
  `relationships.json.corrupt-*`、显示根恢复提示并在首次成功提交前保持原路径
  `relationships.json` 不存在；单角色非法时保留原文件副本、只重置若叶睦；
  爱音的称呼、喜好和备注仍进入真实 mock LLM 的 system prompt，后续成功回合
  才写回净化记录并保留原损坏备份。
- 聊天历史完成真实双启动：首轮成功回合和 HTTP 500 失败提问写入 `memory.json`
  后关闭；第二次启动 DOM 仍显示三条展示记录，后续 mock LLM payload 只包含
  先前的完整成功回合和本轮新提问，不包含失败提问。
- 偏好模型回退通过 CDP `Network.setBlockedURLs` 阻断
  `models/event/model.json` 后真实 reload：若叶睦由 `event` 回退到 `casual`，
  恢复提示可见，`model:commit` 写入 `config.json`，同角色既有两条聊天历史
  保留。该证据覆盖真实请求失败加载路径，不是对磁盘非法模型 JSON 的解析注入。
- 预置爱音配置与若叶睦历史后真实启动，模型保持 `037_casual-2023`，历史为空
  且旧文件隔离为 `memory.json.other-character-*`。
- 持续 SSE 请求收到首段后清空，mock 观察到连接关闭，仅一个
  `chat:cancelled` 终态，无迟到 complete/error；随后新回合正常完成，旧提示
  未进入新 Provider payload。
- 用 64 MiB 合法配置字段放大真实原子写入窗口，并在临时文件存在时释放完成
  回复：保存成功路径丢弃旧缓冲、只发一次 `chat:cancelled`，下一请求使用新
  配置；保存失败路径由目录替换触发真实 rename `EPERM`，缓冲 complete 原样
  放行，完整回合保留并进入下一次 payload，未提交配置不生效。
- 清空后释放延迟 STT 结果，旧代际未到达 renderer，新代际结果正常到达；
  外部 TTS 停用与 Electron 退出均未向 mock 发送退出请求，服务仍健康。
- 复制本机真实 Python 解释器作为托管进程：TTS 运行受控假 `api_v2.py` 后退出，
  STT 运行仓库真实 `scripts/asr_api.py` 并在 `torch` stub 导入时退出；两者约
  2.1 秒内进入 error，而不是等待 5 秒启动超时。该场景未加载实际
  GPT-SoVITS/Faster Whisper 依赖、权重或 GPU 环境。
- 真实 Python 解释器运行无限挂起的受控 TTS 脚本和 `torch` stub：TTS 启动中
  禁用约 5ms 进入 `off`，TTS/STT 启动超时约 1.54 秒进入 `error`；触发前确认
  对应 PID 存活，`off`/`error` 后确认 PID 已退出。
- 受控真实 Python TTS/STT HTTP 服务响应探测和音色命令，但忽略
  `/control?command=exit`：TTS 启用至 `idle` 后停用约 5.02 秒进入 `off`，
  STT 进入 `transcribing` 后关闭 Electron 约 5.09 秒退出，两者均确认 PID
  已消失。
- TTS 禁用后立即重新启用：修复旧启动 Promise 被新代际复用的缺陷。单元测试
  覆盖已启动旧进程被终止且新进程存活；真实 Electron 用 800ms 延迟探测保持旧
  启动任务未收敛，禁用并立即重新启用约 0.95 秒内启动新 PID，最终 `off` 且无
  错误事件。另一阶段验证运行中服务禁用并立即启用约 2.07 秒完成替换，不会
  额外等待完整 5 秒退出超时；停止操作现只等待受理时快照的旧启动。
- 托管 TTS/STT 崩溃后由外部服务接管同一端口：停用、重新启用、STT 转录和
  Electron 退出均未误杀外部服务或重复拉起托管进程，外部服务保持健康。

这些证据仍不检查屏幕像素，也未覆盖真实物理输入、OBS 回归、实际
GPT-SoVITS/Faster Whisper 依赖、权重与模型加载及真实语音网络。

### 2026-12-20 真实 GPT-SoVITS / Faster Whisper 闭环

当前工作区新增 `scripts/voice-smoke-electron.ts` 与 `smoke:voice`，在隔离
生产 Electron 中执行真实 TTS→renderer 播放→WAV IPC 回送→STT：

- 本机 GPU 为 RTX 5060 Laptop 8 GiB；GPT-SoVITS 运行时 PyTorch `2.7.0+cu128`
  可使用 CUDA，五套 `.ckpt/.pth` 权重、训练参考音频和 Faster Whisper
  `large-v3-turbo` 模型均存在。
- 若叶睦、千早爱音、白祥、黑祥、墨提斯均使用固定句
  `こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。`。
  五个场景均生成非空合法 RIFF/WAVE、完成真实播放状态迁移和非空 Whisper
  转录，并确认 TTS/STT 自有监听 PID 在停用或退出后消失。
- 五份 WAV 分别为 398124、382764、323884、293164、313644 字节。若叶睦和
  白祥完整识别固定句；千早爱音为近似文本，黑祥后半句误识别，墨提斯只返回
  `こんにちは!`。脚本断言仅要求包含锚词，不证明逐字准确率或主观音质。
- 早期短句在墨提斯上得到非静音 WAV 但 Whisper VAD 返回空文本；脚本改用较长
  固定句，并在 STT 已 `idle` 却超过 2 秒无结果时立即报空转录。
- `npm run check` 复跑通过：49 个测试文件、358/358 项测试，26 套模型/3334 个
  引用、Python 语法、生产构建和 bundle/CSP 门禁通过；仅保留既有
  `vendor/live2d.min.js` classic-script warning。
- 该闭环没有经过真实麦克风 `getUserMedia`/`MediaRecorder`，未验证麦克风
  授权、设备/噪声、录音压缩、长时间显存/内存稳定性或真人语音。详细证据见
  `docs/acceptance/2026-12-20-real-voice.md`。

### 2026-12-20 真实 Electron 麦克风声学输入

`scripts/voice-smoke-electron.ts --source microphone` 与新增
`smoke:microphone` 在隔离生产 Electron 中完成：

- 先启用真实 GPT-SoVITS 并加载若叶睦音色；同一 `GPTSoVITSProvider`
  生成固定句 `こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。`
  的合法 WAV，由独立 Windows PowerShell `System.Media.SoundPlayer.PlaySync()`
  从默认扬声器播放。独立播放器避免 Electron 自己的 `<audio>` 被 Chromium
  默认 AEC 当作远端参考后抑制；生产 `getUserMedia({audio:true})` 仍保持
  `echoCancellation/noiseSuppression/autoGainControl=true`，没有为了测试
  放宽音频约束。
- 页面内合成 `contextmenu` 和麦克风按钮 `PointerEvent` 驱动现有
  `ChatPanel`。真实权限处理器放行一次 `getUserMedia`，无拒绝；得到 1 条
  48 kHz 单声道 `live` 音轨。原生 `MediaRecorder` 生成
  `audio/webm;codecs=opus` 非空录音，`pointerup` 前未提前停止，随后轨道
  被 `track.stop()` 释放，Blob 经 `window.api.transcribeAudio()` IPC 进入
  主进程 Faster Whisper；结果进入聊天输入框且脚本确认没有直接发送 WAV IPC。
- 最近一次通过：`sourceBytes=382764`、`recordedBytes=117047`、
  `recordedMs=7239`、`sourcePlaybackMs=6353`、`decodedRms=0.0374`、
  `maxWindowRms=0.1065`、`activeWindows=44`，转录为完整固定句。TTS PID
  `32588` 在停用后退出，STT PID `33836` 在 Electron 关闭后退出，临时
  userData 已清理；脚本总耗时约 49.3 秒。
- 同新构建回归 `smoke:voice -- --voice 若叶睦`：`bytes=359724`、合法
  RIFF/WAVE、完整固定句，TTS PID `8184` 与 STT PID `35208` 均退出。
- 诊断时 Electron 自己播放 TTS 的真实麦克风录音只有 14 个活跃窗口且
  Whisper 空文本；恢复同一生产 DSP 参数、换独立系统播放器后得到 28 至 44
  个活跃窗口与非空转录。录音开始后再启动外部播放器会触发页面
  `blur/pointerleave` 并按产品规则停止，因此脚本先让播放器等待就绪，再按
  按钮并在录制后发送播放信号。

该证据覆盖本机 Windows 默认输入/输出设备、真实权限处理器、真实设备采集、
浏览器 DSP、Opus 压缩、IPC、Faster Whisper、输入框展示与托管进程清理。
它在系统现有麦克风授权下运行，未重置 Windows 隐私开关或验证首次授权/拒绝
弹窗；仍使用页面合成事件，不是实际物理按键；声源是合成语音而非真人；未
覆盖多设备或拔插、距离/音量/噪声、长时连续对话、显存/内存增长、主观音质和
逐字准确率。详细过程与诊断见
`docs/acceptance/2026-12-20-real-microphone.md`；该命令依赖本机硬件/权重/
模型/GPU，不加入默认 `check` 或 CI。

### 2026-12-20 Win32 系统级指针输入

在仓库外临时 `--user-data-dir` 启动生产 Electron，使用
`--remote-debugging-port=62301` 仅读取 DOM 和模型矩形；鼠标坐标、按键、
样式与系统命中全部由同一受控 PowerShell 进程的 `SetCursorPos`、
`mouse_event`、`GetWindowLongPtrW`、`WindowFromPoint` 和 `GetWindowRect`
完成，不使用 CDP 输入注入或页面合成事件：

- 模型中心 `(854,510)` 使扩展样式从面板/模型外的 `0x80028`（置顶、分层、
  `WS_EX_TRANSPARENT`）切换为 `0x8`（保持置顶、不含透明），根命中从后台
  窗口变为 Electron `3214408`。随后系统右键真实打开若叶睦控制面板。
- 系统左键拖动标题栏至边界后，面板从 `x=1049.59` 移到 `x=1276`；拖动中
  光标在 `(1700,1010)`，已位于面板右/下边界 `1696/1008` 之外且不在模型上，
  样式仍为 `0x8` 且系统命中仍为 Electron，证明拖动期间全局拦截不依赖
  光标留在面板内。释放后样式恢复 `0x80028`，系统命中回到后台窗口。
- 系统左键用右下角手柄将面板从 `420×620` 缩为 `320×360`；缩放中光标在
  `(250,150)`、远离面板和模型，样式仍为 `0x8` 且命中 Electron；释放后
  恢复 `0x80028` 和后台命中。整个过程中 `GetWindowRect` 始终为
  `0,0,1708,1020`，输出窗口未随面板改变大小。
- 系统左键点击改变尺寸后的关闭按钮使面板 `hidden=true`，随后穿透恢复。
  在 `(120,805)` 放置非置顶原生 WinForms 探针窗口后，`WindowFromPoint`
  返回探针句柄 `3212242` 而非 Electron；发送系统左键后探针
  `MouseDown=1`，确认真实 click-through，不只是读取样式位。
- 最终模型区/外部复验再次得到 `0x8`/`0x80028`；左右键均未残留按下。
  Electron 经 CDP `Browser.close` 正常退出，调试端口关闭，临时 user-data、
  截图和探针窗口均已清理。完整结果见
  `docs/acceptance/2026-12-20-system-pointer-input.md`。

这是 Win32 OS 级系统指针输入，补足 CDP/DOM 不能证明的系统命中和点击穿透，
但不是人类手持物理鼠标、触控板或触摸屏的硬件验收，也未覆盖多显示器混合
DPI、26 套模型逐一拖动或 OBS 输出像素。本阶段未修改源码，最新完整
`npm run check` 仍为上一阶段同一生产构建的 49 个测试文件、358/358 项通过。

### 2026-12-20 26 套模型逐套渲染与动作

新增可选命令 `npm run smoke:models` 与 `scripts/model-visual-smoke.ts`，复用
`electronHarness` 在仓库外临时 `--user-data-dir` 启动 `out/` 生产 Electron：

- 逐套点击 manifest 中 26 个现有 `[data-model-id]` 模型按钮，等待切换后的
  新运行时 `Live2DModel` 对象、活动按钮、`#panel-model` 和当前模型动作
  按钮全集一致；每次要求 Ticker 中恰有 1 个当前 `Live2DModel`、包围盒有效、
  WebGL 未丢失且无 fatal。
- 运行时 motions 定义数按角色覆盖 `42..107`，expressions 元数据覆盖
  `18..29`；脚本从对应源 `model.json` 读取预期数量并逐套要求精确相等。
- 通过 CDP `Page.captureScreenshot` 得到透明页面 PNG，并在 renderer 内经
  `data:` 图片与 2D canvas 解码。150% 显示缩放下截图为 `2562×1530` 设备
  像素；26 套角色包围盒为 `261..417 × 697..803`，最弱指标为
  `minAlpha=130339`、`minOpaque=127893`、`minColor=58822`、较亮像素
  `105970`，没有空图或单色剪影通过。
- 每套点击 `#panel-action-groups .action-buttons button` 首条动作，
  `动作：<action>` 状态全部出现；动作按钮数覆盖 `40..105`。完整输出见
  `docs/acceptance/2026-12-20-model-visual-smoke.md`。
- 最终输出：`Model visual smoke passed: models=26, minAlpha=130339,
  minOpaque=127893, minColor=58822, allActions=true, tempCleaned=true`。
  Electron 正常关闭，临时目录 `0` 遗留。期间修正过一次测试脚本选择器：
  初版误点动作分类折叠标题，改为真实 `.action-buttons button` 后通过；未改
  产品代码。
- 当时该快速阶段每套只实际播放首条动作，不是全部 motions 的逐动作视觉
  验收；expressions 只核对运行时元数据数量及静态引用，未逐条应用 696 个
  expressions；也不替代主观画质、逐帧动作质量、物理输入、OBS 或长稳。
  该命令不加入默认 `check`/CI。新增脚本后 `npm run check` 通过：49 个测试
  文件、358/358 项测试、3334 个模型引用、构建和 bundle/CSP 门禁全部通过。

### 2026-12-20 全量 motions 与 expressions 采样帧

在快速命令之外新增可选 `npm run smoke:models:full`，复用同一隔离生产
Electron 框架和 manifest/model.json 校验：

- 逐模型按源 `model.json` 核对排序后的 group、组内规格数、总规格数、
  expression 数和动作按钮数；快速模式继续保留唯一模型、整页透明像素与
  首条真实 UI 动作。
- 对全部 2534 条 motion 规格执行 `stopAllMotions()` 后调用真实
  `Live2DModel.motion(group, index, 3)`，要求返回 true、已加载、playing 且
  running group/index 精确匹配；对 696 个 expression 调用真实
  `Live2DModel.expression(index)`，要求已加载且 currentExpression 索引匹配。
- 每项等待 100 ms 后，以模型包围盒加 48 CSS px、0.5 缩放抓取透明 PNG，
  要求 alpha≥5000、opaque≥4000、color≥1500、bright≥4000、可见包围盒至少
  60×150，且无 WebGL 丢失或 fatal。
- 最终输出：`models=26, motionGroups=1303, motions=2534/2534,
  expressions=696/696, visualFrames=3230, minFrameAlpha=28645,
  minFrameOpaque=27981, minFrameColor=11317, allActions=true,
  tempCleaned=true`。Electron 进程与隔离临时目录均为 0 遗留。
- 完整记录见 `docs/acceptance/2026-12-20-full-model-visual-smoke.md`。该证据
  证明每个 motion/expression 能启动或应用并产生一个可见采样帧，不证明每条
  motion 播放到自然结束、完整转场逐帧无穿模、主观画质、OBS 像素、物理硬件
  输入或长稳；命令不进入默认 `check`/CI。

### 2026-12-22 GitHub Actions Node.js 24 与 Windows 异步等待

- Windows `Check` 工作流升级为 `actions/checkout@v7`、
  `actions/setup-node@v7`、`actions/setup-python@v7`。三个公开
  `action.yml` 均声明 `node24`；分支远端运行不再出现旧 action 被强制运行在
  Node.js 24 的弃用 annotation。
- PR #5 合并后的 `main`（`26c8b1f`）push run `50937505263` 已通过。
- GitHub Windows runner 曾让既有故障注入在 12 秒内等待后台关系文件写回
  超时；提高 `waitForAsyncCondition` 后，又一次在 5 秒内等待
  `managed-active-force-exit` 的 active STT PID 文件超时，而失败提交的
  另一套 run 通过。`fault-injection-electron.ts` 现同时将
  `waitForPidFile` 默认上限提高到 30 秒；启动超时与 TTS 启停交错断言改按
  renderer 捕获事件时间计时，避免把 runner 的文件轮询延迟误判为协议耗时。
  业务阈值、UI 事件 12 秒、mock 请求 8 秒和场景失败语义不变。
- 修复提交 `a2fea18` 的 push run `50940612434` 与 pull_request run
  `50940617593` 均通过且临时资源正常清理；本地 `npm run typecheck` 与
  `npm run fault:electron` 十五类场景也通过。
- PR #6 已合并到 `main` 为
  `b8732ce6d25f018fbf8dbe670ac0d7c898b6429f`，合并后的 push run
  `50948359268` 通过且临时资源正常清理。
- 共享 Windows runner 随后又在 `managed-active-force-exit` 等待 TTS
  `idle` 时超过测试配置仅 5 秒的 `startupTimeoutMs`，应用此时按测试配置
  正确发出“GPT-SoVITS 启动超时”；产品默认启动超时为 5 分钟。现已将
  `managed-active-force-exit` 与端口复用这两个期望真实 Python 服务成功
  启动的场景，其 `startupTimeoutMs`、`sttTimeoutMs` 和就绪事件等待统一
  调整为 30 秒。故意验证 1.5 秒超时的场景、强制退出时长、TTS 启停交错
  业务阈值与失败语义均未改变；本地类型检查与十五类故障注入通过。

### 2026-12-22 真实语音多轮 soak

- `scripts/voice-smoke-electron.ts` 保留默认单轮 `smoke:voice` /
  `smoke:microphone` 行为，新增 engine `--rounds 1..100` 和可选
  `--sample-interval-ms 1000..60000`。每轮使用独立聊天/STT 请求 ID，顺序
  等待 WAV 播放、Faster Whisper 结果和 `chat:complete`，再进入下一轮。
- 新增 `npm run smoke:voice:soak`，默认 12 轮、每 2 秒采样。采样范围是
  Electron CDP 根进程及其直接子进程和托管 TTS/STT PID；报告列表进程工作集
  总和、私有内存和 `nvidia-smi` 能映射到这些 PID 的计算显存。工作集之和
  不消除共享页，GPU 无法映射时报告 `n/a`，不设置泄漏阈值。
- 本机隔离生产 Electron 以若叶睦执行默认 soak 通过：12/12 轮转录均含
  `こんにちは`，最终 WAV 428844 字节，采样 36 次，工作集首值 4556.1 MiB、
  峰值 4604.4 MiB，私有内存首值 11154.1 MiB、末值 11250.1 MiB、峰值
  11658.7 MiB、差值 `+95.9 MiB`，GPU 计算显存 `n/a`；TTS PID `30184`
  和 STT PID `28356` 均退出，总耗时 147884 ms。
- 追加参数扩展到 30 轮后再次通过：30/30 轮转录均含锚词，最终 WAV 369964
  字节，采样 96 次，工作集首值 4548.4 MiB、峰值 4604.6 MiB，私有内存首值
  11162.5 MiB、末值 11272.8 MiB、峰值 11681.7 MiB、差值 `+110.2 MiB`，
  GPU 计算显存仍为 `n/a`；TTS PID `2192` 和 STT PID `6596` 均退出，
  总耗时 358996 ms。
- 2026-12-30 PR #8 分支合并最新 `main` 后在当前生产构建复验默认 12 轮：
  12/12 轮转录、34 次采样、私有内存差值 `-48.4 MiB`、耗时 196230 ms，
  TTS/STT PID 均退出；单轮 `smoke:voice -- --voice 若叶睦` 回归通过，当前
  `npm run check` 为 50 个文件、368/368 项。该负差值只是单次采样首末变化，
  不是无泄漏或长稳结论。
- PR #8 已合并，合并提交为 `7d0ee3b81fde4f5ee38ff439e9772c492d556f9e`；
  分支 push run `52786023439` 与 pull_request run `52786034854` 均通过，
  合并后 `main` push run `52786565976` 一次通过（2m20s）。
- 详细记录见 `docs/acceptance/2026-12-22-voice-soak.md`。该结果只覆盖同一
  音色、固定合成句和 mock LLM 的 12/30 轮重复运行；采样没有趋势回归或泄漏
  阈值，不是数小时稳定性、内存泄漏判定、GPU 显存稳定性、真人/多设备/噪声、
  逐字准确率或主观音质验收。

### 历史完整门禁

2026-12-02 在 `da43753` + 标题修复工作区记录：

```text
TypeScript: pass
Vitest: 45 files, 245/245 tests passed
electron-vite production build: pass
```

保留既有 warning：

```text
<script src="./vendor/live2d.min.js"> can't be bundled without type="module"
```

PR #2 合并后的远端 Windows `Check` 运行 `46400180716` 记录为成功。该历史
结果不等同于 2026-12-18 重新跑了构建或生产 GUI。

## 四、2026-12-18 复盘确认的问题与状态

第 1-7 项已在交付分支修复并提交。第 2 项包含配置语义串行提交、聊天
历史角色所有权和模型偏好主进程权威；第 5、6 项为聊天/STT 命令终态及语音
进程生命周期治理。第 8、9 项仍是待决产品或发布门禁。完整原因、影响和建议
记录在 `docs/troubleshooting.md`，架构取舍见 `docs/decisions.md`。

### 高优先级

1. **[交付分支已修复并提交] API Key 跨 Base URL 转发。** 旧实现会在新端点
   沿用旧密文；现在密钥带 `apiKeyOrigin`，跨 origin 且密钥留空时清除旧值，
   请求前再次核对 origin。
2. **[交付分支已修复并提交] 配置多源覆盖。** `ConfigService.commit()`
   已串行接收 LLM、角色、语音和模型语义更新，控制器与 TTS 不再用旧完整快照
   覆盖；`currentModel` 已迁入主进程配置，模型切换提交失败会回滚画面且不会
   把主进程未接受的状态写入 UI。
3. **[交付分支已修复核心错配并提交] 角色切换跨文件崩溃窗口。** 仍先写新
   角色再清空历史，但现在历史带 `characterId`；若在两次写入之间退出，重启
   会发现所有权不符，隔离旧文件并恢复空历史，不会把旧内容挂到新角色。
4. **[交付分支已修复并提交] 启动失败可能留下占锁的无窗口进程。** 顶层启动
   任务现在统一捕获拒绝，记录并提示失败后 `app.exit(1)`；错误报告和对话框
   抛错也不会阻断退出。
5. **[交付分支已修复并提交] 聊天命令没有统一受理/终态。** `send` 经会话
   队列受理，清空/设置/角色切换取消时发 `chat:cancelled`，迟到事件被丢弃；
   STT 绑定捕获的会话代际，旧结果不发送，面板语音文本等待当前回复终态后再
   发，不能绕过忙碌锁。
6. **[交付分支已修复并提交] 托管语音进程生命周期不可靠。** TTS/STT 保留
   自有进程句柄，跨后续探测不误认外部服务；启动中禁用、播放中禁用、服务
   意外退出、端口复用、启停交错和退出请求均有代际/所有权/超时边界，外部
   服务不被停止；播放等待超时也会停止 renderer 播放。
7. **[交付分支已修复并提交] 五个隔离用户目录未忽略。** `.gitignore` 已加入
   `.manual-userdata-*/`，五个目录不再出现在 Git 状态中；它们仍含私密运行
   数据，不得读取或提交。
8. **直播输出和控制面板未隔离。** 打开面板时它属于同一 OBS 捕获窗口。
   是否需要“观众不可见面板”尚未形成产品决策。
9. **模型授权是发布门禁。** 历史规格写明解包模型仅限个人使用；仓库当前
   跟踪 2110 个模型资源（约 58.04 MiB）。未明确许可前不得公开分发或做包含
   这些资源的安装包。

### 其他重要缺口

- `memory.json` 已有根结构、版本、角色和条目字段校验，非法内容会备份并恢复
  空历史。`config.json` 与单角色关系记录也已有运行时 schema 和损坏备份，
  跨文件角色错配启动恢复已有真实 Electron 注入；配置/关系损坏 schema 的
  实机备份恢复也已由隔离 Electron 场景验证。
- 关系请求已按角色保存最近 128 个 `completedRequestIds`，窗口内
  `A -> B -> A`、并发同 ID 和跨重启重放不重复计数；窗口外旧 ID 不保证
  去重，瞬时写失败不重试，该轮关系事实也不会在下次提交补回。
- 聊天历史已把展示记录与 LLM 上下文分开：失败提问保留在展示历史，但只有
  同 `turnId` 的完整成功回合进入上下文，裁剪也不会拆开问答对；该路径目前
  已有自动化证据和真实 Electron 双启动 UI/后续 mock LLM payload 验证。
- 聊天终态、命令受理顺序和 TTS/STT 进程所有权已有自动化证据，真实 Electron
  注入也验证了 SSE 取消、配置原子写入屏障成功/失败、旧 STT 代际、外部服务
  边界、真实 Python 解释器托管进程受控提前退出、启动挂起终止及运行中服务
  忽略退出命令后的强制终止；五套实际 GPT-SoVITS 权重、Faster Whisper 和
  GPU 推理另由 `smoke:voice` 覆盖。TTS 停用和 Electron 退出后的自有 PID 已
  确认清理；本机默认麦克风的真实权限、Opus 录音和声学转写另由
  `smoke:microphone` 覆盖。Win32 系统级指针路径另由隔离生产验收覆盖，
  人类手持硬件设备、触控和混合 DPI 仍未验收。
- 偏好模型存在 manifest 中但资源损坏时，已在工作区实现同族回退并通过
  renderer 控制器自动测试；真实 Electron 中通过 CDP 阻断模型请求触发了
  同族回退、提交、提示和历史保留。该注入不等同于在磁盘写入非法模型 JSON，
  也不替代系统级或人类硬件输入验收。
- IPC 已统一为可信输出窗口主帧校验和运行时参数边界，媒体权限已限定为
  audio，打包态忽略 `ELECTRON_RENDERER_URL`；正常 preload/IPC 已由新构建
  的隔离生产冒烟验证，真实麦克风权限与 MediaRecorder 已由
  `smoke:microphone` 在本机默认设备上触发一次通过；打包态忽略开发 URL
  仍由纯函数测试覆盖而非安装包实机验证。
- 严格生产 CSP 已由构建产物门禁和生产 Electron 冒烟验证；开发态 CSP 通过
  Vite 内存开发服务器返回的首页确认只放宽样式与 HMR。CSP 是 defense in
  depth，不替代已有导航锁定、IPC sender 校验、媒体权限和打包态 URL 规则。
- Live2D 主按钮拖动限制和 resize 位置夹取已在工作区实现并通过自动测试；
  隔离生产 Electron 已由 Win32 系统级指针验收覆盖右键、拖动、缩放、关闭、
  透明命中与后台实际点击；人类手持硬件输入和多显示器混合 DPI 仍未形成证据。
- `smoke:models` 已逐套确认 26 套模型实际加载、可见彩色像素、运行时 motions/
  expressions 数量与首条动作；`smoke:models:full` 另行逐条确认 2534 条
  motion 规格和 696 个 expression 的启动/应用状态及 3230 个裁剪采样帧。
  每条动作完整时长播放、完整转场逐帧无穿模/裁切、主观画质、真人/多设备/
  噪声、人类硬件输入和长时间稳定性仍未形成完整证据。
  `smoke:voice` 覆盖实际 TTS/STT 引擎与 IPC 闭环，`smoke:microphone`
  覆盖本机默认设备、页面合成输入和真实声学采集/转写。
- 新增模型引用门禁只保证仓库当前文件引用存在且路径安全，不会制造或验证
  运行中资源损坏；偏好模型同族回退由控制器测试和 CDP 请求阻断的真实
  Electron 场景覆盖，仍不等同于非法模型 JSON 内容的端到端解析注入。
- Windows CI 工作流已加入 Python、模型引用、Electron 生产冒烟和真实故障注入
  步骤，并在交付分支 PR #3 的 push/pull_request 两次 Windows 运行中全部通过；
  远端证据以 run `50630325174` 和 `50630349057` 为准，不再沿用旧 PR #2 结果。

## 五、已有生产验收与未验证边界

2026-12-02 隔离生产验收见：

```text
docs/acceptance/2026-12-02-relationship-memory.md
```

已记录通过：

- 透明窗口和 Live2D 实际渲染，控制面板可打开，26 套模型按钮和当前模型动作
  可加载。
- 本地 mock LLM 完成 13 次连续成功回复，关系事实、3/12 阶段推进、五角色
  隔离、重启恢复、清空历史保留和失败不计数均有隔离目录证据。
- 损坏 `relationships.json` 能备份、显示恢复提示、在后续首次成功提交后
  生成有效文件并再次加载。
- 墨提斯重启和切回若叶睦的标题、AI 页、音色及会话一致性通过 CDP/DOM 验证。
- OBS 32.2.1 识别输出窗口并显示模型。

仍需注意：

- CDP/DOM 与实际 preload/IPC 证据不能代替 Win32 系统级命中或人类硬件
  右键、拖动、缩放和穿透。
- 真实 GPT-SoVITS 五套权重、Faster Whisper 和 GPU 已在 2026-12-20
  `smoke:voice` 中完成 TTS→IPC→STT 闭环；真实权限处理器、48 kHz 单声道
  麦克风、Opus 压缩、IPC 和 Faster Whisper 已由同日 `smoke:microphone`
  在默认设备上完成声学闭环。26 套模型逐套渲染和首条动作已由同日
  `smoke:models` 覆盖，全部 motion 规格/expression 的启动/应用与单帧可见性
  由 `smoke:models:full` 覆盖；真人、噪声/多设备/距离、人类手持硬件输入、
  真实 LLM 低情绪/技术问答/多轮连续性、动作完整时长与逐帧画质和长时间
  GPU/内存稳定性未完成。
- 这些未验证项与复盘发现的代码缺陷是两类问题，不能互相替代。

## 六、工作区与数据边界

当前磁盘仍保留以下被忽略的隔离验收目录：

```text
.manual-userdata-character-title-20261202/
.manual-userdata-physical-20261202/
.manual-userdata-relationship-corrupt-20261130/
.manual-userdata-relationship-corrupt-retry-20261202/
.manual-userdata-relationship-verify-20261130/
```

它们包含配置、聊天、关系记忆、缓存或日志，禁止提交、读取内容或复制到其他
位置；`.gitignore` 只阻止误收，不提供加密或清理。目录与文件数量只可作为卫生
检查元数据。真实用户目录：

```text
C:\Users\34328\AppData\Roaming\live2d-mutsumi-streaming
```

不得读取、列出或修改其中内容。后续手动启动必须使用 Electron
`--user-data-dir=<绝对隔离目录>`。未来隔离目录应放到仓库外；若仍放在仓库内，
必须先有 ignore 规则。

## 七、下一步行动

### 真实语音引擎与默认设备麦克风闭环已完成，剩余真人/环境/产品范围待决定

1. 是否只维护私有个人工具，还是未来要公开分发含模型的产品。
2. 直播时控制面板是否必须对观众不可见。
3. 下一步在真人语音、多设备/拔插、噪声/距离、长时连续对话和稳定性上扩展
   语音验收，再决定是否扩展关系窗口外幂等或瞬时写失败补偿。

### 后续建议顺序

1. **[交付分支已完成并提交] 安全和仓库卫生：** 隔离目录 ignore、endpoint
   与密钥绑定、启动失败收敛。
2. **[交付分支已完成并提交] 状态与持久化：** 配置串行提交、模型偏好主进程
   权威、历史角色所有权、`memory.json`、`config.json` 与单角色关系记录
   schema、损坏备份、关系最近 128 个请求 ID 的有界幂等和聊天成功回合投影
   已落地；关系窗口外策略和瞬时写失败补偿仍需按严格保证需求再决定。
3. **[交付分支已完成并提交] 异步生命周期：** 聊天/设置/清空/STT 受理与
   取消终态、STT 会话代际、renderer 语音结果排队，以及 TTS/STT 启停、取消、
   所有权和有界退出已落地；真实 Electron 注入见下一项，五套实际
   GPT-SoVITS 权重和 Faster Whisper 闭环已由 `smoke:voice` 验证。
4. **[交付分支已完成并提交] 自动门禁：** 模型引用完整性、Python 语法检查、
   `npm run check` 串联和构建后的隔离 Electron 生产冒烟已落地并本地验证；
   CI 工作流已更新，PR #3 的 push/pull_request 两次 Windows 运行均已通过。
5. **[交付分支已完成并提交] 真实故障注入：** 配置/关系 schema 恢复、聊天
   跨重启上下文隔离、模型请求阻断同族回退、跨文件错配启动、慢 SSE 取消
   与恢复、真实原子写屏障成功/失败、STT 旧代际、外部 TTS/STT 存活、真实
   Python 解释器受控提前退出、启动挂起终止及运行中服务忽略退出命令后的强制
  终止、TTS 启停交错和端口复用共 15 个场景已完成并普通/CI 双次通过；CI
   已追加 `fault:electron`，PR #3 的两次 Windows 运行均已通过。
6. **[交付分支已完成并提交] IPC 与媒体边界：** 全部通道统一校验可信主帧
   和运行时参数，媒体权限仅允许 audio，打包态忽略开发 URL；已通过自动测试、
   完整门禁、生产冒烟和十五类故障注入，并另行以 `smoke:microphone` 验证
   本机默认设备真实权限与录音；多设备和安装包仍未验证。
7. **[交付分支已完成并提交] renderer 私有 persona 隔离：** 新增轻量
   `characterFamilies.ts`，`modelCategories` 不再经 `characterProfiles` 导入
   persona；新增 `check:bundle` 门禁并纳入 `npm run check` 与 CI，该阶段 48 个
   测试文件、347/347 通过，产物确认 96 条私有 persona 文本缺席。
8. **[交付分支已完成并提交] 偏好模型回退与 Live2D 边界：** 偏好模型损坏时
   仅在当前角色族内按“偏好、角色默认、同族其他模型”回退并经 `model:commit`
   持久化，成功偏好不重复提交、全失败不跨族；模型只允许主按钮拖动，resize
   会把旧位置夹回视口。该阶段 48 个测试文件、354/354 项通过，生产冒烟和十类
   故障注入再次通过；随后新增的 CDP 模型请求阻断场景覆盖真实 Electron 回退
   提交与历史保留，仍无真实物理输入验收。
9. **[交付分支已完成并提交] 完整 CSP：** 生产严格策略、开发态 Vite 兼容
   策略、构建产物精确核对和 Electron 内联脚本拦截探针均已落地；接入官方
   `@pixi/unsafe-eval@6.5.10`，没有在生产 CSP 开放 `'unsafe-eval'`。当前
   49 个测试文件、358/358 项通过，随后故障套件扩展至 15 个场景并通过。
10. **[交付分支已完成并提交] 真实语音引擎闭环：** `smoke:voice` 已用五套
    GPT-SoVITS 权重和 Faster Whisper `large-v3-turbo` 完成真实 Electron
    TTS→播放→WAV IPC→STT，并确认 TTS 停用和 Electron 退出后的 PID 清理；
    该命令本身仍不经过麦克风。
11. **[交付分支已完成并提交] 真实麦克风声学输入：** `smoke:microphone`
    以独立系统播放器输出真实 GPT-SoVITS 固定句，生产 Electron 通过页面合成
    事件触发真实 `getUserMedia({audio:true})`、48 kHz 单声道设备、
    `MediaRecorder` Opus、IPC 和 Faster Whisper，得到完整固定句并验证轨道、
    托管 PID 和临时目录清理。它是页面合成输入而非物理按键，也未覆盖真人、
    多设备、噪声、距离或长稳。
12. **[交付分支已完成并提交] Win32 系统级指针输入：** 隔离生产 Electron
    通过系统命中和样式切换完成模型右键、控制面板拖动/缩放/关闭、过程外
    拦截、释放后穿透恢复及后台 WinForms 窗口实际点击；详见
    `docs/acceptance/2026-12-20-system-pointer-input.md`。它不是人类手持
    硬件鼠标或触控操作验收。
13. **[交付分支已完成并提交] 26 套模型逐套渲染与首条动作：** 新增
    `smoke:models`，在隔离生产 Electron 中逐套加载、核对运行时 motions/
    expressions 与模型 JSON 数量、解码截图可见像素并播放首条动作，26/26
    通过；详见 `docs/acceptance/2026-12-20-model-visual-smoke.md`。
14. **[交付分支已完成并提交] 全部 motions/expressions 采样帧：**
    新增 `smoke:models:full`，逐条启动 2534 条 motion 规格、应用 696 个
    expression 并检查 3230 个裁剪可见帧，26/26 模型全部通过；实现提交为
    `ffa7cfe`，文档随交付分支提交；详见
    `docs/acceptance/2026-12-20-full-model-visual-smoke.md`。未覆盖每条动作
    完整时长、完整转场逐帧质量、主观画质或长稳。
15. **下一步真实 LLM 与语音验收：** `smoke:persona` 已用 OpenCode Go 的
    `deepseek-v4.1-flash` 完成五角色原三场景 25/25（2026-12-29）以及新增
    `long-multi-turn`、`role-boundary` 35/35（2026-12-30）真实样本及人工
    复核；两次运行累计 60/60。仍需更多情绪/任务、更长或跨会话对话、其他
    模型与 Provider 的扩展验证。语音侧已完成同一音色 12 轮默认 soak、30 轮
    扩展复验和基础进程内存采样；仍需真人语音、多设备/噪声/距离、数小时
    连续输入、趋势/泄漏阈值分析、主观音质、逐字准确率统计以及可映射的
    长时间 GPU/显存稳定性验收。
16. **产品与发布：** 只有明确要求后才做双窗口隔离、安装器、更新、签名、
   LFS 或分发；模型许可证是前置条件。

保留现有小型 Electron、主进程独占、原子 JSON、关系成功-only、请求 generation
和模型最新请求获胜等设计。不建议整体重写或引入数据库/通用框架。

## 八、新对话启动方式

建议第一条消息：

> 先读取 `AGENTS.md` 和 `HANDOFF.md`，再核对当前 Git 状态与差异。不要读取旧
> worktree 或真实 `%APPDATA%` 数据。先区分工作区已修复项、历史记录、未修复
> 风险和待决产品事项，再按当前任务继续。

建议阅读顺序：

1. `AGENTS.md`
2. `HANDOFF.md`
3. `docs/decisions.md` 第 25 节
4. `docs/troubleshooting.md` 第 19-25 节
5. `docs/architecture.md`
6. `docs/feature-status.md`
7. `docs/acceptance/2026-12-20-real-voice.md`
8. `docs/acceptance/2026-12-20-real-microphone.md`
9. `docs/acceptance/2026-12-20-system-pointer-input.md`
10. `docs/acceptance/2026-12-20-model-visual-smoke.md`
11. `docs/acceptance/2026-12-20-full-model-visual-smoke.md`
12. `docs/acceptance/2026-12-02-relationship-memory.md`
13. `docs/acceptance/2026-12-22-persona-smoke.md`

`docs/superpowers/specs/` 和 `plans/` 只用于追溯历史。

## 九、不要重复踩的坑

- 不要把仍未实施的复盘建议或旧验收描述成已实现修复。
- 不要把 `da43753` 当成包含工作区标题修复或第一阶段修复的提交；这些改动
  已通过 PR #3（合并提交 `b6d6a30`）进入 `main`，包括 `ff5b34a` /
  `ea762b1` 及其后续文档提交。
- 不要再说 API Key 未绑定 endpoint 或启动失败没有顶层退出收敛；它们已在
  PR #3 中修复、提交、合并并验证。
- 不要把 CDP/DOM 验收当成真实物理鼠标穿透。
- 不要把 Win32 `SetCursorPos`/`mouse_event` 的系统级命中和点击穿透证据写成
  人类手持物理鼠标或触控硬件验收；它证明 OS 输入链路和后台实际点击，但仍
  需保留人工硬件回归边界。
- 不要把 `smoke:models` 的像素统计和首条动作说成全部 motions/expressions
  的逐条视觉验收，也不要把运行时 expressions 元数据数量说成逐条已播放；
  全量逐项状态与单帧可见性以 `smoke:models:full` 为准。也不要反过来说
  全量模式已经验证每条 motion 完整时长、完整转场逐帧质量、主观画质或长稳。
- 不要把损坏关系恢复说成启动时立即写回；当前是内存空记录，首次成功提交
  才生成新文件。
- 不要把角色切换清空聊天历史改成清空关系记忆。
- 不要把最近 128 个 `completedRequestIds` 的有界幂等说成无限期完整幂等；
  旧 `lastCompletedRequestId` 仅用于加载迁移，新写入不再保存。
- 不要把配置的“字段类型非法”与“数值越界”混为一谈：前者按损坏备份并恢复
  默认配置，后者仍按既有迁移规则回退并写回；单角色关系记录损坏只重置该角色，
  不是清空整个关系文件。
- 不要再说聊天失败提问会污染后续 LLM 上下文，或裁剪会拆开问答对；失败
  用户消息只保留在展示历史，`loadTurns()` 投影完整成功回合，上下文按完整
  回合裁剪。该路径已有隔离 Electron 双启动展示与后续 LLM payload 验证，
  但仍不代表真实生产 LLM 的多轮质量或物理输入验收。
- 不要再说设置取消无终态、清空与发送无受理顺序、STT 不绑定代际或 TTS/STT
  只靠端口判断自有进程；这些已在工作区实现并有自动化覆盖和真实 Electron
  注入。写屏障成功/失败、启动挂起后的禁用/超时及运行中服务忽略退出命令后的
  强制终止、端口复用和启停交错均已有真实写入/真实 Python 进程证据；播放超时
  也已发送 `voice:stop`。五套实际 GPT-SoVITS 权重与 Faster Whisper 已由
  `smoke:voice` 完成真实引擎闭环，`smoke:voice:soak` 另完成单音色 12 轮
  默认与 30 轮扩展重复闭环、基础进程内存采样；`smoke:microphone` 已另行
  验证本机默认设备的真实权限与 Opus 声学输入。三者都不要外推为真人、
  多设备/噪声、逐字准确率、主观音质、数小时稳定性或 GPU 显存稳定性验收。
- 不要为了消除 Live2D classic script warning 擅自改加载模式。
- 不要把 `smoke:persona` 的自动结构检查写成完整人格验收通过；当前已有
  OpenCode Go `deepseek-v4.1-flash` 五角色五场景 60/60 真实样本和人工复核
  （2026-12-29 原三场景 25/25 与 2026-12-30 新增两场景 35/35，分两次运行），
  但它只是单模型固定场景证据，不能外推到长对话、其他模型或 Provider。也不要
  把公开端点的 HTTP 400/502/限流或缓存旧成功写成五角色真实样本证据。
- 不要再说 IPC 缺少统一 sender/参数校验、媒体权限放行 video/unknown 或
  打包态接受 `ELECTRON_RENDERER_URL`；这些已在工作区修复。真实麦克风权限
  与 MediaRecorder 已由 `smoke:microphone` 在本机默认设备通过一次，但不要
  外推为多设备、安装包或真实物理按键验收。
- 不要再说静态 persona 会进入 renderer bundle；当前 renderer 只经轻量
  `characterFamilies.ts` 做模型分组，`check:bundle` 已确认 3 个产物文件不含
  96 条私有 persona 文本。不要通过删除门禁标记或复制 persona 文本来绕过。
- 不要提交 `.manual-userdata-*`、运行 JSON、API Key、模型权重或训练音频。
