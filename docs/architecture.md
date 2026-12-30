# 当前架构

本文描述当前代码，而不是早期设计稿。

## 总体形态

应用只有一个 Electron `BrowserWindow`。这个窗口同时承担：

- 透明 Live2D 输出画面。
- 模型右键控制面板。
- 聊天、语音、AI 设置和角色/动作 UI。

当前没有独立控制台窗口，也没有多窗口同步。

```text
BrowserWindow
├── canvas#live2d-canvas
│   └── Live2DRenderer (PixiJS + pixi-live2d-display/cubism2)
├── #control-panel
│   ├── 聊天 ChatPanel
│   ├── 语音 VoicePanel
│   ├── AI SettingsPanel
│   └── 角色/动作 CharacterPanel
└── audio#voice-audio
          │
          │ preload: window.api
          ▼
Electron 主进程
├── 窗口、快捷键、鼠标穿透、权限和导航安全
├── ConfigService + safeStorage
├── ChatSessionController / ChatManager / ConversationManager
├── JSONMemoryStore + RelationshipMemoryStore + SerialTaskQueue + 原子 JSON 写入
├── RelationshipTurnTracker
├── TTSManager / GPTSoVITSProvider / AudioPlayer
├── STTManager / FasterWhisperProvider
└── GPT-SoVITS / Faster Whisper 子进程
```

## 目录职责

| 路径 | 职责 |
| --- | --- |
| `src/main/index.ts` | 应用启动、单实例锁、权限、全局快捷键、鼠标穿透、各服务装配 |
| `src/main/ipcHandlers.ts` | renderer 到 main 的 22 个 IPC 通道注册、可信主帧检查和运行时参数校验 |
| `src/main/outputWindow.ts` | BrowserWindow 配置、图标、preload 和页面加载 |
| `src/main/outputWindowWiring.ts` | 导航限制、新窗口拒绝、renderer 恢复和关闭清理 |
| `src/main/startupFailure.ts` | 顶层启动失败上报、对话框隔离和退出收敛 |
| `src/main/config.ts` | 配置默认值、当前值权威、串行语义提交、运行时 schema、迁移、损坏备份、原子保存、API Key 加密/解密和配置视图 |
| `src/main/configValidation.ts` | LLM 设置保存边界校验 |
| `src/main/rendererStatusQueue.ts` | renderer-ready 前的状态排队和按序投递 |
| `src/main/rendererRecovery.ts` | renderer 非正常退出后的有限退避恢复 |
| `src/main/storage/serialJsonFile.ts` | 串行任务队列和临时文件 + rename 原子写入 |
| `src/main/memory/memoryStore.ts` | `memory.json` v2 角色所有权、`turnId` 回合投影、schema 校验、旧格式迁移、追加、清空和隔离备份恢复 |
| `src/main/chat/` | LLM 请求、会话、深度人格提示词、关系记忆、角色切换、请求隔离和模型上报路由 |
| `src/shared/characterTypes.ts` | `CharacterId`、`RelationshipStage` 和结构化 `CharacterProfile` 类型 |
| `src/shared/characterFamilies.ts` | 轻量角色族、默认模型和模型/角色族映射；renderer 唯一需要的角色辅助模块 |
| `src/shared/characterProfiles.ts` | 主进程侧角色资料汇总：persona、默认音色及角色/音色/模型映射兼容导出 |
| `src/shared/characterPersonas.ts` | 五个角色的深度背景、性格、语言、情绪、互动、偏好、行为边界和关系阶段风格 |
| `src/shared/characterPrompt.ts` | 由当前角色 profile 和关系快照组装 System Prompt |
| `src/shared/relationshipMemory.ts` | 关系记忆类型、空数据、阶段阈值和根文件类型 |
| `src/main/chat/relationshipMemoryStore.ts` | `relationships.json` 加载、记录 schema、根与单角色损坏备份、串行提交和原子保存 |
| `src/main/chat/relationshipTurnTracker.ts` | 等待历史关系写入完成、隔离过期 generation、追踪成功回复并串行提交 |
| `src/main/chat/relationshipExtraction.ts` | 从用户消息提取有界称呼、偏好和单句备注；拒绝凭据、健康/医疗事实、提示词注入和角色冒充内容 |
| `src/main/voice/` | TTS/STT 管理器、Provider、音频队列和 Python 子进程启动器 |
| `src/main/voice/voiceLifecycle.ts` | 可取消等待、有界 Promise 收敛和静默进程终止辅助 |
| `src/main/security/trustedRenderer.ts` | 仅允许精确 renderer URL 的导航/权限判断，并在打包态忽略开发 URL |
| `src/main/security/rendererPermissions.ts` | 媒体请求/检查仅放行可信主帧的 `audio`，拒绝视频、组合、unknown 和缺失字段 |
| `src/main/security/ipcValidation.ts` | IPC 请求 ID、模型/播放 ID、矩形、布尔值、音色、聊天文本和 STT 音频的运行时边界解析 |
| `src/main/security/contentSecurityPolicy.ts` | 构造生产/开发 renderer CSP，并解析构建 HTML 中的 CSP 元标签 |
| `src/main/windowInteraction.ts` | 根据模型、面板和拖拽状态决定是否拦截鼠标 |
| `src/preload/api.ts` | 通过 contextBridge 暴露 IPC API |
| `src/renderer/src/main.ts` | 渲染进程启动与各 UI 组件装配 |
| `src/renderer/src/live2d.ts` | Live2D 加载、缩放、主按钮拖动、视口位置回夹、命中测试、动作和边界上报 |
| `src/renderer/src/modelManager.ts` | 加载模型清单、角色族内初始回退、提交模型切换和最新请求隔离 |
| `src/renderer/src/controlPanel.ts` | 右键面板打开/关闭、页签、拖动、缩放、智能放置 |
| `src/renderer/src/chatPanel.ts` | 聊天显示、历史加载、请求事件、录音和 STT 结果处理 |
| `src/renderer/src/voicePanel.ts` | 语音开关、音色选择和语音对话开关 |
| `src/renderer/src/settingsPanel.ts` | LLM Base URL、API Key、模型、温度和上下文设置 |
| `src/renderer/src/characterPanel.ts` | 26 套模型分组和动作列表 |
| `src/shared/` | 角色、音色、模型分类、表情、聊天类型和请求 ID |
| `scripts/prepare-models.ts` | 从外部 Live2D 源目录生成模型资源和 `manifest.json` |
| `scripts/check-model-references.ts` | 检查 manifest、模型配置和全部资源引用的仓库完整性 |
| `scripts/check-renderer-bundle.ts` | 构建后扫描 `out/renderer` HTML/JS/CSS，拒绝私有 persona 文本进入 renderer bundle |
| `scripts/rendererBundlePrivacy.ts` | 从 `CHARACTER_PERSONAS` 收集私有文本标记并执行产物扫描 |
| `scripts/check-python.py` | 不导入重依赖地编译检查 `scripts/**/*.py` 语法 |
| `scripts/electronHarness.ts` | 供故障注入复用：隔离启动生产 Electron、连接本机 CDP、有界关闭并清理临时目录 |
| `scripts/smoke-electron.ts` | 隔离启动生产构建，通过本机 CDP 核对最小运行链路并清理 |
| `scripts/fault-injection-electron.ts` | 在隔离生产实例中注入跨文件错配、配置与关系 schema 损坏、聊天跨重启上下文、模型请求回退、慢 SSE 取消、原子写屏障成功/失败、语音代际、Python 进程受控退出/挂起/强制终止、TTS 启停交错和端口复用 |
| `scripts/voice-smoke-electron.ts` | 使用真实 GPT-SoVITS/Faster Whisper 和隔离 Electron 验证直接 WAV IPC 模式，以及默认扬声器/麦克风、页面合成事件驱动的真实权限与 `MediaRecorder` 声学模式 |
| `scripts/asr_api.py` | Faster Whisper FastAPI 服务 |

## 启动流程

1. 主进程请求 Electron 单实例锁；第二实例退出并唤起已有窗口。
2. `ConfigService` 读取 `app.getPath('userData')/config.json`。启动 Promise 的
   顶层拒绝由 `runStartupTask()` 捕获：记录错误、显示启动失败对话框并调用
   `app.exit(1)`，避免无窗口进程继续持有单实例锁。
3. 配置 JSON、已知容器或字段类型非法时备份为
   `config.json.corrupt-<timestamp>` 并返回默认配置。
4. 对 schema 合法但缺字段或语义值越界的旧配置执行迁移；必要时原子写回规范化
   配置。
5. 创建 TTS、STT 和内存存储。
6. 从 `memory.json` 投影完整成功回合并恢复到当前会话。展示历史仍通过
   `load()` 提供给 renderer，其中可保留失败或取消的用户提问；LLM 上下文只
   通过 `loadTurns()` 取同一 `turnId` 配对的完整用户/助手回合。旧裸数组和
   v1 文件迁移绑定到当前角色；`characterId` 与当前配置不符时隔离为
   `.other-character-*` 并返回空历史；损坏或非法条目隔离为 `.corrupt-*`。
7. 加载 `relationships.json`；若 JSON 根结构损坏，备份为
   `relationships.json.corrupt-<timestamp>` 后恢复空记录。若只有单角色记录
   非法，复制原文件到同一 `.corrupt-*` 形式，仅重置损坏角色并保留其他角色，
   通过 `onRecordRecovery` 把涉及角色排队为启动状态。
8. 创建 `RelationshipTurnTracker` 和 `ChatSessionController`，把关系存储注入
   控制器，但不注册任何关系记忆 renderer IPC。
9. `registerIpcHandlers()` 注册 renderer IPC，并通过 getter/回调取得当前服务。
10. `outputWindow.ts` 创建透明输出窗口和 preload，并由 wiring 安装导航和恢复
   监听。
11. renderer 加载 `models/manifest.json`，选择上次保存的模型或默认 `casual`。
12. renderer 完成首次模型和角色面板状态后发送 `renderer:ready`。
13. 主进程投递启动期间排队的配置/历史/关系恢复状态，再继续后续运行状态。
14. renderer 首次上报模型；主进程只更新语音模型追踪，不把首次模型上报当作
    用户角色切换。
15. 注册 F1-F4 全局快捷键和鼠标穿透轮询。

## 聊天数据流

```text
ChatPanel
  -> window.api.sendChatMessage(requestId, text)
  -> ipcMain 'chat:send'
  -> ChatSessionController.send()
  -> ChatManager
  -> chat:start（主进程以 requestId 作为 turnId 写入展示用户条目）
  -> ConversationManager.payload(content) 组合已完成回合与当前待处理用户消息
  -> buildCharacterSystemPrompt(current profile, current relationship snapshot)
  -> OpenAICompatibleProvider POST <baseUrl>/chat/completions
  -> chat:delta (可多次)
  -> 成功且非空后 ConversationManager 追加完整回合并按完整回合裁剪
  -> chat:complete
  -> 主进程以同一 turnId 写入展示助手条目
```

规则：

- 同一 ChatManager 在流式回复期间有 `busy` 锁。
- 新消息在忙碌时返回错误，不启动第二次请求。
- `ChatSessionController.send()` 经与清空、配置更新、角色切换共用的串行队列
  受理；只把“启动回复”放进受理临界区，不阻塞清空或设置更新取消它。先受理
  清空时，后续发送会等清空完成；先受理发送时，后续清空会取消该回复。
- 清空、配置持久化和角色切换在写盘期间为旧会话建立事件屏障：操作失败时按
  原顺序放行缓冲事件，保留尚未提交的成功回合；操作成功则丢弃缓冲、使旧代际
  失效并只向 renderer 发一次取消终态，防止回复在 I/O 期间落盘到已清空或新
  角色历史。
- `ChatManager` 在 Provider 调用前不把用户消息写入会话上下文；当前待处理
  用户消息只通过 `ConversationManager.payload(content)` 临时附加。
- `chat:start` 把用户消息写入 `memory.json`，`chat:complete` 只在完整回复
  成功且非空时以同一 `turnId` 写入助手消息。失败、取消或空回复留下的孤立
  用户条目继续用于展示，但不会投影进 LLM 上下文或下一次 Provider payload。
- 只有完整成功回合才追加到 `ConversationManager`；裁剪以完整回合为单位，
  `maxHistory` 先换算成 `maxTurns = max(1, floor(maxHistory / 2))`，不拆开
  用户/助手对。历史服务仍可按 renderer 请求裁取最近展示条目。
- 缺失 Base URL 时在请求前抛出可操作提示，不调用 `fetch`。
- Provider 兼容 `text/event-stream` 和非流式 JSON。
- Provider 默认请求流式响应并发送 `x-opencode-session`；调用方可通过可选
  `stream: false` 和 `sessionHeader: false` 适配只支持非流式或拒绝 OpenCode
  专用头的 OpenAI 兼容端点。API Key 为空时不发送空 `Authorization` 头。
- SSE 尾部无换行和跨 UTF-8 chunk 均有专门处理。
- 请求使用外部 `AbortSignal` 和超时 `AbortController`。清空、配置更新或角色
  切换取消在途回复时发出 `chat:cancelled` 非错误终态；`ChatManager` 丢弃取消
  后的迟到 chunk/complete，renderer 收到终态后恢复输入。
- 语音对话开启时，renderer 若在活跃回复期间收到 `stt:result`，会等当前回复
  complete/error 后再发送；取消或清空时丢弃待发文本，避免绕过忙碌锁。

提示词 getter 每次组装 payload 时执行。`ConversationManager.payload()` 把
当前角色的深度 persona 和 `relationshipStore.snapshot(currentCharacter)`
合成为 system prompt，因此新 payload 使用提交完成后的最新关系快照。阶段规则：

```text
initial: 0-2 个成功回复
familiar: 3-11 个成功回复
close: 12 个及以上成功回复
```

关系记忆提交顺序：

1. 发送前等待既有关系写入队列空闲。
2. `RelationshipTurnTracker.begin()` 记录当前 `characterId`、generation、
   requestId，并提取有限的用户事实；同一 `requestId` 已在进行中时返回
   `false`，控制器不会启动第二次 LLM 请求或覆盖原回合。
3. 只有当前 generation、当前角色的成功非空 `complete` 事件会进入提交队列。
4. 提交前再次检查当前状态；每个角色保存最近 128 个已完成
   `completedRequestIds`，窗口内重复请求直接丢弃。旧单字段
   `lastCompletedRequestId` 在加载时迁移到该列表。
5. `RelationshipMemoryStore.commit()` 在串行队列中校验 `requestId`、合并记录
   并原子写入。
6. 关系写入失败只写错误日志并投递状态提示，不把聊天 complete、历史写入或
   TTS 变成错误事件；错误 reporter 自身抛错也会被隔离，保持提交 tail fulfilled。
7. `send()` 仍只等待聊天完成，不改变后台关系写入返回时机；
   `waitForRelationshipIdle()` 暴露尾部收敛等待，供生命周期收尾和测试在删除
   临时目录、停止实例前确认最后一次提交已结束。

错误、空回复、主动取消、过期 generation、无效候选、无效 `requestId` 和窗口内
重复请求不会计入。该窗口是有界的：更早的 ID 被裁剪后不保证去重；瞬时写入
失败的补偿仍未实现。

`memory.json` 使用带角色所有权的结构：

```ts
interface MemoryFile {
  version: 2
  characterId: CharacterId
  entries: Array<{
    role: 'user' | 'assistant'
    content: string
    createdAt: number
    turnId: string // 主进程内部字段，不通过 load() 暴露
  }>
}
```

`turnId` 对应用户请求的 `requestId`。`load()` 返回不含内部字段的消息条目
供 renderer 展示，`loadTurns()` 取同一 `turnId` 配对的完整回合供聊天会话
恢复；孤立用户或孤立助手只存在于展示读取路径。v1 文件和旧裸数组在加载时
把相邻 user/assistant 配成成功对，其余条目分配独立 `turnId`，再原子写成
v2；角色所有权检查在迁移前执行，错配文件不会被迁移。

它没有按角色分目录。角色切换时先持久化新角色，再以新角色所有权清空记忆；
如果两步之间退出，重启会识别旧文件所有权不符，隔离旧历史并恢复为空，不会
把旧内容挂到新角色。它仍不是跨文件原子事务：可能留下被隔离的旧历史备份。
轻量关系记忆是另一份主进程文件，按角色独立保存，清聊天历史或切换角色不清除
它。

## 角色、音色和模型

固定角色：

| CharacterId | 显示名 | 默认音色 |
| --- | --- | --- |
| `mutsumi` | 若叶睦 | `若叶睦` |
| `anon` | 千早爱音 | `千早爱音` |
| `sakiko-white` | 白祥 | `白祥` |
| `sakiko-black` | 黑祥 | `黑祥` |
| `mortis` | 墨提斯 | `墨提斯` |

模型家族映射：

- `037_*` -> `anon`
- `341_*` -> `sakiko-white`
- 其他模型 -> `mutsumi`

`ChatSessionController` 使用单调递增的 generation：

- 切换角色时创建新会话。
- 旧请求被取消。
- 旧 generation 的迟到事件被丢弃。
- controller 会在内存清理失败时保留旧会话，但当前磁盘顺序是先写新角色配置、
  再清空 memory；跨文件一致性不等于已实现崩溃事务。

当前业务规则：切换角色会清空聊天历史。不要把它误认为缺陷，除非用户明确要求
改变产品规则。

五个角色均有结构化深度 persona。最终系统提示词包含角色背景、性格、语言、
情绪、互动、偏好、行为边界、当前关系阶段风格和该角色当前用户事实；最终组装
和动态用户事实只在主进程，不发送完整提示词给 renderer。renderer 的模型分组
和图标映射只经 `modelCategories -> characterFamilies`；`characterProfiles`
及其依赖的 `characterPersonas` 不进入 renderer 依赖图。`npm run check:bundle`
进一步扫描生产构建产物，当前 3 个 HTML/JS/CSS 文件不含 96 条私有 persona
文本；静态资料位于共享目录只表示源码位置，不代表会进入前端产物。

## 关系记忆文件

文件路径：

```text
<Electron userData>/relationships.json
```

结构：

```ts
interface RelationshipMemoryFile {
  version: 1
  characters: Partial<Record<CharacterId, {
    completedTurns: number
    completedRequestIds: string[] // 最近 128 个已完成请求 ID
    preferredName?: string
    likes: string[]   // 最多 12 项
    dislikes: string[] // 最多 12 项
    notes: string[] // 最多 6 项
    updatedAt: number
  }>>
}
```

读写规则：

- 只由 `RelationshipMemoryStore` 在主进程读写。
- 通过 `SerialTaskQueue` 串行处理提交，并用临时文件 + rename 原子保存。
- 每角色保存最近 128 个 `completedRequestIds`，配合串行提交和进行中跟踪阻止
  窗口内乱序重放、并发同 ID 与跨重启重复。旧 `lastCompletedRequestId` 在加载
  时迁移，新写入不再产生；窗口外旧 ID 不保证去重，瞬时写失败仍不补偿。
- 提交请求 ID 必须非空、去掉首尾空白后非空且长度不超过 128；非法 ID 返回
  `false`，不会增加计数或写文件。
- 用户事实只提取到第一个句子/分句标点，经过非空、长度上限过滤，并拒绝常见
  API key/token、健康/医疗事实及明显提示词注入或角色冒充内容。
- 加载单角色记录时校验必填字段、非负完成数、有限时间、列表项内容与请求 ID；
  字段或类型非法的角色重置为空，其他角色保留。若存在非法角色，先将原文件
  复制为 `relationships.json.corrupt-<timestamp>` 一次，再通过
  `onRecordRecovery(characterIds, backupPath)` 让 renderer-ready 状态队列提示
  涉及角色；下一次成功提交才把净化后的内存记录原子写回。
- JSON 根结构或根版本损坏时备份原文件并恢复空记录；备份成功后通过
  renderer-ready 状态队列提示。
- `chat:clear` 和角色切换只清空聊天历史，不清空关系记忆。
- renderer/IPC 不读取、不枚举、不保存关系记忆。

模型切换采用“最新请求获胜”：

- 启动时若已持久化偏好加载失败，只按“偏好模型、当前角色默认模型、manifest
  中同角色族其余模型”依次尝试。偏好正常加载不重复提交；发生同族回退时通过
  `model:commit` 持久化新偏好。该角色族全部失败或回退提交失败仍进入 fatal，
  不跨角色族回退。
- 每次有效切换递增序号。
- 模型加载完成后只有当前序号可以挂载到 Live2D 舞台。
- 过期模型直接销毁，不更新聊天角色或主进程会话。
- 加载预检通过后，renderer 以 `model:commit` 等待主进程提交
  `currentModel`、角色和会话状态；只有成功结果才更新面板、聊天头像和角色页。
- 同角色换装只更新模型偏好，保留聊天会话；跨角色切换仍按既定规则清空聊天
  历史，Sakiko 三身份在 341 模型族内保持当前人格。
- 提交失败不会发布未接受的状态；所有挂起切换结束后，画面会恢复到主进程
  已提交模型，最新请求失败时不会让更早的过期请求回填。
- Live2D 模型只允许主按钮启动拖动；窗口尺寸变化时先把保存的舞台位置夹回
  当前视口，再应用到模型，避免缩小窗口后旧坐标把模型留在视口外。

## 配置

配置路径：

```text
%APPDATA%\live2d-mutsumi-streaming\config.json
```

实际 Electron userData 路径以 `app.getPath('userData')` 为准。手动测试应使用：

```text
--user-data-dir=<绝对测试目录>
```

加载时会对已知顶层字段、`llm`、`voice` 和旧 `characters` 容器及字段类型做
运行时 schema 校验。JSON 语法、容器或字段类型非法时备份为
`config.json.corrupt-<timestamp>` 并恢复默认配置；合法的旧字段、缺失字段
或数值越界仍按迁移规则归一化，不能把这两类恢复路径混为一谈。

核心结构：

```ts
interface AppConfig {
  llm: {
    baseUrl: string
    apiKeyEncrypted: string
    apiKeyOrigin: string
    sessionId: string
    model: string
    temperature: number
    timeoutMs: number
    maxHistory: number
  }
  voice: {
    enabled: boolean
    selectedVoice: VoiceId
    ttsEndpoint: string
    sttEndpoint: string
    whisperModel: string
    sttPrecision: string
    sttTimeoutMs: number
    sttTranscriptionTimeoutMs: number
    gptSovitsDir: string
    trainingAudioDir: string
    startupTimeoutMs: number
    voiceConversationEnabled: boolean
  }
  currentCharacter: CharacterId
  currentModel: OutfitId
}
```

默认关键值：

- LLM 模型：`deepseek-v4-flash`
- 当前 Live2D 模型：`casual`
- temperature：`0.8`
- LLM timeout：`30000ms`
- maxHistory：`20`
- TTS endpoint：`http://127.0.0.1:9880`
- STT endpoint：`http://127.0.0.1:9881`
- Whisper model：`large-v3-turbo`
- STT 启动超时：`600000ms`
- STT 转写超时：`120000ms`
- TTS 启动超时：`300000ms`
- 默认 GPT-SoVITS 目录：`D:\GPT-SOVITS\GPT-SoVITS-v2pro-20250604-nvidia50\GPT-SoVITS-v2pro-20250604-nvidia50`
- 默认训练音频目录：`D:\GPT-SOVITS\训练音频`

API Key 不通过 `LLMSettingsView` 返回给 renderer；renderer 只拿到
`hasApiKey` 和可选的解密错误信息。`config.json` 的 `apiKeyOrigin` 保存密文
获准发送到的 endpoint origin。保存时仅 Base URL 路径或同 origin 地址变化会
保留原密文；origin 改变且密钥输入留空会清除旧密文和绑定，重新输入后才加密
并绑定新 origin。升级前缺少 `apiKeyOrigin` 的旧密文在加载迁移时绑定到当时
持久化的 Base URL origin。`getApiKey()` 在解密前再次校验 origin，因此请求层
不会把旧密钥发给不同 origin。

origin 绑定解决的是跨地址转发。`ConfigService` 同时持有当前配置并通过
`commit(update)` 串行执行“最新值 → 语义更新 → 原子写盘 → 发布新值”；
LLM 设置、角色切换与语音设置都通过该入口，不再提交互相覆盖的完整旧快照。
`currentModel` 也在同一权威内；加载时缺失或与当前角色模型族不一致时按角色
默认值迁移。renderer 启动读取该字段，只清理旧 `control-panel.model` 键，
不再读写该键作为模型偏好。

## IPC 边界

### renderer -> main，单向 `send`

- 窗口/模型：`status`、`renderer:ready`、`model:initial`、`model:switch-request`、
  `model:bounds`、`panel:bounds`、`panel:interaction`、`drag-state`
- 动作：`action:play`
- 聊天：`chat:send`、`chat:clear`
- 语音：`voice:set-enabled`、`voice:set-voice`、`voice:set-conversation`、
  `voice:playback-ended`、`voice:playback-error`
- STT：`stt:transcribe`

### renderer -> main，`invoke`

- `chat:history`
- `voice:get`
- `config:get`
- `config:save`
- `model:commit`

### main -> renderer

- 模型/动作/状态：`model:switch`、`action:play`、`app:status`
- 聊天：`chat:start`、`chat:delta`、`chat:complete`、`chat:error`、
  `chat:cancelled`、`chat:clear`
- 角色：`character:changed`
- 语音：`voice:play`、`voice:stop`、`voice:state`
- STT：`stt:result`、`stt:state`
- 表情动作：`ai:expression`

所有 IPC 通过 preload 白名单包装，不向 renderer 暴露 Node/Electron API。

renderer -> main 的通道注册集中在 `src/main/ipcHandlers.ts`。主进程传入
`ipcMain` 和接线上下文，上下文只暴露发送状态、可信来源检查、renderer-ready
标记、交互状态、当前服务 getter、配置 getter 和错误日志。这样可以在不启动
Electron 的测试中验证通道和关键行为。

全部 17 个 `ipc.on` 和 5 个 `ipc.handle` 入口先校验可信输出窗口身份以及
`senderFrame` 与 `sender.mainFrame` 一致；未知 sender 或子帧的 `send` 被忽略、
`invoke` 被拒绝，均不会进入服务 getter 或服务方法。校验通过后再解析运行时
参数：请求 ID/模型 ID/播放 ID 上限 128 字符，动作 128，状态和播放错误消息
1024，聊天文本 32000 字符；窗口矩形必须由有限数值组成、坐标绝对值不超过
1000000、宽高非负且不超过 1000000；布尔开关不再使用 `Boolean()` 强转；
音色必须属于 `VoiceId`；STT 音频必须是 1 到 32 MiB 的 `Uint8Array`。
配置保存仍经 `validateLLMSettingsSave`，并限制 Base URL 2048、模型 256、
API Key 8192、超时 1000 到 2147483647 的安全整数、历史数为正安全整数。

## 音频链路

### TTS

```text
chat:complete
  -> TTSManager.speak()
  -> 检查 voice.enabled
  -> 检查权重和参考音频
  -> 探测/启动 GPT-SoVITS
  -> 加载当前音色权重
  -> /tts 合成 WAV
  -> ElectronAudioSink / AudioPlayer
  -> renderer <audio>
```

默认 TTS 服务未运行时会使用：

```text
<gptSovitsDir>\runtime\python.exe <gptSovitsDir>\api_v2.py ...
```

端口从 `voice.ttsEndpoint` 推导。设计目标是应用自己的子进程被管理并在关闭
时退出，探测到的外部服务不被接管。管理器保留自有进程句柄：首次未发现服务
才启动，后续探测先确认自有句柄未退出，再结合健康探测判断；自有进程退出后
清空 `loadedVoice` 并重建，外部端口服务始终不执行退出请求。启动轮询可取消，
`requestExit` 与退出等待有超时上限；启动中禁用、播放中禁用和切音色会递增
语音代际并停止当前播放，避免旧请求回写 `idle` 或复用错误权重。

`ElectronAudioSink` 解析完整 WAV 的 `fmt` 和 `data` chunk，以基础
`30000ms` 与“音频时长 + `15000ms` 余量”中的较大值作为播放超时。无法解析
WAV 时回退到基础 `30000ms`。正常结束、播放错误和主动停止都会清理计时器。
禁用或切音色会通过 `stopPlayback` 停止播放并递增代际；播放等待超时也会先
发送对应的 `voice:stop` 再拒绝主进程等待，避免 renderer 继续播放。

### STT

```text
按住麦克风
  -> renderer MediaRecorder
  -> Uint8Array over IPC
  -> STTManager.transcribe()
  -> 探测/启动 Faster Whisper
  -> POST /transcribe
  -> stt:result
  -> 填入输入框或直接发送（语音对话开启时）
```

STT 同时只允许一个活动请求，并分别使用子进程启动超时和转写超时。服务启动
轮询只受启动超时、销毁取消和自身进程退出约束；服务就绪并进入
`transcribing` 后才启动转写计时。销毁会中止启动轮询或正在进行的转写。
管理器保留自有进程句柄，自有进程退出后重建，外部服务不被停止；探测、退出
请求和等待均有超时。`ipcHandlers` 在转录开始时捕获
`ChatSessionController` 的 speech epoch，结果返回时若代际已因清空、设置
更新、角色切换或销毁变化则丢弃，不会把旧录音结果送入新会话。

## 窗口与鼠标穿透

输出窗口：

- `transparent: true`
- `frame: false`
- `alwaysOnTop: true`
- `resizable: false`
- 初始覆盖主显示器工作区

控制面板位于同一个 BrowserWindow。打开面板时它也属于 OBS 窗口捕获内容；
是否需要将直播输出与操作面隔离仍是待确认产品决策。

主进程每 30ms 检查：

- 光标是否在模型边界内。
- 是否在面板边界内。
- 是否正在拖动模型。
- 是否正在拖动或缩放面板。

满足任一条件时拦截鼠标；否则使用 `setIgnoreMouseEvents(true)` 恢复穿透。

隔离生产 Electron 已在 150% 显示缩放下用 Win32 `SetCursorPos`/`mouse_event`
验证这条系统链路：模型区与面板命中时扩展样式由 `0x80028` 切为 `0x8`，
离开后恢复；拖动标题栏和缩放右下角期间，即使系统光标位于面板/模型外仍
保持 `0x8`，释放后恢复穿透。面板变化全程不改输出窗口的
`0,0,1708,1020` 矩形；后台原生 WinForms 窗口也通过系统命中并实际收到
click-through 点击。该验收是 OS 级指针输入，不是 CDP 合成事件或人类手持
硬件操作；详见 `docs/acceptance/2026-12-20-system-pointer-input.md`。

renderer 非正常退出时：

- 立即清除模型、面板和拖拽交互状态。
- 应用退出、窗口销毁和 `clean-exit` 不自动重载。
- 其他原因按 500ms、1s、2s 退避重载，最多 3 次。
- 每次加载后稳定运行 30 秒才清零恢复次数。
- 重载耗尽后停止自动恢复，写入错误日志并显示一次原生错误提示。

## 面板

- 默认尺寸：`420x620`
- 最小尺寸：`320x360`
- 视口安全边距：`12px`
- 尺寸保存键：`control-panel.size`
- 活跃页签保存键：`control-panel.active-tab`
- 旧模型偏好键：`control-panel.model`，启动时清理，不再作为状态来源
- 面板位置不保存
- 面板打开时根据点击位置和模型边界选择左右空间较大的一侧
- 拖动/缩放结束后上报最新边界；拖动不持久化坐标

## 安全边界

当前已有：

- `contextIsolation: true`
- `nodeIntegration: false`
- preload 白名单 API
- 精确 renderer URL 导航检查
- 拒绝新窗口
- 媒体权限只允许可信主 frame 的 `audio`；请求 `mediaTypes` 必须恰为
  `['audio']`，检查 `mediaType` 必须为 `audio`，video/组合/unknown/缺失均拒绝
- 打包态忽略 `ELECTRON_RENDERER_URL`，仅未打包调试运行接受匹配的开发 URL
- 单实例锁与启动失败退出收敛
- API Key 使用 `safeStorage`，并与获准接收它的 endpoint origin 绑定
- renderer 角色映射与私有 persona 分离；`check:bundle` 拒绝 persona 文本进入
  构建后的 renderer HTML/JS/CSS
- Vite renderer 插件按命令注入 CSP 元标签。生产策略为 `default-src 'none'`，
  脚本/样式/字体/连接仅允许 `'self'`，图片允许 `'self' data: blob:`，媒体
  允许 `'self' blob:`，并禁止内联脚本/样式属性、worker、object、frame、
  base URI 和表单提交；开发态仅额外允许 Vite 的内联样式与 `ws:`/`wss:`
  HMR 连接。PixiJS 在创建 renderer 前安装官方 `@pixi/unsafe-eval@6.5.10`
  兼容补丁，生产 CSP 不开放 `'unsafe-eval'`
- 403/失控导航防护和启动 fatal UI

当前已有完整 renderer CSP，但没有正式安装包、更新签名或发布流程。CSP 是
信任边界的一层，不替代导航锁定、IPC sender/参数校验、媒体权限和打包态 URL
规则；生产策略由构建门禁和 Electron 冒烟验证，开发态策略只经 Vite 开发
服务器首页确认。

媒体权限边界由纯函数自动测试覆盖；真实可信主帧 `audio` 请求另由
`smoke:microphone` 在本机默认设备触发一次通过。打包态忽略开发 URL 仍由
纯函数验证，尚未制作安装包做二进制实测。恢复策略
只监听渲染进程退出，不覆盖 `did-fail-load`、启动加载失败或无响应；普通
reload 也没有在导航开始时清除旧的鼠标边界和拖拽状态。

## 构建产物

```text
out/main/index.js
out/preload/index.js
out/renderer/...
```

`out/` 可重新生成，不是安装包。`vendor/live2d.min.js` 是 classic script，
构建时会保留既有 warning，不能据此判定构建失败。

构建后执行 `npm run check:bundle`：它从五个 `CHARACTER_PERSONAS` 收集长度
至少 8 的私有背景、性格、语言、情绪、关系阶段、互动、偏好和行为边界文本，
扫描 `out/renderer/index.html` 与 `out/renderer/assets/**/*.{js,css}`。
当前检查 3 个文件、96 条私有文本全部缺席；泄露报告只给出角色、字段和长度。
随后该门禁解析 `out/renderer/index.html` 的 CSP 元标签，确认与严格生产策略
完全一致。两者分别防止隐私和 CSP 回归，不改变主进程持有提示词和动态关系
事实的边界。

## 故障注入边界

`CI=true npm run fault:electron` 使用仓库外临时 `--user-data-dir`、本地 mock
服务和真实 Electron 生产构建，共覆盖 15 个场景：角色历史错配启动恢复、配置
schema 恢复、关系根 schema 恢复、单角色关系记录恢复、聊天跨重启上下文隔离、
模型加载请求受阻后的同族回退、慢 SSE 取消与续聊、原子写屏障成功/失败、
旧 STT 代际与外部语音服务存活、真实 Python 进程受控提前退出、启动挂起终止、
运行中服务强制终止、TTS 启停交错及语音端口复用。

这些场景通过 CDP、IPC、文件内容和进程状态验证实际生产链路，但不检查屏幕
像素或真实物理输入。模型回退场景由 CDP 阻断真实模型加载请求，不等同于磁盘
模型 JSON 畸形解析；关系记忆仍有 128 个请求 ID 的窗口外去重边界和瞬时写失败
补偿缺口。实际 GPT-SoVITS/Faster Whisper 依赖、权重、GPU 推理、真实麦克风
授权和 OBS 面板隔离也不在该套件覆盖范围内。

## 真实语音验收

`npm run smoke:voice -- --voice <VoiceId>` 是可选的本地人工验收命令，不属于
默认 `check` 或 CI。它要求仓库外的 GPT-SoVITS 安装、运行时、权重、训练参考
音频和可用 GPU；路径默认取 `DEFAULT_CONFIG.voice`，也可用
`--gpt-sovits-dir`、`--training-audio-dir`、`--timeout-ms` 覆盖。

脚本创建仓库外临时 `--user-data-dir`，分配独立本机 TTS/STT 端口并启动本地
mock LLM。生产 renderer 通过 preload IPC 启用语音并发送一笔聊天，主进程在
真实 GPT-SoVITS 合成后把 WAV 投递为 `voice:play`；renderer 捕获该
`Uint8Array`，核对 RIFF/WAVE 后调用 `transcribeAudio()` 交回主进程，由真实
Faster Whisper 返回文本。脚本随后停用 TTS 并关闭 Electron，按监听端口记录
两个自有 PID，确认 TTS 和 STT 进程均退出并删除临时目录。

该路径不使用真实麦克风或 `MediaRecorder`，因此证明的是实际 TTS/STT 引擎、
五套权重、GPU、音频 IPC 与进程治理，不替代麦克风授权、设备/噪声、逐字转写
准确率、主观音质或长时间稳定性验收。2026-12-20 五个音色的结果见
`docs/acceptance/2026-12-20-real-voice.md`。

`npm run smoke:microphone -- --voice <VoiceId>` 复用同一脚本的
`--source microphone` 模式。它在隔离生产 Electron 中先用真实
`GPTSoVITSProvider.synthesize()` 生成固定句 WAV，再由独立 Windows
`SoundPlayer` 从默认扬声器播放；页面内合成 `contextmenu` 与麦克风按钮
`PointerEvent`，驱动真实 `ChatPanel` 的 `getUserMedia({audio:true})`、
`MediaRecorder` Opus、源码 IPC 和 Faster Whisper。实测得到 48 kHz 单声道
真实设备、非静音 7.239 秒 Opus、显式轨道释放、完整固定句进入聊天输入框，
且 TTS/STT PID 均退出。独立播放器避免 Electron 自身回放被默认 AEC 抑制，
没有修改产品 DSP 参数。该模式仍是页面合成输入和合成声源，只覆盖本机默认
设备，不是物理按键、真人、多设备/噪声或长稳验收。详见
`docs/acceptance/2026-12-20-real-microphone.md`。

可选 `npm run smoke:models` 使用同一隔离 Electron 框架逐套点击 manifest 的
26 个模型按钮，读取当前 Ticker 中的唯一 `Live2DModel` 和内部模型定义，
核对 motions/expressions 数量与对应 `model.json` 一致；再通过
`Page.captureScreenshot` 的透明 PNG 在 renderer 内解码可见像素与包围盒，
并点击当前模型的首条真实动作。`npm run smoke:models:full` 在同一隔离框架中
逐条调用真实 `Live2DModel.motion(group, index, 3)` 与
`Live2DModel.expression(index)`，核对加载、当前 group/index/expression，
并对每一项抓取裁剪后的透明采样帧；当前覆盖 2534 条 motion 规格、696 个
expression、共 3230 个帧。两个命令均为可选可见桌面 WebGL 验收，不替代
每条动作完整时长与逐帧转场质量、主观画质、OBS、硬件输入或稳定性验收。
记录见 `docs/acceptance/2026-12-20-model-visual-smoke.md` 与
`docs/acceptance/2026-12-20-full-model-visual-smoke.md`。
