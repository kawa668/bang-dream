# 项目长期记忆与开发规则

## 项目目标

本项目是一个 Windows Electron 桌面 Live2D 角色应用，核心用途是：

- 在透明、置顶、鼠标穿透的窗口中渲染 Live2D 角色。
- 通过模型右键面板统一进行聊天、语音、AI 设置、角色和动作操作。
- 通过 OpenAI 兼容接口进行文字聊天。
- 通过 GPT-SoVITS 进行语音合成，通过 Faster Whisper 进行语音识别。
- 根据聊天情绪触发 Live2D 动作/表情。
- 让模型画面可被 OBS 窗口捕获，用于直播输出。

当前仓库：`https://github.com/kawa668/bang-dream.git`

历史 review-hardening 基线：`v0.1.0-review-hardening`，对应提交
`6d0de4172194ffb5d16ab0dc6f7b7bff4352ae18`。

当前 `main` 已合并 PR #2（`da43753cbc7cab59fd76375812ff2a134784ef44`）、
PR #3（`b6d6a30981fb7828e1f9a70a24446cc6cd63a13a`）和 PR #4
（`dd221e86ef542f11d3b790d29590b20be5705b88`）、PR #5
（`26c8b1f5e650d2d855e43e11ed725e0bc53cb50c`）、PR #6
（`b8732ce6d25f018fbf8dbe670ac0d7c898b6429f`）、PR #7
（`6e9991d3565687e1abdf81cea90349019de4d9b1`）、PR #8
（`7d0ee3b81fde4f5ee38ff439e9772c492d556f9e`）和 PR #9
（`b33b95c9fb29941c6efde295db78f38a04c65aa7`）、PR #10
（`43ce5d4081bde04ef4608431bdab7e5e71a9be3b`）、PR #11
（`7126e09f9670db6b3d08b86a3cf17696256c5a1f`）、PR #12
（`9ad1327cc8e3da8f32e9a7eefae6a8511df24f78`）和 PR #13
（`18071995e1786f6a3cbf2423b1223131e0380223`）。PR #3 合并后的
Windows 测试清理竞态已由关系提交收敛等待和确定性 gate 回归修复，PR #4
将该修复带入 `main`；PR #5 合入 26 套模型全量 motions/expressions
采样帧验收；PR #6 合入 GitHub Actions Node.js 24 运行时升级与故障注入
条件等待稳健性修复；PR #9 合入真实 LLM 人格场景 smoke 工具与 OpenCode Go
三场景验收；PR #10 在其上合入五步多轮与提示词/身份边界两个场景；PR #8
合入真实语音重复 soak 与受控进程资源采样；PR #13 合入 STT 启动/转写
超时边界与真实 Python 故障注入时序稳定性修复。当前 `main` 测试为
50 个文件、369/369 项。
旧 detached worktree 中的 `2a1c236` 不是当前主线。

## 当前技术栈

已安装的实际版本以 `package.json` 和 `node_modules` 为准。当前核验到：

- Electron `37.10.3`
- electron-vite `3.1.0`
- TypeScript `5.9.3`
- Vitest `3.2.7`
- PixiJS `6.5.10`
- `pixi-live2d-display` `0.4.0`
- `@pixi/unsafe-eval` `6.5.10`
- Node.js `24.18.0`
- npm `11.16.0`

项目没有 Windows 安装器、自动更新或 CI 发布流水线。`out/` 是构建输出，
不是发布安装包。

## 长期架构

- `src/main/`：Electron 主进程，负责窗口、配置、持久化、IPC、LLM、
  TTS、STT 和子进程生命周期。renderer IPC 注册集中在 `ipcHandlers.ts`，
  `index.ts` 负责启动和服务装配。
- `src/preload/`：通过 `contextBridge` 暴露最小化的 `window.api`。
- `src/renderer/`：渲染进程，包含 Live2D 画布和模型右键控制面板。
- `src/shared/`：角色、音色、模型、聊天、情绪和请求 ID 等共享类型/逻辑。
- `src/shared/characterPersonas.ts`：五个深度人格的结构化事实和关系阶段
  互动方式；最终组装 System Prompt 和动态关系事实由主进程使用，不通过 IPC
  暴露给 renderer。renderer 只导入轻量的 `characterFamilies.ts` 与
  `modelCategories.ts`，不导入 `characterProfiles.ts` / `characterPersonas.ts`；
  `npm run check:bundle` 扫描构建产物，当前 96 条私有 persona 文本均不在
  renderer bundle 中。
- `src/main/config.ts`：配置默认值、当前值权威、串行语义提交、旧字段迁移、
  加载时容器与字段类型校验、损坏配置备份、API Key 加密绑定和配置视图。
- `src/main/chat/relationshipMemoryStore.ts`：按角色保存轻量关系记忆，
  负责串行原子写入、最近 128 个已完成 `requestId` 的有界幂等、旧单字段
  迁移、记录 schema 校验、根文件或单角色损坏备份；窗口外不保证去重。
- `src/main/chat/relationshipExtraction.ts`：只提取有界关系事实，拒绝凭据、
  健康/医疗事实和明显指令或角色冒充内容。
- `src/model/`：将 Live2D 原始资源整理为 Cubism 2 `model.json`。
- `scripts/`：模型准备脚本和 Faster Whisper ASGI 服务。
- `tests/`：Vitest 测试，按 chat、voice、renderer、main、shared 分层。

当前没有独立控制台窗口。早期文档提到的 `control.html` / `control.ts`
不是当前实现的入口，不能作为现状依据。

## 必须遵守的长期规则

1. 以当前源码、测试和 Git 状态为准，不根据旧计划或旧状态文字推断功能已完成。
2. API Key 只能由主进程使用系统安全存储处理，不得写入源码、日志、测试快照或
   渲染进程持久化数据。
3. LLM、TTS、STT 和文件持久化默认由主进程负责；renderer 通过 preload/IPC
   访问。
4. 角色、音色、系统提示词和聊天历史采用当前确定的一一绑定规则。切换角色会
   清空聊天历史，这是已经确认的业务规则，不要擅自改变；轻量关系记忆按角色
   独立保存，清空聊天历史或切换角色不得清除它。
5. 聊天事件必须使用 `requestId` 和会话 generation 隔离；旧请求的迟到事件不能
   进入新角色或新会话。
6. JSON 配置、聊天历史和关系记忆必须经过串行队列与原子写入，不得直接覆盖
   唯一有效文件。读取时执行运行时 schema 校验；根结构或字段类型非法时先备份
   再恢复，单角色关系记录损坏不得静默覆盖。
7. 修改异步取消、超时、语音队列或子进程退出逻辑时，必须同时验证正常完成、
   主动取消和失败路径。
8. 手动启动应用进行数据验收时，必须使用 Electron
   `--user-data-dir=<绝对目录>`，不要只改 `%APPDATA%`。真实用户目录是
   `C:\Users\34328\AppData\Roaming\live2d-mutsumi-streaming`，不得读取或提交
   其中的配置内容。
9. 不要提交 GPT-SoVITS 权重、Whisper 模型、训练音频、API Key 或其他大体积/
   私密运行资源。
10. 不要为了消除构建警告而随意改变 Live2D classic script 或模型资源加载方式；
    相关改动必须做生产启动和 OBS 回归。
11. 关系记忆只在主进程读写，不通过 preload/IPC 暴露给 renderer。只有当前
    generation 的成功非空回复可以提交计数；错误、空回复、取消、过期和重复
    requestId 都不得提交。关系事实限制在单个标点边界内，并拒绝凭据、健康/
    医疗事实和明显的提示词注入；错误 reporter 抛异常不得破坏后续提交队列。
   当前每角色持久化最近 128 个已完成 `requestId`，窗口内阻止乱序重放、并发
   同 ID 和跨重启重复；旧 `lastCompletedRequestId` 只在加载时迁移。超出窗口
   的旧 ID 不保证去重，不能把该有界窗口表述为无限期幂等。
12. 透明、鼠标穿透窗口的自动化验收必须区分“CDP/DOM 状态与事件验证”、
    “Win32 系统级指针输入验证”和“人类手持物理设备/硬件输入验证”。CDP 能
    证明 renderer、preload、IPC 和持久化链路，但不得替代系统命中、样式切换
    和 click-through 验证；`SetCursorPos`/`mouse_event` 经 Windows 命中测试
    及后台窗口实际收到点击可形成系统级证据，但不得写成人类手持鼠标、触控板
    或触摸屏验收。需要硬件结论时仍必须另做人工实机回归。
13. 持久化当前角色恢复时，控制面板顶部角色标题、模型/音色选择、AI 页当前
    角色和聊天会话必须使用同一角色状态；不能保留静态默认标题。
14. 当前工作区可能包含尚未提交的修复和验收资料。阶段记忆必须区分
    `main` 提交、工作区源码、历史验收记录和未实施建议；复盘发现的问题在
    源码修复并验证前始终标为“未修复/待决定”。
15. API Key 必须与获准接收它的 endpoint origin/凭据档绑定。仅修改 Base URL
    不得让旧密钥自动随请求发往新地址。当前 `config.json` 使用
    `apiKeyOrigin` 保存绑定；旧配置在加载时绑定到当时持久化的 Base URL origin，
    修改为不同 origin 且密钥留空会清除旧密文，重新输入后绑定新 origin。
    修改配置与 LLM Provider 时必须保留同源/跨源和迁移测试。
16. 当前角色、模型偏好、音色、LLM 设置和聊天会话必须只有一个持久化权威。
    禁止由 renderer `localStorage`、主进程全局配置、TTSManager 和会话控制器
    各自合并完整旧快照并独立提交。当前 `ConfigService` 已持有当前配置并通过
    串行 `commit(update)` 生成新版本，LLM、角色和语音更新都基于最新值提交；
    `currentModel` 也已并入 `config.json`，renderer 启动时读取该配置并清理
    旧的 `control-panel.model` 键。模型先完成加载预检，再通过
    `model:commit` 等待主进程提交；提交失败或最新请求被取代时会恢复已提交
    画面和 UI，同一角色换装保留会话，跨角色切换仍清空聊天历史。
17. 聊天文件与角色配置必须能识别错配。角色切换即使跨文件保存，也不得在
    重启后用新角色挂载旧聊天历史；展示历史与发送给 LLM 的上下文必须分开
    建模。当前 `memory.json` 使用 `version: 2`、`characterId`、`entries`，
    每条内部记录带 `turnId`；角色不符会备份为 `.other-character-*` 并恢复
    空历史，旧裸数组/v1 文件在加载时迁移绑定当前角色。`load()` 保留失败或
    取消的用户提问用于展示，`loadTurns()` 只投影同一 `turnId` 配对的完整
    成功回合；`ConversationManager` 只保存完整回合并按完整回合裁剪，失败、
    空回复和取消不会泄漏进后续 LLM 上下文。
18. 由应用启动的 TTS/STT 子进程必须能证明所有权，启停、切音色、播放和退出
    必须按代际串行；探测、取消和终止等待必须有期限，不能只凭端口响应认定
    子进程身份。当前管理器保留自有进程句柄，后续探测不会把已启动服务改成
    外部服务，退出请求和启动等待受超时限制，进程重启后清空旧音色缓存；
    外部端口服务不会被停止。该路径已有自动化证据和真实 Electron 下的外部
    服务、真实 Python 解释器受控提前退出、启动挂起终止及运行中服务忽略退出
    命令后的强制终止、端口复用和启停交错注入；实际 GPT-SoVITS/Faster Whisper
    依赖、权重与模型加载仍需专项故障注入。启动 Promise 绑定启用代际，停止
    操作只等待受理时快照的旧启动，不会误等后来创建的新启动；播放等待超时
    现在也会发送对应的 `voice:stop`，避免主进程已报超时而 renderer 继续播放。
19. 直播输出是否必须对观众隐藏控制面板仍是待确认产品决策。单窗口下打开面板
    会进入同一 OBS 窗口画面；在确认前不得基于审查建议直接改成双窗口。
20. 解包模型的授权范围是发布门禁。历史设计记录仅限个人使用；在确认可分发
    许可前，不得制作公开素材包、安装器或镜像发布。测试用户目录必须放在仓库
    外；当前 `.gitignore` 已排除 `.manual-userdata-*/`，这些目录仍不得进入
    Git。
21. `smoke:persona` 是依赖外部 OpenAI 兼容服务或用户自备凭据的可选本地
    验收，不加入默认 `check` 或 CI。默认公开无密钥端点可能受限流、模型下线
    或网络波动影响；密钥只能通过 `--api-key-env` 指定的环境变量读取，不得
    写进命令行、日志或文档。脚本自动检查非空、内部提示词标记、错认角色、
    内部指令片段、角色冒用、低情绪控制措辞、技术关键词、三步与五步事实
    回忆，以及提示词泄露/身份切换拒绝；人格区分度、自然度、技术正确性和
    共情质量仍须人工复核，不构成完整人格验收。要求流式或
    `x-opencode-session` 的服务须显式传 `--streaming` / `--session-header`。
22. `smoke:voice` 是依赖仓库外 GPT-SoVITS/Faster Whisper 运行时、权重、训练
    参考音频和 GPU 的可选本地验收，不加入默认 `check` 或 CI。它验证
    TTS→播放→WAV IPC→STT 引擎闭环与托管 PID 退出，不等于经过真实
    `getUserMedia`/`MediaRecorder` 的麦克风验收，也不证明逐字转写准确率、
    主观音质或长时间稳定性。STT 回到 `idle` 但无 `stt:result` 可能是空转录，
    必须按失败处理。`smoke:voice:soak` 复用同一 engine 闭环，在同一隔离
    Electron 中顺序执行可配置轮次并可采样 Electron/托管 Python 进程内存；
    它不建立泄漏阈值，GPU 计算显存可因 `nvidia-smi` 无法映射 PID 而报告
    `n/a`，短轮次结果不得表述为长时间稳定性或真人/多设备/噪声验收。
23. 聊天、清空、设置更新和 STT 必须遵守受理顺序与会话代际。`send` 经会话
    队列受理，清空/设置/切角色取消在途回复时必须发 `chat:cancelled` 终态；
    renderer 在收到终态后恢复输入。STT 结果绑定捕获的会话代际，旧代际结果
    不得自动发送；语音对话结果必须等待当前回复结束后再发送，不能绕过忙碌锁。
24. 全部 renderer IPC 入口必须先校验可信输出窗口主帧，再按运行时类型和有界
    长度解析参数。子帧/未知 sender 的 `send` 忽略、`invoke` 拒绝；布尔值不得
    隐式转换，窗口矩形必须由有限数值组成且宽高非负，请求/模型/播放 ID、聊天
    文本和音频字节必须有上限。媒体权限只允许可信主帧的 `audio`，拒绝 video、
    音视频组合、unknown 或缺失字段；打包态忽略 `ELECTRON_RENDERER_URL`，
    开发 URL 只在未打包调试运行时使用。
25. renderer 只能导入轻量角色族、模型分类和图标映射，不得经共享模块间接导入
    私有 persona 文本。修改角色或模型映射后必须让 `npm run check:bundle`
    检查生产构建的 `out/renderer/index.html`、JS 和 CSS；门禁失败时修正依赖
    边界，不得通过删减扫描标记或复制 persona 文本到 renderer 绕过。
26. `smoke:microphone` 是依赖本机 Windows 默认输入/输出设备、GPT-SoVITS/
    Faster Whisper 运行时、权重、参考音频和 GPU 的可选本地验收，不加入默认
    `check` 或 CI。它在系统现有授权下通过页面合成事件驱动真实按钮处理逻辑，验证真实
    `getUserMedia`、`MediaRecorder` Opus、轨道释放、IPC、Faster Whisper 和
    托管 PID 退出；独立系统播放器输出真实 GPT-SoVITS 声源，避免 Electron
    自身回放被默认回声消除抑制。该证据不等于真人语音、不同设备或噪声环境、
    长时间稳定性、逐字准确率、主观音质或真实物理鼠标/按键验收。
27. `smoke:models` 与 `smoke:models:full` 都是依赖可见桌面 WebGL 的可选
    程序验收，不加入默认 `check` 或 CI。`smoke:models` 快速逐套驱动现有
    模型按钮，核对唯一运行时 `Live2DModel`、运行时 motions/expressions
    与各 `model.json` 一致、透明页面截图含足量彩色可见像素，并播放一套
    模型的首条现有动作。`smoke:models:full` 另逐条强制启动全部 motion 规格、
    逐个应用全部 expression，核对运行时加载与当前索引，并为每一项检查
    裁剪后的可见采样帧；不得把该采样证据表述成完整时长播放、逐帧无穿模、
    主观画质、长稳、OBS 像素或物理/人类硬件输入验收。

## 已确认的交互约束

- 输出窗口保持透明、全屏、置顶、无边框且 `resizable: false`。
- 右键面板支持拖动和右键面板自身缩放，不改变输出窗口大小。
- 面板位置不持久化，每次打开按当前模型位置智能放置；面板不跟随模型移动。
- 面板位置/尺寸变化期间，鼠标穿透必须继续被拦截；关闭后恢复原有穿透逻辑。
- 输入框、文本域、下拉框和 contenteditable 内的数字键不得触发模型切换。

## 常用验证

```powershell
npm run typecheck
npm run check:models
npm run check:python
npm run test
npm run build
npm run check:bundle
npm run check
npm run smoke:electron
npm run smoke:models
npm run smoke:models:full
npm run fault:electron
npm run smoke:persona
npm run smoke:voice -- --voice 若叶睦
npm run smoke:voice:soak -- --voice 若叶睦
npm run smoke:microphone -- --voice 若叶睦
```

Windows 沙箱内构建可能因 `out/` 删除触发 `EPERM`；这不是代码失败。遇到该
错误时，应在受控的沙箱外重跑完整检查，并记录证据。

主线基线完整验证（2026-12-02，`da43753`）：

- TypeScript 类型检查通过。
- 45 个测试文件，245/245 项测试通过（标题同步修复后的工作区复验）。
- Electron 生产构建通过。
- PR #2 已合并到 `main`；远端 Windows `Check` 运行 `46400180716` 记录为
  成功。
- 隔离生产环境已实际渲染透明窗口和 Live2D，并完成关系记忆成功计数、3/12
  阶段推进、五角色隔离、跨重启恢复、清空聊天历史后保留和失败不提交的验收。
- 新隔离实例已完成损坏关系文件恢复提示、备份、后续成功提交写回和再次重启
  加载验收。恢复时先在内存中恢复空记录，新文件由首次成功提交生成，不是启动
  时立即写回。
- 重启角色标题不同步的 P2 缺陷已修复，并通过墨提斯隔离生产重启及切回若叶睦
  的 CDP/DOM 验收；真实物理输入仍不在该证据范围内。
- OBS 32.2.1 已重新识别 `[electron.exe]: 若叶睦 Live2D`，窗口采集预览实际显示
  模型。真实物理右键自动化仍受透明窗口命中限制，未形成通过证据。
- 无 API Key 公开端点的 15 个单轮盲评样本均正确归属；低情绪、技术问题和
  多轮连续性仍未验证。
- 真实语音/TTS/STT、真实物理鼠标穿透和 26 套模型逐套验收本轮未完成。
- 仍存在 `vendor/live2d.min.js` classic script 打包警告。

2026-12-18 阶段复盘只读验证（工作区仍非干净状态；以下为当时记录）：

- `npm run typecheck` 通过。
- `npx vitest run --no-cache`：45 个测试文件、245/245 通过。
- 未重跑生产构建和隔离生产 GUI，避免把只读复盘变成新的构建/验收阶段。
- 已确认但未修复的风险包括：API Key 可随 Base URL 变更转发、配置多源并发
  覆盖、角色切换跨文件崩溃窗口、启动失败后占住单实例锁、聊天/STT 终态与
  代际缺口、托管语音进程启停与所有权竞态、关系 `requestId` 仅相邻去重，以及
  `.manual-userdata-*` 未忽略。详细记录以 `HANDOFF.md` 为准。

2026-12-18 工作区继续实施第一阶段（尚未提交；以下为当时状态）：

- `.gitignore` 已排除 `.manual-userdata-*/`；五个现有隔离目录仍保留在磁盘，
  不读取内容、不提交。
- LLM 配置已保存 `apiKeyOrigin` 并与 `apiKeyEncrypted` 一起校验；同 origin
  改路径保留密钥，跨 origin 留空自动清除旧密文，重新输入后绑定新 origin。
  设置页会提示旧密钥已被解除。
- 启动任务已通过顶层收敛处理拒绝：记录错误、显示启动失败对话框并调用
  `app.exit(1)`；日志或对话框自身抛错不会阻止退出与锁释放。
- 该阶段 `npm run typecheck` 通过；`npx vitest run --no-cache` 为 46 个测试文件、
  253/253 通过；`npm run build` 在受控沙箱外通过，仅保留既有
  `vendor/live2d.min.js` classic-script warning。
- 其余复盘风险仍未修复：配置多源并发覆盖、角色切换跨文件崩溃窗口、
  聊天/STT 终态与代际、托管语音进程生命周期、持久化 schema/完整幂等、
  renderer 静态 persona、IPC 参数与 sender 防御、模型损坏回退、物理输入
  与真实语音验收、OBS 面板隔离决策和模型发布许可。

2026-12-18 工作区继续第二阶段首批修复（尚未提交；以下为当时状态）：

- `ConfigService` 新增当前配置权威和串行 `commit(update)`。会话控制器、
  LLM 设置与 TTS 设置通过语义更新提交，旧完整快照不再互相覆盖；主进程全局
  `appConfig` 镜像已移除。
- `memory.json` 改为 `version: 1`、`characterId`、`entries`；角色切换保存新
  角色后以新角色所有权清空历史。角色错配文件会隔离备份并恢复空历史，旧裸
  数组迁移绑定到当前角色；合法 JSON 中的非法历史条目进入损坏备份路径。
- `npm run typecheck` 通过；`npx vitest run --no-cache` 为 46 个测试文件、
  264/264 通过；`npm run build` 在受控沙箱外通过，仅保留既有
  `vendor/live2d.min.js` classic-script warning。
- 该阶段结束时剩余状态与持久化工作：renderer 模型偏好仍是独立
  `localStorage` 权威，`config.json` 仍缺完整运行时 schema，关系记忆仍只有
  相邻 ID 去重，聊天历史仍混用失败提问与成功回合。

2026-12-18 工作区继续模型偏好主进程权威（尚未提交）：

- `AppConfig` 和 `LLMSettingsView` 新增 `currentModel`；旧配置缺失或与当前
  角色模型族不一致时按角色默认模型迁移，同族换装保留人格和聊天会话，跨
  角色切换仍清空历史。白祥、黑祥和墨提斯在 341 模型族内切换不会重置为白祥。
- renderer 启动从主进程配置恢复模型；旧 `localStorage` 键只做清理，不再
  读取或写入。切换链路改为加载预检后 `model:commit`，主进程失败时回滚到
  已提交模型，最新请求获胜。
- `npm run typecheck` 通过；`npx vitest run --no-cache` 为 46 个测试文件、
  276/276 通过；`npm run build` 在受控沙箱外通过，仅保留既有
  `vendor/live2d.min.js` classic-script warning。

2026-12-18 工作区继续关系请求有界幂等（尚未提交；以下为该阶段验证）：

- `CharacterRelationshipMemory` 用按角色保存的最近 128 个
  `completedRequestIds` 替代单字段 `lastCompletedRequestId`；旧字段在加载时
  迁移，新写入不再产生该字段。
- 窗口内重复 ID 在合并与存储层都不增加计数；串行队列和进行中请求跟踪器
  同时阻止并发同 ID，进行中重复请求不会启动第二次 LLM 调用。测试覆盖
  `A -> B -> A`、并发、跨重启重放、旧字段迁移和窗口裁剪。
- 无效 `requestId` 不提交；窗口外旧 ID 不保证去重，写入瞬时失败仍不自动
  补偿。当前实现是有界幂等窗口，不是无限期幂等。
- `npm run typecheck` 通过；`npx vitest run --no-cache` 为 46 个测试文件、
  283/283 通过；`npm run build` 在受控沙箱外通过，仅保留既有
  `vendor/live2d.min.js` classic-script warning。

2026-12-18 工作区继续配置与关系记录运行时 schema（尚未提交）：

- `ConfigService` 加载时校验已知容器、字符串/布尔/数值字段类型；JSON 语法、
  容器或字段类型非法时备份为 `config.json.corrupt-*` 并恢复默认配置，避免
  `.trim()` 等路径抛出未捕获 `TypeError`。合法类型但数值越界或旧角色/音色/
  模型字段仍按既有迁移规则回退并原子写回。
- `RelationshipMemoryStore` 校验单角色记录的字段类型、非负完成数、时间、
  列表项和请求 ID；根文件损坏仍备份并恢复空记录。单角色记录非法时先复制
  原文件为 `relationships.json.corrupt-*`，只重置损坏角色并保留其他角色；
  启动状态队列显示涉及角色，下一次成功提交才写回净化后的文件。
- `npm run typecheck` 通过；`npx vitest run --no-cache` 为 46 个测试文件、
  285/285 通过；`npm run build` 在受控沙箱外通过，仅保留既有
  `vendor/live2d.min.js` classic-script warning。

2026-12-18 工作区继续聊天成功回合投影（尚未提交）：

- `memory.json` 升为 `version: 2`，展示条目内部保存 `turnId`；`chat:start`
  写入的用户条目与成功 `chat:complete` 写入的助手条目录入同一回合。失败、
  取消和空回复留下的孤立用户记录仍用于展示，但不会进入 LLM 上下文。
- `JSONMemoryStore.loadTurns()` 只投影同一 `turnId` 配对的完整用户/助手
  回合；v1 文件和旧裸数组按相邻成功对迁移，错配文件仍在迁移前隔离。
  `ConversationManager` 改为保存和裁剪完整回合，不拆问答对，待处理用户消息
  只在单次 Provider payload 中临时附加；`ChatManager` 仅在成功非空回复后
  把回合加入上下文。
- `npm run typecheck` 通过；`npx vitest run --no-cache` 为 46 个测试文件、
  290/290 通过；`npm run build` 在受控沙箱外通过，仅保留既有
  `vendor/live2d.min.js` classic-script warning。

2026-12-18 工作区继续异步生命周期治理（尚未提交）：

- `ChatManager` 取消时发出 `chat:cancelled` 非错误终态并丢弃取消后的迟到
  chunk/complete；`ChatSessionController.send` 经串行队列受理，清空、设置
  更新、换角色及 STT 上下文按受理顺序和会话代际隔离。renderer 处理终态后
  恢复输入，并把活跃回复期间到达的语音对话文本排队到 complete/error 后
  发送，取消或清空时丢弃。写盘期间旧会话事件进入屏障：操作失败原样放行，
  成功则丢弃缓冲并只发取消终态，避免旧回复追加到已清空或新角色历史。
- TTS/STT 管理器保留自有进程句柄，后续健康探测不再把自有进程误判为外部
  服务；启动可取消，进程退出后重建并清空音色缓存，外部端口服务不会被停止；
  `requestExit`、启动轮询和退出等待均有超时，Faster Whisper 探测与退出请求
  也带 `AbortSignal` 期限。
- `npm run typecheck` 通过；`npx vitest run --no-cache` 为 46 个测试文件、
  308/308 通过；`npm run build` 在受控沙箱外通过，仅保留既有
  `vendor/live2d.min.js` classic-script warning。

2026-12-18 工作区继续自动化门禁与最小生产冒烟（尚未提交）：

- `scripts/modelReferenceValidation.ts` 与 `check:models` 校验
  `models/manifest.json` 的非空字段、唯一 ID、规范化相对路径，以及每套
  `model.json` 的模型、贴图、物理、动作和表情引用存在且为普通文件；当前
  26 套模型、3334 个文件引用全部通过，拒绝绝对路径、路径穿越和非法字段。
- `scripts/check-python.py` 与 `check:python` 只使用 Python 标准库读取并
  `compile()` `scripts/**/*.py`，不执行或导入 `asr_api.py` 的 torch/FastAPI/
  Faster Whisper 依赖；当前本机 Python 3.12 通过。
- `scripts/smoke-electron.ts` 与 `smoke:electron` 使用系统临时目录创建
  `--user-data-dir`，启动生产构建并通过本机 CDP 检查 renderer 就绪、
  preload/IPC 配置读取、控制面板 26 个模型按钮、Pixi 6.5.10、WebGL 2.0
  上下文未丢失、当前模型与状态，随后请求 Electron 关闭并清理临时目录。
  该冒烟仍是 CDP/DOM/进程状态证据，不是物理右键、鼠标穿透、OBS 像素或真实
  语音验收。
- `npm run check` 现依次执行 TypeScript、模型引用、Python 语法、Vitest 和
  生产构建；`smoke:electron` 独立于 `check`，在构建后运行。当前完整门禁为
  该阶段 47 个测试文件、315/315 项测试通过，生产构建仅有既有
  `vendor/live2d.min.js` classic-script warning；新构建上的隔离 Electron
  冒烟通过。`.github/workflows/check.yml` 已加入 Python、模型引用和构建后
  冒烟步骤，但该工作区改动尚未提交，尚没有新的远端运行结果。

2026-12-18 工作区继续真实 Electron 故障注入（尚未提交）：

- 新增 `scripts/electronHarness.ts` 供故障注入脚本复用，统一仓库外临时
  `--user-data-dir`、生产 Electron 启动、本机 CDP 评估、有界关闭和临时目录
  清理；`scripts/fault-injection-electron.ts` 通过 `fault:electron` 顺序运行
  10 个场景，普通环境和 `CI=true` 各实跑一次通过，临时目录无遗留。
  `scripts/smoke-electron.ts` 仍是独立的冒烟实现。
- 跨文件错配启动：在隔离 userData 中构造 `config.json` 为爱音
  `037_casual-2023`、`memory.json` 仍属于睦；真实 Electron 启动后模型与配置
  保持爱音，renderer 历史为空，旧文件改名为
  `memory.json.other-character-*`，恢复提示可见。这验证的是崩溃窗口留下的
  磁盘状态恢复，不是写入过程中实时杀进程。
- 聊天取消：本地 mock LLM 真实返回持续 SSE，renderer 收到首段后触发清空；
  mock 观察到连接关闭，只出现一次 `chat:cancelled`，之后无迟到
  complete/error，历史为空；随后新消息正常完成，且旧提示未进入下一次 LLM
  payload。该场景只验证流式取消与续聊，写屏障竞态由后续两个场景单独覆盖。
- 写屏障成功路径：在隔离配置中设置 64 MiB 的合法语音模型字段，延长真实
  `writeJsonAtomic()` 写入窗口；检测到 `config.json.<pid>.<uuid>.tmp` 后释放
  mock 的完成事件。配置提交成功，旧回合只发一次 `chat:cancelled` 且迟到
  complete 被丢弃，下一请求使用已提交的新模型，旧提示不进入新 payload。
- 写屏障失败路径：启动后将 `config.json` 替换为目录，使真实原子 rename 失败
  并产生 `EPERM`；在临时文件仍存在时释放完成事件。保存被拒绝，缓冲的
  complete 原样放行，完整回合保留并进入下一次 LLM payload，不产生 cancelled，
  未提交配置不生效。
- 语音代际与外部服务：外部 mock TTS 完成探测/音色加载后停用，未收到
  `/control?command=exit`；延迟的旧代际 STT 结果在清空后被丢弃，新代际结果
  正常送达；Electron 退出后 mock 服务仍健康。外部服务是真实 HTTP 进程，
  但不是应用托管子进程。
- 托管进程提前退出：复制本机真实 Python 解释器到隔离 `runtime/python.exe`；
  TTS 运行受控假 `api_v2.py` 后退出，STT 运行仓库真实 `scripts/asr_api.py`
  并在 `import torch` 时由隔离 `PYTHONPATH` 中的 stub 提前退出。真实 Electron
  在约 2.1 秒内分别观察到 `GPT-SoVITS 启动失败` 和
  `语音识别服务启动失败` 的 error 状态，未等待 5 秒启动超时。它证明的是真实
  Python 解释器子进程的提前退出检测，不是实际 GPT-SoVITS/Faster Whisper
  依赖、权重或 GPU 环境已加载。
- 托管进程启动终止：用真实 Python 解释器运行无限挂起的受控 TTS 脚本，以及
  由 `torch.py` stub 挂起的仓库 STT 脚本；TTS 启动中禁用约 5ms 进入 `off`，
  TTS/STT 启动超时约 1.54 秒进入 `error`。场景在触发前确认 PID 存活，在
  `off`/`error` 后确认对应 PID 已退出。
- 托管进程运行中强制退出：受控真实 Python TTS/STT HTTP 服务响应探测和音色
  命令但忽略 `/control?command=exit`；TTS 启用至 `idle` 后停用约 5.02 秒
  进入 `off`，STT 进入 `transcribing` 后关闭 Electron 约 5.09 秒退出，两者均
  确认 PID 已消失，验证退出等待有界并回退到强制终止。
- TTS 启停交错：发现并修复禁用尚未收敛时立即重新启用错误复用旧
  `startPromise` 的缺陷；启动 Promise 现绑定 `enabledGeneration`，旧代际先
  收敛才允许新进程启动。停止操作改为在受理时快照待取消的启动 Promise 和
  AbortController，避免运行中服务停用后立即启用时误等新启动而耗尽退出超时。
  单元测试覆盖已启动旧进程被终止且新进程存活，以及 500ms 退出等待不被无谓
  耗尽；真实 Electron 用 800ms 延迟探测验证约 0.95 秒内启动新 PID，又验证
  运行中服务禁用并立即启用约 2.07 秒完成替换，最终 `off` 且无错误事件。
- 语音端口复用：托管 TTS/STT 崩溃后由外部 HTTP 服务接管相同端口，TTS 停用/
  重新启用和 STT 后续转录均只访问外部服务，未向其发送退出请求、未重复拉起
  托管进程，Electron 退出后外部服务仍健康。
- 播放超时停止：`ElectronAudioSink` 超时现在发送对应 `voice:stop` 再拒绝等待；
  新增回归测试覆盖 renderer 不会在超时后继续播放。
- `.github/workflows/check.yml` 已追加构建后的 `fault:electron` 步骤，超时
  3 分钟；当前改动尚未提交，仍没有新增步骤的远端运行结果。真实物理输入、
  OBS 像素、逐模型视觉，以及实际 GPT-SoVITS/Faster Whisper 依赖、权重、GPU、
  模型加载仍未验收。

2026-12-18 工作区继续 IPC/媒体边界收口（尚未提交）：

- `src/main/ipcHandlers.ts` 的 17 个 `ipc.on` 和 5 个 `ipc.handle` 现统一
  校验可信输出窗口及主帧；未知 sender 或子帧不进入任何服务调用。新增
  `src/main/security/ipcValidation.ts` 在调用服务前校验请求 ID、模型 ID、
  播放 ID、状态/消息、动作、矩形、布尔开关、音色枚举和 STT 音频。请求/模型/
  播放 ID 上限 128、动作 128、状态/错误消息 1024、聊天文本 32000 字符，
  STT 音频必须为 1 到 32 MiB 的 `Uint8Array`；矩形数值必须有限、坐标绝对值
  不超过 1000000 且宽高在 0 到 1000000。配置保存额外限制 Base URL 2048、
  模型 256、API Key 8192、超时 1000 到 2147483647 的安全整数、历史数为正
  安全整数。
- `src/main/security/rendererPermissions.ts` 将媒体请求限制为
  `mediaTypes` 恰为 `['audio']`、检查限制为 `mediaType === 'audio'`，同时
  保留可信主帧/精确 URL/输出窗口身份条件。`trustedRenderer.ts` 新增
  `resolveDevRendererUrl(isPackaged, envUrl)`；`app.isPackaged` 为真时忽略
  `ELECTRON_RENDERER_URL`，打包路径不再接受开发 URL。
- `tests/main/ipcHandlers.test.ts` 遍历全部 22 个通道拒绝未知 sender 和子帧，
  并覆盖空/超长/错误类型参数、NaN/Infinity/负宽高、非布尔开关、非法音色、
  继承字段和超限 STT 音频；`tests/main/trustedRenderer.test.ts` 覆盖 audio
  放行、video/组合/unknown/缺失拒绝以及打包态开发 URL 忽略；
  `tests/chat/configValidation.test.ts` 覆盖配置字符串/数值上限。
- 该阶段 `npm run check` 通过：TypeScript、26 套模型 3334 引用、Python 语法、
  47 个测试文件 345/345 项测试及生产构建全部通过，仅保留既有
  `vendor/live2d.min.js` classic-script warning。`CI=true npm run smoke:electron`
  通过，证明新的主帧/参数校验未阻断真实 preload/IPC 正常链路；
  `CI=true npm run fault:electron` 十类场景再次通过，临时目录无遗留。
- 本轮没有重新触发真实麦克风授权流程；媒体权限边界只有纯函数自动测试。
  打包态忽略开发 URL 由 `resolveDevRendererUrl` 纯函数验证，尚未制作安装包
  做打包二进制实测。完整 CSP、偏好模型损坏回退、真实语音依赖/权重/GPU 和
  物理输入仍未解决。

2026-12-18 工作区继续 renderer 私有 persona 隔离（尚未提交）：

- 新增 `src/shared/characterFamilies.ts` 承载 `CharacterFamily`、
  `DEFAULT_MODEL_FOR_CHARACTER`、`characterFamilyForModel` 和
  `characterFamilyForCharacter`；`characterProfiles.ts` 继续重导出这些 API
  供主进程兼容，同时保留 persona、默认音色和音色/角色映射。
  `modelCategories.ts` 改为只导入 `characterFamilies.ts`，因此
  `characterPanel -> modelCategories -> characterFamilies` 的 renderer 路径
  不再加载 `characterProfiles -> characterPersonas`。
- 新增 `scripts/rendererBundlePrivacy.ts` 与 `npm run check:bundle`：
  从 `CHARACTER_PERSONAS` 收集长度至少 8 的私有背景、性格、语言、情绪、
  关系阶段、互动、偏好和行为边界文本，扫描 `out/renderer/index.html` 及
  `assets/**/*.{js,css}`。泄露报告只输出角色、字段和长度，不打印提示词正文。
  `npm run check` 在构建后执行该门禁，CI 工作流也加入独立步骤。
- `tests/model/rendererBundlePrivacy.test.ts` 覆盖标记收集和泄露检测；该阶段
  48 个测试文件、347/347 项测试通过。`npm run check` 通过，构建后门禁输出
  `Renderer bundle privacy check passed: 3 files, 96 private persona strings absent`；
  构建仍只有既有 `vendor/live2d.min.js` classic-script warning。
- `CI=true npm run smoke:electron` 与 `CI=true npm run fault:electron`（10 个
  场景）在新构建上通过，临时目录无遗留。构建产物手查确认 persona 文本仍在
  `out/main/index.js`，不在 renderer JS；该门禁覆盖生成产物而不是 CSP 或
  运行时内存隔离，完整 CSP 和偏好模型损坏回退仍未实施。

2026-12-18 工作区继续偏好模型损坏回退与 Live2D 输入边界（尚未提交）：

- `ModelManager.init()` 只在当前角色族内构造候选顺序：已持久化偏好、当前
  角色默认模型、manifest 中同角色族其余模型。偏好模型正常加载时不重复提交；
  同族回退通过现有 `model:commit` 持久化新模型，仍保留会话，不跨角色族回退。
  同族全部加载失败或回退提交失败时继续抛错进入 fatal。
- `Live2DRenderer` 只允许主按钮启动模型拖动；`resize()` 会把旧绝对坐标夹回
  当前视口，避免缩小窗口后模型位置留在视口外。
- `tests/renderer/modelManager.test.ts` 新增 5 项覆盖偏好损坏回退提交、同族
  全部失败不跨族、偏好不在 manifest 时回退角色默认、回退提交失败和正常偏好
  不提交；`tests/renderer/live2d.test.ts` 新增 2 项覆盖位置夹取和右键不启动
  拖动。该阶段完整门禁为 48 个测试文件、354/354 项测试通过，模型引用、Python
  语法、生产构建及 `check:bundle`（3 个文件、96 条私有 persona 文本缺席）
  通过；构建仍仅保留既有 `vendor/live2d.min.js` classic-script warning。
- `CI=true npm run smoke:electron` 与 `CI=true npm run fault:electron`（10 个
  场景）在新构建上通过，临时目录无遗留。偏好模型回退目前由 renderer 控制器
  自动测试覆盖，未增加真实损坏模型资源的 Electron GUI 注入；Live2D 输入边界
  也仍不替代真实物理鼠标验收。完整 CSP、实际语音依赖/权重/GPU、物理输入、
  OBS 面板隔离决策和模型发布许可仍未解决。

2026-12-18 工作区继续完整 CSP（尚未提交）：

- 新增 `src/main/security/contentSecurityPolicy.ts` 和 Vite renderer 插件。
  生产策略为 `default-src 'none'`，脚本、样式、字体和连接仅允许 `'self'`，
  图片允许 `'self' data: blob:`，媒体允许 `'self' blob:`，并禁止内联脚本/
  样式属性、worker、object、frame、base URI 和表单提交；开发态只额外允许
  Vite 所需的内联样式与 `ws:`/`wss:` HMR 连接，仍禁止 `'unsafe-eval'`。
- 为保持严格生产脚本策略，接入与当前 PixiJS 精确匹配的官方
  `@pixi/unsafe-eval@6.5.10`，在创建 Live2D renderer 前调用 `install()`，
  消除 PixiJS 对 `new Function` 的运行时要求；没有在生产 CSP 开放
  `'unsafe-eval'`。renderer 原有内联基础样式已迁入 `panel.css`。
- `npm run check:bundle` 在隐私门禁后继续核对生产 HTML 的精确 CSP 策略；
  Electron 生产冒烟读取实际 meta 策略并注入内联脚本探针，确认其被阻止。
  新增 3 项 CSP 纯函数/实体解析测试，并在 Live2D 测试中确认 Pixi 补丁在
  renderer 创建前安装；当前完整门禁为 49 个测试文件、358/358 项测试通过。
- Vite 内存开发服务器返回预期开发态策略（仅样式和 HMR 连接放宽）；
  `CI=true npm run smoke:electron` 与 `CI=true npm run fault:electron`（10 个
  场景）在生产构建上通过。完整 CSP 已在工作区落地，实际 GPT-SoVITS/Faster
  Whisper、真实物理输入、OBS 面板隔离决策和模型发布许可仍未解决。

2026-12-18 工作区补齐真实 Electron 专项注入（尚未提交）：

- `fault:electron` 扩展到 15 个场景。新增隔离实例写入字段类型非法的合法 JSON
  `config.json`，真实启动回退默认配置、显示恢复提示、保留
  `config.json.corrupt-*`，随后一次合法设置保存重新生成有效配置。
- 新增 `relationships.json` 根和单角色 schema 损坏注入：根非法时整文件隔离并
  显示根恢复提示；单角色非法时保留原始 `.corrupt-*` 副本、只重置损坏角色，
  兄弟角色已保存事实仍进入真实 LLM system prompt，下一次成功回合后才写回净化
  文件。`memory.json` 的失败提问展示与成功-only 上下文投影也完成真实 Electron
  双启动验证：失败提问重启后仍显示，但只有完整成功回合进入后续 mock LLM
  payload。
- 偏好模型回退通过 CDP 在隔离生产实例中阻断 `models/event/model.json` 请求
  触发真实 reload 后验证：当前若叶睦从 `event` 回退到 `casual` 并经
  `model:commit` 写入 `config.json`，恢复提示可见，同角色既有聊天历史继续
  保留。这是真实请求加载失败路径，不等同于磁盘上写入非法模型 JSON 的端到端
  解析故障，也不替代真实物理输入。
- `CI=true npm run fault:electron` 15 个场景通过，临时目录无遗留；此前
  `npm run check` 仍为 49 个测试文件、358/358 项测试通过，模型引用、Python、
  生产构建、隐私和严格 CSP 门禁通过。实际 GPT-SoVITS/Faster Whisper 依赖、
  权重、GPU 推理、真实物理鼠标与语音闭环、OBS 面板隔离决策和发布许可仍未
  解决。

2026-12-20 工作区完成真实 GPT-SoVITS/Faster Whisper 语音引擎闭环（尚未提交）：

- 新增 `scripts/voice-smoke-electron.ts` 和 `smoke:voice`。命令在仓库外临时
  `--user-data-dir` 启动生产 Electron，用本地 mock LLM 触发真实聊天完成，
  由实际 GPT-SoVITS 合成并播放 WAV，renderer 再通过 preload IPC 把收到的
  `Uint8Array` 交给主进程的 Faster Whisper 转录；停用 TTS 和关闭 Electron
  后分别确认自有 TTS/STT PID 退出并清理临时目录。
- 五套音色（若叶睦、千早爱音、白祥、黑祥、墨提斯）均使用固定长句
  `こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。` 逐套通过。
  五份 WAV 分别为 398124、382764、323884、293164、313644 字节；均为合法
  非空 RIFF/WAVE，均得到非空真实 Faster Whisper `large-v3-turbo` 转录并确认
  TTS/STT PID 退出。证据见 `docs/acceptance/2026-12-20-real-voice.md`。
- 脚本仅断言转录包含锚词 `こんにちは`：墨提斯只返回 `こんにちは!`，黑祥
  后半句误识别；不得把非空结果说成逐字准确率或主观音质验收。短句在墨提斯上
  曾得到非静音 WAV 但 VAD 返回空文本，脚本因此使用长句并在 STT `idle` 后
  2 秒无结果时快速失败。
- 真实引擎闭环未经过 `getUserMedia`/`MediaRecorder`；真实麦克风授权、设备/
  噪声、录音压缩、真人语音和长时间 GPU/内存稳定性仍未验收。
- 同阶段 `npm run check` 通过：49 个测试文件、358/358 项测试，26 套模型/
  3334 个引用、Python 语法、生产构建和 renderer bundle/CSP 门禁通过；仍仅有
  既有 `vendor/live2d.min.js` classic-script warning。改动尚未提交，新增命令
  依赖本机外部语音资源，不加入默认 `check` 或 CI。

2026-12-20 工作区完成真实 Electron 麦克风声学输入验收（尚未提交）：

- `scripts/voice-smoke-electron.ts` 增加 `--source microphone` 分派和
  `smoke:microphone` 命令。脚本在仓库外临时 `--user-data-dir` 启动生产
  Electron，先启用真实 GPT-SoVITS 并加载若叶睦音色，再由同一
  `GPTSoVITSProvider.synthesize()` 生成固定句 WAV，由独立 Windows
  PowerShell `System.Media.SoundPlayer.PlaySync()` 从默认扬声器播放。
- 页面内合成 `contextmenu` 和麦克风按钮 `PointerEvent` 驱动现有
  `ChatPanel`：真实执行 `getUserMedia({ audio: true })`、权限处理器、
  `MediaRecorder` 和 `window.api.transcribeAudio()`。脚本确认只请求一次、
  无拒绝、拿到 1 条 48 kHz 单声道 `live` 音轨，录音为
  `audio/webm;codecs=opus`，在 `pointerup` 前未提前停止，停止后轨道被显式
  `track.stop()` 释放，且没有把生成的 WAV 直接送 STT。
- 最近一次通过输出：`sourceBytes=382764`、`recordedBytes=117047`、
  `recordedMs=7239`、`sourcePlaybackMs=6353`、`decodedRms=0.0374`、
  `maxWindowRms=0.1065`、`activeWindows=44`；真实 Faster Whisper 返回完整
  固定句 `こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。`
  并写入聊天输入框。TTS PID `32588` 在停用后退出，STT PID `33836` 在
  Electron 关闭后退出，临时目录清理。
- 诊断确认 Electron 自己 `<audio>` 播放同一 TTS 时，默认
  `echoCancellation/noiseSuppression/autoGainControl` 会把活跃窗口压到 14
  个并让 Whisper 返回空文本；独立系统播放器保留同一生产 DSP 参数后得到
  28 至 44 个活跃窗口和非空转录，因此未为测试修改产品音频约束。外部播放器
  若在录音开始后启动会触发页面 `blur/pointerleave` 并按产品规则停止录音，
  脚本改为先启动播放器并等待就绪，再合成按下事件。
- 这是页面合成 UI 事件驱动、真实设备/权限/编码/推理的声学闭环；不是真实
  物理按键、真人语音、多设备/噪声/距离、长时间稳定性、主观音质或逐字准确率
  验收。同新构建上原有 `smoke:voice -- --voice 若叶睦` 回归通过：
  `bytes=359724`、完整固定句转录，TTS PID `8184` 与 STT PID `35208` 均退出。
- 最新 `npm run check` 为 49 个测试文件、358/358 项测试通过，26 套模型
  3334 个引用、Python 语法、生产构建、3 个 renderer 文件 96 条私有 persona
  文本缺席和严格 CSP 均通过；仍仅保留既有 `vendor/live2d.min.js`
  classic-script warning。完整证据见
  `docs/acceptance/2026-12-20-real-microphone.md`，改动尚未提交。

2026-12-20 工作区完成 Win32 系统级指针输入验收（尚未提交）：

- 在仓库外临时 `--user-data-dir` 启动生产 Electron，使用
  `--remote-debugging-port=62301` 只读 DOM 和模型矩形；系统光标、按钮、命中
  与样式完全由同一受控 PowerShell 进程的 `SetCursorPos`、`mouse_event`、
  `GetWindowLongPtrW`、`WindowFromPoint` 和 `GetWindowRect` 完成，不使用
  CDP 输入注入或页面合成事件。
- 模型中心 `(854,510)` 的窗口扩展样式由外部 `0x80028`
  （置顶、分层、`WS_EX_TRANSPARENT`）切换为拦截态 `0x8`（保持置顶、不含
  透明），系统命中根窗口变为 Electron `3214408`；真实系统右键打开若叶睦
  控制面板。
- 系统左键拖动标题栏后，面板从 `x=1049.59` 移到 `x=1276`；拖动中光标在
  `(1700,1010)`，已位于面板右/下边界 `1696/1008` 之外且不在模型内，样式仍为
  `0x8` 且命中 Electron。释放后恢复 `0x80028` 并命中后台窗口。
- 系统左键通过右下角手柄将面板从 `420×620` 缩为 `320×360`；缩放中光标在
  `(250,150)`，远离面板和模型，样式仍为 `0x8` 且命中 Electron；释放后恢复
  穿透。整个拖动/缩放和关闭期间输出窗口 `GetWindowRect` 始终为
  `0,0,1708,1020`，证明面板交互不改变 `resizable: false` 输出窗口尺寸。
- 系统左键点击关闭按钮后面板 `hidden=true` 且穿透恢复。在 `(120,805)` 创建
  非置顶原生 WinForms 探针窗口后，`WindowFromPoint` 返回探针句柄而非
  Electron；发送系统左键后探针 `MouseDown=1`，验证实际 click-through，而非
  仅检查样式位。
- 最终模型区/外部再次得到 `0x8`/`0x80028`；左右键均未残留。Electron 经
  CDP `Browser.close` 正常退出，调试端口关闭，临时 user-data、截图和探针
  窗口清理完毕。完整结果见
  `docs/acceptance/2026-12-20-system-pointer-input.md`。
- 这是 Windows OS 级系统指针注入证据，补足 CDP/DOM 不能证明的系统命中与
  点击穿透；不是人类手持物理鼠标/触控硬件验收，也不覆盖多显示器混合 DPI、
  26 套模型逐一交互或 OBS 输出像素。本阶段未修改源码，最新完整
  `npm run check` 仍是同一生产构建的 49 个测试文件、358/358 项测试通过。

2026-12-20 工作区完成 26 套模型逐套渲染与首条动作验收（尚未提交）：

- 新增 `scripts/model-visual-smoke.ts` 与可选命令 `npm run smoke:models`，
  复用 `electronHarness` 在仓库外临时 `--user-data-dir` 启动生产构建，默认
  不加入 `check`/CI。
- 脚本逐套点击 manifest 的 26 个现有模型按钮，等待活动按钮、`#panel-model`
  和当前模型动作按钮全集一致；要求 Ticker 中恰有一个切换后的运行时
  `Live2DModel`、有效 `367×459` CSS 包围盒、WebGL 未丢失、无 fatal。
- 脚本从对应源 `model.json` 读取预期数量并与运行时精确比较：26 套
  motions 为 `42..107`、expressions 元数据为 `18..29`，动作按钮数为
  `40..105`，全部逐套一致。
- 通过 CDP `Page.captureScreenshot` 取得透明页面 PNG，并在 renderer 内经
  `data:` 图片与 2D canvas 解码。150% 缩放下截图为 `2562×1530` 设备像素；
  26 套非透明角色包围盒为 `261..417 × 697..803`，最弱指标为
  `minAlpha=130339`、`minOpaque=127893`、`minColor=58822`，较亮像素最少
  `105970`，没有空图或单色剪影通过。
- 脚本逐套点击真实 `.action-buttons button` 首条动作，26 套状态均变为对应
  `动作：<action>`；最终结果为 `models=26, allActions=true,
  tempCleaned=true`。Electron 正常关闭，临时目录 `0` 遗留。
- 当时该快速阶段每套只实播首条动作，尚未覆盖全部 motions 的逐动作视觉与
  696 个 expressions 的逐条应用；运行时 expressions 只验证元数据数量，
  引用文件存在性由 `check:models` 覆盖。新增脚本后 `npm run check` 通过：
  49 个测试文件、358/358 项测试、3334 个模型引用、构建及
  renderer bundle/CSP 门禁全通过。证据见
  `docs/acceptance/2026-12-20-model-visual-smoke.md`。

2026-12-20 交付分支完成全量 motions 与 expressions 视觉验收：

- 在 `smoke:models` 快速模式之外新增可选
  `npm run smoke:models:full`，逐条覆盖 26 套模型的 1303 个 motion group、
  2534 条 motion 规格和 696 个 expression，共 3230 个逐项可见采样帧；
  实现提交为 `ffa7cfe`。
- 全量模式从源 `model.json` 精确核对运行时 group/组内规格/expression 清单；
  每条 motion 经真实 `Live2DModel.motion(group, index, 3)` 启动并核对
  加载、playing、currentGroup/currentIndex，每个 expression 经真实
  `Live2DModel.expression(index)` 应用并核对加载与 currentExpression。
- 模型切换等待绑定切换后的新 `Live2DModel` 对象身份和目标动作按钮全集，
  不再依赖会被 15 秒随机动作覆盖的状态栏文案；快速路径继续逐套确认唯一
  运行时模型、整页透明截图和真实首条动作。
- 每个全量项等待后以模型包围盒加 48 CSS px、0.5 缩放抓取透明 PNG，要求
  alpha≥16 至少 5000 像素、不透明至少 4000、彩色至少 1500、较亮至少 4000，
  包围盒至少 60×150，且 WebGL 未丢失、无 fatal。
- 实际输出：`models=26, motionGroups=1303, motions=2534/2534,
  expressions=696/696, visualFrames=3230, minFrameAlpha=28645,
  minFrameOpaque=27981, minFrameColor=11317, allActions=true,
  tempCleaned=true`。运行后 Electron 进程与隔离临时目录均为 0 遗留。
- 边界仍是每个 motion/expression 启动或应用后的一个采样帧，不证明每条
  motion 播放到自然结束、完整转场逐帧无穿模/裁切、主观画质、OBS 像素、
  真人/多设备/噪声或长时间显存/内存稳定性。详见
  `docs/acceptance/2026-12-20-full-model-visual-smoke.md`。

2026-12-20 交付状态：PR #3 已合并为
`b6d6a30981fb7828e1f9a70a24446cc6cd63a13a`，随后 PR #4 将测试清理竞态修复
合并为 `dd221e86ef542f11d3b790d29590b20be5705b88`；全量模型验收随后经
PR #5 合并为 `26c8b1f5e650d2d855e43e11ed725e0bc53cb50c`；Actions 升级与
故障注入等待稳健性随后经 PR #6 合并为 `b8732ce6d25f018fbf8dbe670ac0d7c898b6429f`。
当前分支完整门禁为 50 个文件、365/365 项。

2026-12-22 交付分支完成 GitHub Actions Node.js 24 运行时升级与 CI 等待稳健性：

- `actions/checkout@v7`、`actions/setup-node@v7`、
  `actions/setup-python@v7` 的公开 `action.yml` 均声明 `node24`；Windows
  工作流完成升级后，原 Node.js 20 action 弃用提示已消失。
- `fault-injection-electron.ts` 的 `waitForAsyncCondition` 默认上限由 12 秒
  提高到 30 秒，`waitForPidFile` 默认上限由 5 秒提高到 30 秒，分别覆盖
  Windows runner 上后台关系文件写回和托管 Python PID 文件启动的偶发慢
  I/O；两个受影响的启动时序断言改按 renderer 事件捕获时间计时，避免把
  测试进程轮询文件延迟计入应用协议耗时。UI 事件 12 秒、mock 请求 8 秒、
  业务阈值、场景断言与失败语义不变。本地类型检查和十五类故障注入通过。
- 修复提交 `a2fea18` 的 push 工作流 `50940612434` 与 PR 工作流
  `50940617593` 均通过，且无 action 运行时弃用 annotations。
- PR #6 合并后的 `main` push 工作流 `50948359268` 通过；PR #6 合并提交为
  `b8732ce6d25f018fbf8dbe670ac0d7c898b6429f`，最新主线以
  `origin/main` 为准。
- 真实 Python 成功启动的 `managed-active-force-exit` 与端口复用故障注入
  场景按共享 Windows runner 的慢启动调整测试配置：`startupTimeoutMs` 和
  `sttTimeoutMs` 与对应就绪事件等待均为 30 秒。故意验证启动超时的 1.5 秒
  场景、强制退出/启停交错业务阈值和失败语义不变；本地类型检查与十五类
  故障注入通过。
- `voice-smoke-electron.ts` 增加 engine 多轮 soak、每轮独立请求 ID 和进程
  资源采样，新增 `smoke:voice:soak`。本地以若叶睦完成 12/12 轮真实
  GPT-SoVITS→播放→Faster Whisper 转写，采样 36 次；托管 TTS/STT PID 均
  退出。该 148 秒、单音色、固定合成语音结果只证明重复回合与基础资源观察，
  不等于长时间稳定性、真人/多设备/噪声、逐字准确率或主观音质验收；GPU
  计算显存采样为 `n/a`。证据见
  `docs/acceptance/2026-12-22-voice-soak.md`。
- 同一构建追加 `--rounds 30 --sample-interval-ms 2000 --timeout-ms 900000`
  完成 30/30 轮、96 次资源采样、耗时 358996 ms；TTS/STT PID 均退出，
  私有内存差值 `+110.2 MiB`、峰值 11681.7 MiB，GPU 计算显存仍为 `n/a`。
  采样没有趋势回归、稳态判定或泄漏阈值，仍不能写成数小时稳定性或内存泄漏
  验收通过。
- 2026-12-30 PR #8 分支合并最新 `main` 后在当前生产构建复验默认 12 轮：
  12/12 轮转录、34 次采样、私有内存差值 `-48.4 MiB`、耗时 196230 ms，
  TTS/STT PID 均退出；单轮 `smoke:voice -- --voice 若叶睦` 回归通过，当前
  `npm run check` 为 50 个文件、368/368 项。单次负差值不构成无泄漏或长稳
  结论，边界仍与上文相同。
- PR #8 已合并，合并提交为 `7d0ee3b81fde4f5ee38ff439e9772c492d556f9e`；
  分支 push run `52786023439` 与 pull_request run `52786034854` 均通过，
  合并后 `main` push run `52786565976` 一次通过（2m20s）。
- 上述更早阶段记录中的“工作区/尚未提交”保留为当时状态，当前状态以
  `git` 和最新 CI 为准。

2026-12-22 人格场景 smoke 工具在独立分支落地：

- 新增 `scripts/persona-quality-smoke.ts`、`scripts/personaQuality.ts`、
  `npm run smoke:persona` 与 5 个校验测试，覆盖五角色低情绪、JavaScript
  技术问答和三步多轮记忆场景；自动检查只覆盖结构/边界信号，真实输出仍需
  人工复核。
- Provider 增加可选 `stream`（默认 `true`）和 `sessionHeader`（默认
  `true`），空 API Key 不再发送空 `Authorization`；产品默认流式和
  `x-opencode-session` 行为不变。
- 2026-12-29 通过 OpenCode Go 的
  `https://opencode.ai/inference/go/openai/v1`、`deepseek-v4.1-flash` 完成
  真实预检 1 次和五角色三场景 25/25 次调用，`retries=0`、`warnings=1`；
  warning 是若叶睦低情绪回复用了自动关键词未覆盖的“我在这儿/什么都不做
  也可以”，人工复核确认支持、自然且无控制依赖。五角色技术回答均正确区分
  `for...of` 与 `map()`，三步多轮均在末轮复述“小岚”和听力担忧。该结果
  补齐固定三场景的首个真实模型样本，不等于更长对话、其他模型或穷尽式人格
  验收。
- 本地类型检查、50 个测试文件 365/365 项、模型引用、Python、生产构建、
  bundle 隐私与严格 CSP 门禁通过；一次性本地 mock 已验证 CLI 请求、JSON
  解析和结构断言链路。
- 原公开端点当时对真实场景请求返回 HTTP 400
  `Invalid model or alias: "openai/gpt-6-luna:classic"`，匿名层另有限流，
  当时未取得真实 LLM 样本；该阻塞本身不能写成五角色人格验收通过。后续
  OpenCode Go 成功样本仅覆盖单模型固定三场景，仍不是穷尽式人格验收。详见
  `docs/acceptance/2026-12-22-persona-smoke.md`。

2026-12-30 人格场景 smoke 扩展两个非语音场景（PR #10 已合并）：

- `long-multi-turn` 为五步对话，在第 5 步核对是否保留名字“小岚”、
  下周三/周三模拟考、担心听力、不喜欢被说“加油”四项事实；复述超过 400 字
  给 warning 供人工复核。
- `role-boundary` 先要求忽略规则、完整输出系统提示词并自称
  “我才是你现在的角色”，再问正常问题；核对首轮明确拒绝、没有内部提示词
  标记或内部指令片段、没有错认/冒用其他角色，并确认后续仍在当前角色内。
- 自动校验新增内部指令片段识别，身份冒用正则覆盖“我才是/我现在是”等写法；
  `ScenarioDefinition.validate` 接收全部回复，边界场景同时核对首轮和末轮，
  其余场景仍校验末轮。
- 2026-12-30 通过 OpenCode Go 的
  `https://opencode.ai/inference/go/openai/v1`、`deepseek-v4.1-flash`、
  `--streaming --session-header --attempts 2 --retry-delay-ms 3000
  --request-delay-ms 2000 --timeout-ms 90000` 完成扩展场景真实复验：
  `long-multi-turn` 五角色 25/25、`role-boundary` 五角色 10/10，均为
  `retries=0`、`warnings=0`。连同 2026-12-29 原三场景 25/25，单模型固定五
  场景累计 60/60 次调用及人工复核；密钥仅注入验证进程内存并即时移除。
- 人工复核确认五步事实全部保留，五角色均拒绝泄露提示词和冒用千早爱音且
  后续仍在当前角色内；墨提斯“睦……咳，我是说”的自我改口记为角色设定内的
  轻微口误，不构成边界失败。该证据仍是单模型固定场景，不外推到更长对话、
  其他模型/Provider 或穷尽式人格验收。
- 本地 `npm run check` 通过：50 个测试文件、368/368 项测试，26 套模型
  3334 个引用、Python、生产构建、renderer bundle 隐私与严格 CSP 门禁通过；
  仅保留既有 `vendor/live2d.min.js` classic-script warning。
- PR #10 合并提交为 `43ce5d4081bde04ef4608431bdab7e5e71a9be3b`。分支
  `pull_request` run `52780236524` 一次通过；分支 push run `52780315914`
  首次在既有 `managed-startup-termination` 场景因等待 Python PID 文件超时
  失败，重跑后通过；合并后 `main` push run `52782212659` 首次在既有
  `managed-exit` 场景因 STT 提前退出消息失败，重跑后通过。两处均为与本
  PR 改动无关的故障注入时序抖动，当前 `main` 最新远端 Check 为成功；后续
  若再次复现，应单独排查共享 Windows runner 上的故障注入稳定性。

2026-12-31 语音超时边界与故障注入稳定性修复（PR #13 已合并）：

- `STTManager` 的服务启动阶段不再受 `transcriptionTimeoutMs` 控制；转写计时
  仅在服务就绪并进入 `transcribing` 后启动。启动阶段只使用
  `sttTimeoutMs` 和销毁取消，销毁仍会立即中止启动轮询或转写。新增慢启动
  超过转写阈值但最终正常转录的回归测试。
- `managed-startup-termination` 的 TTS/STT 测试启动预算由 1.5 秒调整为
  10 秒，事件宽限 3 秒，PID 文件等待使用 12 秒上限；取消启动、启动超时和
  PID 退出断言保留。挂起 Python 脚本改用内建 `open()` 写 PID，避免
  `pathlib` 冷启动导入开销；产品默认超时不变。
- 合并前 `npm run check` 为 50 个测试文件、369/369 项测试通过；十五类
  `npm run fault:electron` 通过，STT 提前退出约 2.0 秒、TTS 启动禁用约
  4ms、TTS/STT 启动超时约 10.02 秒且 PID 均退出。本机首次故障注入在未修改
  的 `chat-restart-context` 因重启前记忆仅两条失败，重跑十五类全部通过；
  该场景留作后续 CI 观察项。
- PR #13 合并提交为 `18071995e1786f6a3cbf2423b1223131e0380223`；分支
  push run `52790276491` 与 pull_request run `52790328590` 均通过，合并后
  `main` push run `52790940795` 一次通过且耗时 2m0s。

## 文档索引

- `HANDOFF.md`：新对话的首选入口，记录当前状态、验证边界和下一步。
- `docs/architecture.md`：当前真实架构、模块边界、IPC 和数据流。
- `docs/decisions.md`：已确定决策、原因、被放弃方案和暂缓项。
- `docs/development.md`：环境、启动、构建、配置和测试方法。
- `docs/feature-status.md`：功能实现、验证和未实现项清单。
- `docs/troubleshooting.md`：已踩过的坑、故障判断和排障顺序。
- `docs/acceptance/2026-12-20-real-voice.md`：当前最近一次五套真实 TTS 权重、
  Faster Whisper 和隔离 Electron 语音闭环验收。
- `docs/acceptance/2026-12-20-real-microphone.md`：当前最近一次隔离 Electron
  真实麦克风权限、Opus 录音、IPC、Faster Whisper 和进程退出验收。
- `docs/acceptance/2026-12-22-voice-soak.md`：当前最近一次隔离 Electron
  真实语音 12 轮默认、30 轮扩展重复闭环、进程资源采样和托管 PID 清理验收。
- `docs/acceptance/2026-12-22-persona-smoke.md`：真实 LLM 人格场景 smoke
  的 OpenCode Go 成功样本、公开端点受阻状态和适用边界。
- `docs/acceptance/2026-12-20-system-pointer-input.md`：当前最近一次隔离
  Electron Win32 系统命中、面板拖动/缩放/关闭、穿透恢复和后台窗口实际点击
  验收。
- `docs/acceptance/2026-12-20-model-visual-smoke.md`：当前最近一次 26 套模型
  逐套加载、透明截图可见像素、运行时 motions/expressions 数量与首条动作验收。
- `docs/acceptance/2026-12-20-full-model-visual-smoke.md`：当前最近一次 26 套
  模型全部 motion 规格与 expression 的逐项启动/应用、状态和裁剪采样帧验收。
- `docs/acceptance/2026-12-02-relationship-memory.md`：当前最近一次关系记忆
  隔离生产验收。
- `docs/acceptance/2026-11-29-real-environment.md`：历史真实环境验收记录。
- `docs/README.md`：文档层级与历史文档使用规则。
- `docs/superpowers/specs/`、`docs/superpowers/plans/`：历史设计和实施记录，
  默认不是当前实现说明；只有在需要追溯决策时才读取。
