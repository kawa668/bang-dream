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
| `src/main/ipcHandlers.ts` | renderer 到 main 的 21 个 IPC 通道注册和行为接线 |
| `src/main/outputWindow.ts` | BrowserWindow 配置、图标、preload 和页面加载 |
| `src/main/outputWindowWiring.ts` | 导航限制、新窗口拒绝、renderer 恢复和关闭清理 |
| `src/main/config.ts` | 配置默认值、读取、迁移、原子保存、API Key 加密/解密和配置视图 |
| `src/main/configValidation.ts` | LLM 设置保存边界校验 |
| `src/main/rendererStatusQueue.ts` | renderer-ready 前的状态排队和按序投递 |
| `src/main/rendererRecovery.ts` | renderer 非正常退出后的有限退避恢复 |
| `src/main/storage/serialJsonFile.ts` | 串行任务队列和临时文件 + rename 原子写入 |
| `src/main/memory/memoryStore.ts` | `memory.json` 读取、追加、清空和损坏文件备份恢复 |
| `src/main/chat/` | LLM 请求、会话、深度人格提示词、关系记忆、角色切换、请求隔离和模型上报路由 |
| `src/shared/characterTypes.ts` | `CharacterId`、`RelationshipStage` 和结构化 `CharacterProfile` 类型 |
| `src/shared/characterPersonas.ts` | 五个角色的深度背景、性格、语言、情绪、互动、偏好、行为边界和关系阶段风格 |
| `src/shared/characterPrompt.ts` | 由当前角色 profile 和关系快照组装 System Prompt |
| `src/shared/relationshipMemory.ts` | 关系记忆类型、空数据、阶段阈值和根文件类型 |
| `src/main/chat/relationshipMemoryStore.ts` | `relationships.json` 加载、根损坏备份、记录净化、串行提交和原子保存 |
| `src/main/chat/relationshipTurnTracker.ts` | 等待历史关系写入完成、隔离过期 generation、追踪成功回复并串行提交 |
| `src/main/chat/relationshipExtraction.ts` | 从用户消息提取有界称呼、偏好和单句备注；拒绝凭据、健康/医疗事实、提示词注入和角色冒充内容 |
| `src/main/voice/` | TTS/STT 管理器、Provider、音频队列和 Python 子进程启动器 |
| `src/main/security/trustedRenderer.ts` | 仅允许精确 renderer URL 的导航/权限判断 |
| `src/main/windowInteraction.ts` | 根据模型、面板和拖拽状态决定是否拦截鼠标 |
| `src/preload/api.ts` | 通过 contextBridge 暴露 IPC API |
| `src/renderer/src/main.ts` | 渲染进程启动与各 UI 组件装配 |
| `src/renderer/src/live2d.ts` | Live2D 加载、缩放、拖动、命中测试、动作和边界上报 |
| `src/renderer/src/modelManager.ts` | 加载模型清单、选择模型、切换模型和最新请求隔离 |
| `src/renderer/src/controlPanel.ts` | 右键面板打开/关闭、页签、拖动、缩放、智能放置 |
| `src/renderer/src/chatPanel.ts` | 聊天显示、历史加载、请求事件、录音和 STT 结果处理 |
| `src/renderer/src/voicePanel.ts` | 语音开关、音色选择和语音对话开关 |
| `src/renderer/src/settingsPanel.ts` | LLM Base URL、API Key、模型、温度和上下文设置 |
| `src/renderer/src/characterPanel.ts` | 26 套模型分组和动作列表 |
| `src/shared/` | 角色、音色、模型分类、表情、聊天类型和请求 ID |
| `scripts/prepare-models.ts` | 从外部 Live2D 源目录生成模型资源和 `manifest.json` |
| `scripts/asr_api.py` | Faster Whisper FastAPI 服务 |

## 启动流程

1. 主进程请求 Electron 单实例锁；第二实例退出并唤起已有窗口。
2. `ConfigService` 读取 `app.getPath('userData')/config.json`。
3. 配置损坏时备份为 `config.json.corrupt-<timestamp>` 并返回默认配置。
4. 校验并迁移旧配置；必要时原子写回规范化配置。
5. 创建 TTS、STT 和内存存储。
6. 从 `memory.json` 读取最近历史并恢复到当前会话。
7. 加载 `relationships.json`；若 JSON 根结构损坏，备份为
   `relationships.json.corrupt-<timestamp>` 后恢复空记录。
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
  -> ConversationManager 追加用户消息
  -> payload() 调用 buildCharacterSystemPrompt(current profile, current relationship snapshot)
  -> OpenAICompatibleProvider POST <baseUrl>/chat/completions
  -> chat:start
  -> chat:delta (可多次)
  -> chat:complete
```

规则：

- 同一 ChatManager 在流式回复期间有 `busy` 锁。
- 新消息在忙碌时返回错误，不启动第二次请求。
- 用户消息在 `chat:start` 时写入 `memory.json`。
- 助手消息只在完整回复成功且非空时写入。
- 空回复会作为错误处理，不会写入助手历史。
- 缺失 Base URL 时在请求前抛出可操作提示，不调用 `fetch`。
- Provider 兼容 `text/event-stream` 和非流式 JSON。
- SSE 尾部无换行和跨 UTF-8 chunk 均有专门处理。
- 请求使用外部 `AbortSignal` 和超时 `AbortController`；主动取消不产生错误事件。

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
   requestId，并提取有限的用户事实。
3. 只有当前 generation、当前角色的成功非空 `complete` 事件会进入提交队列。
4. 提交前再次检查当前状态；重复 `requestId` 直接丢弃。
5. `RelationshipMemoryStore.commit()` 在串行队列中合并记录并原子写入。
6. 关系写入失败只写错误日志并投递状态提示，不把聊天 complete、历史写入或
   TTS 变成错误事件；错误 reporter 自身抛错也会被隔离，保持提交 tail fulfilled。

错误、空回复、主动取消、过期 generation、无效候选和重复 requestId 不计入
`completedTurns`，也不更新用户事实。

`memory.json` 中只有：

```ts
{
  role: 'user' | 'assistant'
  content: string
  createdAt: number
}
```

它没有按角色分目录。角色切换时会清空记忆，因此当前角色与历史保持一致。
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
- 新配置和 memory 清空按事务顺序提交；失败时保留旧会话。

当前业务规则：切换角色会清空聊天历史。不要把它误认为缺陷，除非用户明确要求
改变产品规则。

五个角色均有结构化深度 persona。系统提示词包含角色背景、性格、语言、情绪、
互动、偏好、行为边界、当前关系阶段风格和该角色当前用户事实；人格和用户事实
都只在 main/shared 代码中组装，不发送完整提示词给 renderer。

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
    lastCompletedRequestId?: string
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
- `lastCompletedRequestId` 用于去重，重复回复不会重复计数。
- 用户事实只提取到第一个句子/分句标点，经过非空、长度上限过滤，并拒绝常见
  API key/token、健康/医疗事实及明显提示词注入或角色冒充内容；无效单条记录
  加载时重置为空，其他角色记录保留。
- JSON 根结构损坏时备份原文件并恢复空记录；备份成功后通过 renderer-ready 状态
  队列提示。
- `chat:clear` 和角色切换只清空聊天历史，不清空关系记忆。
- renderer/IPC 不读取、不枚举、不保存关系记忆。

模型切换采用“最新请求获胜”：

- 每次有效切换递增序号。
- 模型加载完成后只有当前序号可以挂载到 Live2D 舞台。
- 过期模型直接销毁，不更新当前模型、偏好、聊天角色或主进程会话。
- 最新请求失败时保留此前成功的模型，不让更早的过期请求回填。

## 配置

配置路径：

```text
%APPDATA%\live2d-mutsumi-streaming\config.json
```

实际 Electron userData 路径以 `app.getPath('userData')` 为准。手动测试应使用：

```text
--user-data-dir=<绝对测试目录>
```

核心结构：

```ts
interface AppConfig {
  llm: {
    baseUrl: string
    apiKeyEncrypted: string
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
}
```

默认关键值：

- LLM 模型：`deepseek-v4-flash`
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
`hasApiKey` 和可选的解密错误信息。保存时空 API Key 表示保留原值。

## IPC 边界

### renderer -> main，单向 `send`

- 窗口/模型：`status`、`renderer:ready`、`model:changed`、`model:switch-request`、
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

### main -> renderer

- 模型/动作/状态：`model:switch`、`action:play`、`app:status`
- 聊天：`chat:start`、`chat:delta`、`chat:complete`、`chat:error`、
  `chat:clear`
- 角色：`character:changed`
- 语音：`voice:play`、`voice:stop`、`voice:state`
- STT：`stt:result`、`stt:state`
- 表情动作：`ai:expression`

所有 IPC 通过 preload 白名单包装，不向 renderer 暴露 Node/Electron API。

renderer -> main 的通道注册集中在 `src/main/ipcHandlers.ts`。主进程传入
`ipcMain` 和接线上下文，上下文只暴露发送状态、可信来源检查、renderer-ready
标记、交互状态、当前服务 getter、配置 getter 和错误日志。这样可以在不启动
Electron 的测试中验证通道和关键行为。

本次拆分保持现有权限语义：只有 `renderer:ready` 检查可信 sender；其他通道的
安全加固不在搬家重构中顺手改变。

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

端口从 `voice.ttsEndpoint` 推导。应用自己的子进程会被管理并在关闭时退出；
应用探测到的外部服务不会被错误地强制接管。

`ElectronAudioSink` 解析完整 WAV 的 `fmt` 和 `data` chunk，以基础
`30000ms` 与“音频时长 + `15000ms` 余量”中的较大值作为播放超时。无法解析
WAV 时回退到基础 `30000ms`。正常结束、播放错误和主动停止都会清理计时器。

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

STT 同时只允许一个活动请求，并带有转写超时和子进程启动超时。

## 窗口与鼠标穿透

输出窗口：

- `transparent: true`
- `frame: false`
- `alwaysOnTop: true`
- `resizable: false`
- 初始覆盖主显示器工作区

主进程每 30ms 检查：

- 光标是否在模型边界内。
- 是否在面板边界内。
- 是否正在拖动模型。
- 是否正在拖动或缩放面板。

满足任一条件时拦截鼠标；否则使用 `setIgnoreMouseEvents(true)` 恢复穿透。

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
- 模型偏好保存键：`control-panel.model`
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
- 媒体权限只允许可信主 frame
- 单实例锁
- API Key 使用 `safeStorage`
- 403/失控导航防护和启动 fatal UI

当前没有完整 CSP 策略，也没有正式安装包、更新签名或发布流程。

## 构建产物

```text
out/main/index.js
out/preload/index.js
out/renderer/...
```

`out/` 可重新生成，不是安装包。`vendor/live2d.min.js` 是 classic script，
构建时会保留既有 warning，不能据此判定构建失败。
