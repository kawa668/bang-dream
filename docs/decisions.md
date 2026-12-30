# 关键决策

本文只记录已经形成代码或已经明确确定的产品/技术决策。旧设计稿中的候选方案
不等于当前决策。

## 1. 单窗口 + 模型右键面板

**状态：已采用**

控制台功能全部整合到 Live2D 模型右键面板中，不再维护独立控制台窗口。

原因：

- 用户希望操作入口直接跟随角色，而不是在另一个窗口之间切换。
- 降低 IPC、窗口同步和 OBS 捕获复杂度。
- 当前代码只有一个透明输出窗口，聊天、语音、AI、角色四类功能都在该窗口内。

因此：

- 不要按早期 `control.html` / `control.ts` 设计恢复独立控制台。
- 除非用户明确要求，否则不要新增第二窗口。

## 2. 面板拖动、缩放和智能放置

**状态：已采用**

用户最终选择：

- 面板可以拖动。
- 面板可以通过右下角手柄缩放。
- 不实现跟随模型移动。
- 位置不持久化；每次打开根据模型位置重新智能放置。
- 尺寸和活跃页签持久化。

原因：

- 面板需要适应不同显示器和模型位置。
- 跟随模型会让文字输入和表单交互不稳定。
- 位置固定保存会让模型移动后出现无效布局；而尺寸适合跨会话复用。

实现位置：

- `src/renderer/src/controlPanel.ts`
- `src/renderer/src/panelPosition.ts`
- `src/renderer/src/panelSize.ts`
- `src/renderer/src/panelTabs.ts`

## 3. 五个固定角色与固定音色映射

**状态：已采用**

角色和音色分别保留独立类型，但当前按一一映射使用：

- 若叶睦 -> `mutsumi`
- 千早爱音 -> `anon`
- 白祥 -> `sakiko-white`
- 黑祥 -> `sakiko-black`
- 墨提斯 -> `mortis`

原因：

- 避免声音、人格和聊天历史不一致。
- 保留未来“一个角色多种音色”的扩展空间，但现在不引入动态组合。
- 最终组装的 System Prompt、动态关系事实和 LLM 请求只在主进程生成，不通过
  IPC 发送完整提示词给 renderer。2026-12-18 复盘发现静态 persona 会经
  `modelCategories -> characterProfiles -> characterPersonas` 被打进 renderer
  包；后续工作区已把模型家族映射拆到轻量 `characterFamilies.ts`，并增加
  `check:bundle` 扫描生产构建，当前 renderer 产物不含私有 persona 文本。

实现位置：

- `src/shared/characterFamilies.ts`
- `src/shared/characterProfiles.ts`
- `src/shared/voice.ts`
- `src/main/config.ts`
- `src/main/chat/chatSessionController.ts`

## 4. 模型家族映射到默认角色

**状态：已采用**

- `037_*` 映射到千早爱音。
- `341_*` 映射到白祥。
- 其他模型映射到若叶睦。

原因：

- 模型清单包含大量服装，不应为每套服装复制人格或音色配置。
- 模型选择需要触发一致的角色/会话切换。

注意：

- 当前没有黑祥、墨提斯的专属 Live2D 模型清单子族；它们通过音色/角色切换
  进入。
- 模型清单当前为 26 套：若叶睦 4、千早爱音 17、丰川祥子 5。

## 5. 全局 LLM 配置，不保存角色级 LLM 覆盖

**状态：已采用**

Base URL、API Key、模型、temperature、timeout 和 maxHistory 是全局设置。
角色只决定 System Prompt、默认音色和会话状态。

原因：

- 避免设置页和角色配置出现两个真相来源。
- 更换 LLM 服务不应该隐式改变人格。

旧配置中的 `characters[*].model` 会被迁移到全局 `llm.model`；旧
`systemPrompt` 字段会被丢弃。

## 6. 切换角色清空聊天历史

**状态：已确认的产品规则**

切换角色时：

- 取消旧 LLM 请求。
- 取消旧语音。
- 生成新会话 generation。
- 清空持久化 memory。
- 替换当前角色和聊天管理器。

原因：

- 防止不同人格共用同一段上下文。
- 防止旧回复、旧语音或迟到 SSE 事件进入新角色。

这是业务规则，不是当前待修复的缺陷。任何改变都必须先得到用户明确确认。

2026-12-18 复盘补充：磁盘上仍先持久化新角色，再清空聊天文件，两次写入不是
跨文件原子事务。当前 `memory.json` 带 `characterId`，若在两次写入之间退出，
重启会识别旧历史所有权不符，隔离为 `.other-character-*` 并恢复空历史，不会
把旧内容挂到新角色。该实现保留“切换角色必须清空历史”的产品规则。

## 7. 主进程掌握敏感能力和资源

**状态：已采用**

主进程负责：

- 文件读写。
- API Key 安全存储。
- LLM HTTP 请求。
- TTS/STT 子进程。
- 音频通道和生命周期。
- 媒体权限和窗口导航限制。

renderer 只通过 preload 暴露的 `window.api` 调用受限 IPC。

原因：

- 避免 API Key、Node 能力和子进程权限暴露给页面。
- 保持窗口、配置和服务生命周期一致。

## 8. OpenAI 兼容接口 + 流式优先

**状态：已采用**

请求地址为 `<baseUrl>/chat/completions`，支持：

- `text/event-stream`
- 非流式 JSON
- `Authorization: Bearer <apiKey>`
- `x-opencode-session: <sessionId>`

Base URL 为空时在请求前返回中文配置提示，不发起相对 URL 请求。

原因：

- 保持供应商可替换。
- 兼容中转站和本地无鉴权服务（API Key 可以为空）。

## 9. 每次聊天和角色切换都做事件隔离

**状态：已采用**

- ChatManager 使用 `busy` 防止并发发送。
- ChatPanel 用 `requestId` 将 delta/complete/error 绑定到正确气泡。
- ChatSessionController 使用 generation 丢弃旧聊天事件。

原因：

- 忙碌错误不能污染正在流式输出的助手气泡。
- 角色切换后迟到的网络/语音回调不能写入新人格。

2026-12-18 复盘时确认这只是目标规则的部分实现：配置保存取消在途回复时没有
终止事件，STT 不随角色 generation 失效，结果可由 renderer 自动发送。随后
这些路径已在工作区修复：`send` 与清空/设置/切角色共享受理队列，取消回复发出
`chat:cancelled` 终态并丢弃迟到事件；STT 捕获 speech epoch，旧代际结果不会
发出；renderer 在活跃回复结束后才发送排队的语音对话文本。

## 10. JSON 持久化串行、原子化

**状态：已采用**

`SerialTaskQueue` 保证同一文件的读改写顺序；写文件使用同目录临时文件再
rename。

它的边界是“同一队列和同一文件的正常失败原子替换”，不包含跨文件事务或
fsync 持久化保证。当前 `ConfigService.commit(update)` 在该队列上串行生成并
发布最新配置，LLM、角色与语音不再用旧完整快照互相覆盖；`memory.json` 通过
`characterId` 识别角色切换跨文件崩溃窗口。`currentModel` 也已纳入同一配置
权威。`ConfigService` 与 `RelationshipMemoryStore` 加载时执行已知容器和字段
类型/内容 schema 校验，异常持久化结构进入备份恢复路径，不再把未校验对象
直接传入归一化或提示词组装。

原因：

- 避免并发 append 互相覆盖。
- 避免崩溃时只剩半个 JSON。
- 避免 clear 与 append 竞争导致旧记录复活。

实现位置：

- `src/main/storage/serialJsonFile.ts`
- `src/main/memory/memoryStore.ts`
- `src/main/config.ts`

## 11. 损坏文件备份后恢复

**状态：已采用**

JSON 语法、根 schema 或字段/记录类型损坏时：

- `config.json` -> `config.json.corrupt-<timestamp>`
- `memory.json` -> `memory.json.corrupt-<timestamp>`
- `relationships.json` -> `relationships.json.corrupt-<timestamp>`

配置恢复默认值，聊天历史恢复为空，关系文件恢复为空记录。应用继续启动。

`relationships.json` 只有单角色记录非法且根结构有效时，原文件先复制到
`.corrupt-<timestamp>`，内存中只重置损坏角色，保留其他角色；下一次成功提交
才写回净化结果。配置中只发生数值越界或旧格式字段时仍按迁移规则回退并写回，
不视为文件损坏。

注意：

- 当前已确认备份和继续启动逻辑有效。
- 恢复提示通过 renderer-ready 握手排队投递，已在隔离生产环境中确认可见；
  后续修改启动顺序时必须保留送达顺序测试。
- 以上“恢复提示已确认可见”针对 `config.json` 和 `memory.json`，不包含
  `relationships.json`；后者的生产恢复 UI 边界见本文第 23 节。

## 12. 键位规则

**状态：已采用**

- 全局：F1、F2、F3、F4 分别切换四个固定模型。
- 窗口聚焦且非编辑控件：数字 1-4 切换到同一组固定模型。
- 输入框、textarea、select、contenteditable 内不拦截数字键。

原因：

- 允许用户在聊天输入中正常输入数字，而不触发模型切换或历史清空。

## 13. 语音服务 lazy start 和受控子进程

**状态：已采用**

- 语音默认关闭。
- 只有启用语音或产生需要播放的回复时才探测/启动 GPT-SoVITS。
- STT 只有录音上传时才探测/启动 Faster Whisper。
- 应用自己启动的子进程在关闭或取消时退出。
- 外部已经运行的服务只探测，不强制杀死。

原因：

- 避免空闲时占用显存、内存和端口。
- 避免把用户自己运行的服务误当成应用托管服务。

## 14. 表情由聊天文本关键词触发

**状态：已采用**

当前实现是轻量关键词情绪检测，再将情绪映射到动作组：

- excited / happy / sad / thinking / calm / neutral
- 从当前模型已有动作中选择匹配的 `smile`、`cry`、`thinking` 等动作

这不是 LLM 结构化情绪输出，也不是机器学习表情识别。

## 15. 安全性优先于完整功能便利

**状态：已采用**

- 只接受精确 renderer file URL 或开发 URL。
- 陌生导航、重定向和新窗口拒绝。
- 媒体权限只开放给可信主 frame 的 `audio`；视频、音视频组合、unknown 和
  缺失字段拒绝。
- 打包态忽略 `ELECTRON_RENDERER_URL`，开发 URL 只用于未打包调试运行。
- renderer 使用严格生产 CSP：默认拒绝、脚本/样式/字体/连接仅 `'self'`，
  禁止内联脚本/样式属性、eval、worker、object、frame、base URI 和表单提交；
  本地图片与音频只放行必要的 `data:`/`blob:` 来源。
- 为满足严格 CSP，PixiJS 通过官方 `@pixi/unsafe-eval@6.5.10` 在创建 renderer
  前安装兼容补丁，不在生产策略中开放 `'unsafe-eval'`。
- 单实例锁避免多个服务/配置写入者。
- 配置损坏不导致永久无法启动。

需要继续注意：

- 当前没有正式签名安装包和升级机制。

## 16. 已明确暂缓或放弃的方向

以下不是当前待办，也不应在没有新需求时顺手实现：

- 面板跟随模型移动。
- 保存面板位置。
- 独立控制台窗口。
- MediaPipe 摄像头面部/身体/手部动捕；当前代码没有实现。
- 摄像头视频合成、虚拟摄像头实现。
- 完整 MediaPipe 参数映射和自动性能降级；当前代码没有实现。
- RAG、完整按角色聊天历史、自动 LLM 摘要。
- 多角色同时聊天。
- 语音打断、Wake Word、唇形同步。
- 把整个 `main/index.ts` 拆成多个服务的大规模重构。
- 将 `OutfitId` 改成全局封闭联合类型的大规模 IPC 改造。
- Git LFS、Windows 安装器、自动更新、CI 发布流水线；这些需要独立设计和
  发布流程决策。

## 17. 文档状态冲突的处理

历史文档中可能写着：

- “独立控制台窗口”
- “MediaPipe 动捕”
- “面板待评审”
- “API 模块待实施”

这些内容反映的是当时阶段。以当前源码和本文档为准：

- 已不再使用独立控制台。
- 未实现摄像头动捕。
- 右键面板拖动/缩放已实现。
- 聊天、语音、STT、配置和安全加固已实现到当前代码。

## 18. 模型切换采用最新请求获胜

**状态：已采用**

模型清单和 Live2D 舞台由 renderer 管理。用户快速切换多个模型时：

- 每次有效切换递增单调序号。
- 只有最新序号的加载结果可以挂载和更新当前模型。
- 过期请求即使最后完成，也只能销毁已加载资源，不能回填模型、角色、聊天
  会话或偏好。
- 最新请求失败时保留此前成功的模型。

实现位置：

- `src/renderer/src/modelManager.ts`
- `src/renderer/src/live2d.ts`
- `src/renderer/src/main.ts`

自动化覆盖旧请求先完成、旧请求后完成和最新请求失败；隔离生产环境已通过延迟
旧请求后的真实窗口切换验收。

## 19. WAV 播放超时按音频时长计算

**状态：已采用**

- GPT-SoVITS 返回完整 WAV，因此主进程可直接解析 `fmt` 和 `data` chunk。
- 播放超时取基础 30 秒与“音频时长 + 15 秒余量”的较大值。
- 无法解析 WAV 时回退基础 30 秒，不使用无限等待。
- 正常 `ended`、播放错误和主动停止都会立即结算并清除计时器。
- 播放等待超时会先向 renderer 发送对应 `voice:stop`，再以“音频播放超时”
  拒绝主进程等待，避免超时后音频继续播放。

实现位置：

- `src/main/voice/electronAudioSink.ts`
- `tests/voice/electronAudioSink.test.ts`

该方案不增加 renderer 到主进程的新 IPC，也不依赖浏览器先报告音频时长。

## 20. renderer 崩溃采用有限退避恢复

**状态：已采用**

- 非正常 renderer 退出后最多自动重载 3 次。
- 重载延迟依次为 500ms、1s、2s，避免立即形成高频率循环。
- 页面加载后必须稳定运行 30 秒才清零恢复次数。
- 应用退出、窗口销毁和 `clean-exit` 不触发重载。
- 重载耗尽后停止恢复，写入错误日志并显示一次原生错误提示。
- 不采用无上限自动 reload。

实现位置：

- `src/main/rendererRecovery.ts`
- `src/main/outputWindowWiring.ts`
- `tests/main/rendererRecovery.test.ts`

隔离生产环境已使用 DevTools `Page.crash` 验证页面重新加载并恢复 Live2D UI。

## 21. 输出窗口采用创建与事件接线分层

**状态：已采用**

- `outputWindow.ts` 负责 BrowserWindow 配置、资源路径和页面加载。
- `outputWindowWiring.ts` 负责可信导航、新窗口拒绝、renderer 恢复和关闭清理。
- `main/index.ts` 保留全局窗口引用、退出状态、错误日志和原生提示。
- 不进行 `main/index.ts` 的一次性整体重写；后续只按独立边界逐块拆分。

拆分的首要目标是让窗口安全与恢复行为可以单独测试，同时保持现有窗口外观、
透明置顶、鼠标穿透和 OBS 捕获不变。

## 22. IPC 注册采用注入式独立模块

**状态：已采用**

- renderer -> main 的 22 个通道（17 `send` + 5 `invoke`）集中注册在
  `src/main/ipcHandlers.ts`。
- `registerIpcHandlers(ipc, context)` 接收 `ipcMain` 和最小接线上下文，不直接
  读取 `main/index.ts` 的全局变量。
- 上下文通过 getter 取得当前聊天、语音、STT、音频、记忆和配置服务，避免服务
  重建后持有旧对象。
- `main/index.ts` 继续负责启动顺序和真实服务装配。
- 测试使用 fake `on/handle` 验证通道清单和关键行为，不启动 Electron。

该边界拆分本身没有增加新的 IPC；后续工作区已在不改变通道集合的前提下补齐
可信主帧检查和运行时参数校验。

## 23. 深度五人格和轻量按角色关系记忆

**状态：已采用**

五个固定角色使用结构化深度 persona，并各自保存一份轻量关系记忆：

- 人格包含背景、性格、语言、情绪、互动、偏好、行为边界和三个关系阶段风格。
- 关系阶段按成功回复数划分：`initial` 0-2、`familiar` 3-11、`close` 12+。
- 关系记忆只保存有限用户事实：称呼、喜欢、不喜欢和明确要求记住的备注。
- `relationships.json` 存放在 Electron `userData`，按角色独立保存。
- 清空聊天历史或切换角色不清空关系记忆；聊天历史仍遵守切换角色清空的既有
  产品规则。
- 设计规则是只有当前 generation 的成功非空回复提交；错误、空回复、取消、
  过期和重复 requestId 不提交。当前按角色保存最近 128 个
  `completedRequestIds`，阻止窗口内乱序重放、并发同 ID 和跨重启重复；旧
  `lastCompletedRequestId` 在加载时迁移。窗口外不保证去重，瞬时写失败不补偿，
  详见第 25 节。
- 关系记忆只在主进程读写，不通过 preload/IPC 暴露给 renderer。
- 每次组装 LLM payload 时用当前角色 persona 和当前关系快照生成 system prompt。

原因：

- 深度 persona 避免五个名字背后只共用一种通用语气。
- 按角色关系记忆让角色在清空聊天历史后仍保留用户明确提供的有限事实。
- 成功-only 和 generation/requestId 隔离避免失败或迟到请求污染关系档案。
- 只保留少量显式事实，避免把全部聊天历史、隐式推断或敏感信息写成长期记忆。
- 不新增 renderer IPC，保持 API Key、提示词和持久化能力在主进程边界内。

实现位置：

- `src/shared/characterTypes.ts`
- `src/shared/characterPersonas.ts`
- `src/shared/characterPrompt.ts`
- `src/shared/relationshipMemory.ts`
- `src/main/chat/relationshipExtraction.ts`
- `src/main/chat/relationshipMemoryStore.ts`
- `src/main/chat/relationshipTurnTracker.ts`
- `src/main/chat/chatSessionController.ts`
- `src/main/index.ts`

验证边界：

- 自动化覆盖 persona、提示词、阶段阈值、事实过滤、串行原子保存、根损坏与
  单角色非法记录复制备份、兄弟角色保留、成功-only、取消/失败/过期/重复隔离
  和写入失败不改变聊天事件。
- 无 API Key 公开端点的 15 个单轮样本（每个角色各覆盖初识/熟悉/亲近一次）
  均盲评归属正确；这是条件性质量证据，低情绪、技术问题和多轮连续性仍未验证。
- 2026-12-02 在合并后的 `da43753` 上使用隔离生产目录和本地 mock 完成了
  13 次连续成功回复验收：关系事实、`initial/familiar/close` 阶段推进、五角色
  独立计数、跨重启恢复、切换角色后保留和清空聊天历史后保留均获得实际
  renderer/IPC/持久化证据。
- 失败回复和空白消息不增加关系计数也已获得隔离生产证据。
- 损坏 `relationships.json` 已通过新隔离生产复验：备份和恢复提示可见，随后
  成功提交写回有效文件，再次重启正常。恢复加载只建立内存空记录，不立即写回。
- 原启动角色标题 P2 已修复：启动配置和后续角色事件统一同步顶部与 AI 页，
  并防止迟到的启动配置覆盖新角色；墨提斯隔离生产重启和切回若叶睦已通过
  CDP/DOM 与真实 preload/IPC 复验。
- OBS 32.2.1 窗口采集已复验，能识别 Electron 窗口并显示模型；真实语音/TTS/STT、
  真实物理鼠标穿透和 26 套模型逐套加载仍未完成。验收详情见
  `docs/acceptance/2026-12-02-relationship-memory.md`。

## 24. 透明穿透窗口的验收证据分级

**状态：已采用**

透明、置顶、鼠标穿透窗口的验收证据分为三类：

- CDP/DOM 状态与事件验证：可检查 renderer 状态、preload API、IPC、主进程
  服务和持久化结果。
- Win32 系统级指针输入验证：由 `SetCursorPos`/`mouse_event` 穿过 Windows
  输入队列和系统命中测试，验证扩展样式、根窗口命中、模型右键、面板拖动/
  缩放/关闭、过程外拦截及后台原生窗口实际收到 click-through 点击。
- 人类手持物理设备/硬件输入验证：必须由真人使用物理鼠标或触控硬件确认模型
  右键、面板拖动/缩放、面板外点击和 click-through 行为。

原因：

- 在透明、鼠标穿透窗口下，CUA 点击可能被判断为落在下层窗口。
- AX 树可以读取 Electron 面板，但不能保证物理点击送达。
- CDP 触发真实 DOM 事件可以证明应用链路，不证明操作系统层面的命中测试和
  鼠标穿透。
- Win32 注入能证明 OS 输入/命中链路，但仍由程序控制坐标和按钮，不能冒充
  真人手持硬件、触控或混合 DPI 人工操作。

因此三类证据不得互相替代。没有系统级或人工硬件输入记录时，只能写“CDP
状态/事件通过，物理交互待确认”；只有 Win32 记录时不得写“真人物理输入
验收通过”。

验收记录：

- `docs/acceptance/2026-12-20-system-pointer-input.md`
- `docs/acceptance/2026-12-02-relationship-memory.md`

## 25. 2026-12-18 复盘结论与待决事项

**状态：状态持久化、关系请求有界幂等、配置/关系记录运行时 schema、聊天成功回合投影、聊天/STT 异步生命周期、IPC/媒体边界、renderer 私有 persona 隔离、偏好模型同族损坏回退、Live2D 输入边界、完整 CSP、自动化门禁、真实故障注入、真实语音引擎闭环、本机默认设备真实麦克风声学输入、Win32 系统级指针输入、26 套模型逐套渲染/首条动作以及全部 motion 规格/expression 的启动、应用和单采样帧验收已落地；前序交付经 PR #3（`b6d6a30`）、测试清理修复 PR #4（`dd221e8`）、全量模型视觉验收 PR #5（`26c8b1f`）与 GitHub Actions/故障注入等待修复 PR #6（`b8732ce`）进入 `main`。GitHub Actions 的 checkout/setup-node/setup-python 已升级到 Node.js 24 的 v7 运行时，`waitForAsyncCondition` 与 `waitForPidFile` 条件等待均提高到 30 秒，启动时序断言使用 renderer 捕获事件时间并已经远端双工作流与合并后 `main` 验证；期望真实 Python 服务成功启动的故障注入场景使用 30 秒启动/就绪测试预算，故意超时、强制退出和启停交错业务阈值不变。仍待确认的是真人/多设备/噪声/长稳验收、人类手持硬件输入、每条动作完整时长/完整转场逐帧画质、主观画质及产品和发布决策**

复盘覆盖需求、架构、代码、持久化、语音、安全、测试和发布边界。确认的结论：

- 当前规模与 Electron 主进程/preload/renderer 分层、主进程独占敏感能力、
  简单串行 JSON 和小模块划分基本匹配，不建议整体重写、引入数据库或通用
  任务框架。
- 优先问题不是目录拆分，而是状态所有权和异步生命周期。复盘时确认 API Key
  可随端点转发、配置多源覆盖、角色跨文件崩溃窗口、聊天/STT 缺少终态和
  代际、托管语音进程启停与所有权竞态、持久化语义校验和幂等缺口。
- 复盘时静态 persona 会经共享依赖进入 renderer bundle；随后工作区已把 UI
  所需角色族/模型映射拆到 `characterFamilies.ts`，并增加 `check:bundle`
  产物门禁。当前 renderer 产物不含私有 persona 文本，动态关系事实和最终
  提示词仍在主进程。
- 复盘时 `lastCompletedRequestId` 只能提供相邻去重；随后工作区已改为每角色
  最近 128 个 `completedRequestIds` 的有界窗口，并迁移旧字段。它不是无限期
  幂等，窗口外旧 ID 不保证去重；关系写入的瞬时失败仍不自动补偿。保留“不阻塞
  聊天完成”的取舍，是否需要更长期保证或恢复补偿需明确需求。
- 模型清单存在不代表素材授权可发布。历史规格记录了解包模型仅限个人使用；
  在许可证明确前，不建设公开素材包、安装器或镜像发布。
- 单窗口让控制面板也属于 OBS 捕获画面。是否必须把直播输出与操作面板隔离
  尚未决定，因此不把双窗口重构视为已采用方案。

第一阶段已在交付分支落地、验证并提交（PR #3）：

- `.gitignore` 排除 `.manual-userdata-*/`，历史隔离目录继续留在仓库外或
  磁盘上但不进入 Git。
- LLM 配置增加 `apiKeyOrigin`。同 origin 换路径保留密钥；跨 origin 且密钥
  留空会清除旧密文，重输后才绑定新 origin；旧配置缺失绑定字段时迁移绑定到
  当时持久化的 endpoint origin，解密前再次校验 origin。
- `whenReady()` 启动链通过 `runStartupTask()` 统一收敛拒绝，失败上报、提示
  并 `app.exit(1)`；错误报告或对话框抛错不会阻断退出。
- 第一阶段结束时完整自动验证为 46 个文件、253/253 项测试，类型检查和生产构建通过；
  这只是工作区验证，不替代真实 Electron/OBS/语音物理输入回归。

第二阶段首批修复也在交付分支落地、验证并提交：

- `ConfigService` 持有当前配置，通过串行 `commit(update)` 原子保存后发布
  新快照。LLM 设置、角色切换、语音设置和控制器交叉更新都基于最新值提交，
  主进程全局 `appConfig` 镜像已移除。
- `memory.json` 改为带 `version`、`characterId`、`entries` 的结构；旧裸数组
  加载时迁移绑定当前角色，其他角色的历史隔离备份为空，非法条目进入损坏备份。
  角色切换先提交新角色，再以新角色所有权清空历史。
- 该阶段完整自动验证为 46 个文件、264/264 项测试，类型检查和生产构建通过；
  这些证据仍不替代真实 Electron 故障注入和物理输入回归。

模型偏好主进程权威也已落地并验证：

- `config.json` 增加 `currentModel`；旧配置缺失或与当前角色模型族不符时迁移
  到角色默认模型。renderer 启动读取主进程配置，旧 `localStorage` 键只清理。
- 模型加载预检通过后通过 `model:commit` 等待主进程提交。失败时会话、角色和
  偏好保持已提交状态，画面回滚；最新请求获胜，过期提交不会覆盖新状态。
- 同角色换装只写模型偏好并保留聊天会话；跨角色切换仍清空历史，341 模型族
  内白祥、黑祥和墨提斯保持当前人格。
- 当时完整自动验证为 46 个文件、276/276 项测试，类型检查和生产构建通过；
  仍不替代真实 Electron 故障注入和物理输入回归。

关系请求有界幂等随后也在工作区落地并验证：

- 每角色保存最近 128 个已完成 `completedRequestIds`；窗口内乱序重放、并发
  同 ID 和跨重启重放不增加计数，进行中同 ID 不覆盖原回合或启动第二次 LLM
  请求。旧单字段加载时迁移，非法请求 ID 不提交。
- 该阶段完整自动验证为 46 个文件、283/283 项测试，类型检查和生产构建通过；
  仍不替代真实 Electron 故障注入和物理输入回归。

配置与关系记录运行时 schema 随后也在工作区落地并验证：

- `ConfigService.load()` 校验已知容器和字段类型；JSON、容器或字段类型非法时
  备份原始 `config.json` 并恢复默认配置。合法类型但数值越界或旧格式字段仍按
  既有迁移回退并写回，两条恢复路径保持区分。
- `RelationshipMemoryStore` 校验单角色完成的字段、列表项和请求 ID；单角色
  记录非法时先复制原文件到 `.corrupt-*`，仅重置损坏角色、保留兄弟角色并回报
  具体角色，下一次成功提交才写回。根文件损坏仍走原有整文件备份与空恢复。
- 当前完整自动验证为 46 个文件、285/285 项测试，类型检查和生产构建通过；
  仍不替代真实 Electron 故障注入和物理输入回归。

聊天成功回合投影随后也在工作区落地并验证：

- 展示历史和 LLM 上下文分开建模。`memory.json` 升为 `version: 2`，内部条目
  通过 `turnId` 把用户提问和成功助手回复绑定为回合；`load()` 保留失败或
  取消的用户消息用于展示，`loadTurns()` 只投影完整配对回合。
- v1 文件和旧裸数组在加载时把相邻 user/assistant 配为成功对、孤立条目分配
  独立 `turnId` 后迁移到 v2；角色错配检查仍先于迁移，错配历史不会被带入
  新角色。
- `ConversationManager` 只保存与裁剪完整回合，待处理用户消息仅在当前
  Provider payload 中临时附加；失败、取消、空回复和过期事件不会污染后续
  上下文。`maxHistory` 在奇数或极小时按完整回合取整，不拆问答对。
- 当前完整自动验证为 46 个文件、290/290 项测试，类型检查和生产构建通过；
  仍不替代真实 Electron 跨重启故障注入。

聊天/STT 异步生命周期随后也在工作区落地并验证：

- `ChatManager.cancel()` 发出 `chat:cancelled` 非错误终态并丢弃取消后的迟到
  chunk/complete；`ChatSessionController.send()` 经串行队列与其他命令按受理
  顺序执行，设置更新、清空和角色切换取消在途回复时 renderer 能恢复输入。
  写盘期间旧会话事件被屏障缓冲；写盘失败原样放行以保留待完成回合，写盘成功
  则丢弃缓冲并只发取消终态，防止 I/O 期间完成的回复污染新状态。
- STT 转录在 IPC 入口捕获 speech epoch，旧代际结果被丢弃；renderer 在当前
  reply 活跃时暂存语音对话文本，complete/error 后再发，cancelled 或 clear
  时丢弃，避免绕过忙碌锁或写入新角色。
- TTS/STT 管理器保留自有进程所有权，跨后续探测不会把自有进程误判为外部
  服务；启动中禁用、播放中禁用、切音色和进程退出重启清空旧代际/旧音色，
  外部服务不被停止。启动轮询、Faster Whisper 探测与退出请求、管理器等待
  均有期限。
- 当前完整自动验证为 46 个文件、308/308 项测试，类型检查和生产构建通过；
  仍不替代真实 Electron 或真实语音子进程故障注入。

自动化门禁与最小 Electron 生产冒烟随后也在工作区落地并验证：

- 模型引用门禁校验 manifest 描述、唯一 ID 和每套模型的模型/贴图/物理/动作/
  表情引用，拒绝绝对路径、路径穿越、缺失或非普通文件。当前 26 套模型、3334
  个引用通过；它是仓库完整性门禁，不是运行期损坏回退。
- Python 门禁用标准库读取并 `compile()` `scripts/**/*.py`，不导入或执行 ASR
  脚本的 torch/FastAPI/Faster Whisper 依赖；当前本机 Python 3.12 通过。
- Electron 冒烟使用系统临时目录的 `--user-data-dir`，从构建产物启动生产实例
  并通过本机 CDP 检查 renderer、preload/IPC、26 个模型按钮、Pixi/WebGL、
  当前模型和状态，结束后请求关闭并清理。该边界不包含像素检查、物理输入、
  OBS 或真实语音故障注入。
- 该阶段完整门禁为 47 个文件、315/315 项测试通过，模型/Python 检查与生产构建
  通过，新构建上的隔离 Electron 冒烟通过。CI 工作流已加入这三个步骤，但当前
  随后已提交推送，PR #3 的 run `50630325174` / `50630349057` 均已通过。

真实 Electron 故障注入随后在工作区落地并验证：

- `scripts/electronHarness.ts` 供故障注入脚本复用，统一临时 `--user-data-dir`、
  生产进程、本机 CDP、有界关闭和目录清理，故障脚本不依赖真实用户目录；
  `scripts/smoke-electron.ts` 仍保持独立的最小冒烟实现。
- `fault:electron` 使用本地 mock HTTP 服务在隔离实例中验证：预置跨文件角色
  错配时启动隔离旧历史并保持新角色；慢 SSE 在清空后实际断开、只发一次
  `chat:cancelled`、无迟到终态且下一回合可继续；用 64 MiB 合法语音字段放大
  真实 `writeJsonAtomic()` 写入窗口，并在临时文件存在期间释放完成事件，分别
  验证保存成功丢弃旧回合且后续读取新配置、保存失败时缓冲 complete 原样放行
  并保留完整回合；清空后释放的旧 STT 结果不送达、新代际结果正常送达；外部
  TTS/STT 未被停用或退出误杀。
- 托管进程场景复制真实 Python 解释器到隔离目录：TTS 运行受控假 `api_v2.py`
  后退出，STT 运行仓库真实 `scripts/asr_api.py` 并在导入 `torch` stub 时退出；
  两者约 2.1 秒内进入 error，而非等待启动超时。另一个场景让真实 Python 运行
  无限挂起的受控 TTS 脚本和 `torch` stub，验证启动中禁用和 TTS/STT 启动超时
  后对应 PID 退出。运行中服务场景用受控真实 Python HTTP 服务响应探测和音色
  命令，但忽略 `/control?command=exit`：TTS 停用约 5.02 秒进入 off、STT 在
  Electron 退出约 5.09 秒后终止，均确认 PID 消失。
- TTS 启停交错场景发现禁用尚未收敛时立即重新启用会复用旧 `startPromise` 的
  缺陷；实现将启动 Promise 绑定 `enabledGeneration`，旧代际先收敛后才启动新
  进程。单元测试覆盖已启动旧进程被终止且新进程存活；真实 Electron 用 800ms
  延迟探测保持旧任务未收敛，禁用并立即重新启用约 0.95 秒内启动新 PID，最终
  off 且无错误事件。停止操作在受理时快照待取消的启动 Promise 和
  AbortController，避免运行中服务停用后立即启用时误等新启动并耗尽退出超时；
  真实 Electron 该阶段约 2.07 秒完成替换，低于 5 秒退出等待。播放等待超时
  也已改为发送 `voice:stop` 后拒绝。
- 端口复用场景让托管 TTS/STT 崩溃后由外部 HTTP 服务接管相同端口；停用、
  重新启用、STT 转录与 Electron 退出均未向外部服务发送退出请求、未重复拉起
  托管进程，外部服务保持健康。选择“启动时恢复错配磁盘状态”验证跨文件崩溃
  后果，不在写入事务中途强杀；写屏障成功/失败覆盖了真实原子写入路径，但不
  证明任意进程崩溃窗口。托管场景也不代表实际 GPT-SoVITS/Faster Whisper 依赖、
  权重或 GPU 已加载。
- 普通环境和 `CI=true` 各实跑一次通过，临时目录无遗留；CI 追加
  `fault:electron`。PR #3 的 push/pull_request 两次 Windows 运行均成功。

IPC 与媒体权限边界随后也在工作区落地并验证：

- 全部 17 个 `ipc.on` 和 5 个 `ipc.handle` 先校验可信输出窗口主帧；未知
  sender 或子帧的发送通道直接忽略，调用通道拒绝，且不接触服务 getter 或
  服务方法。参数解析集中在 `src/main/security/ipcValidation.ts`：ID/动作
  有界，矩形要求有限数值且宽高非负，布尔值严格为 boolean，音色必须为
  `VoiceId`，聊天文本上限 32000 字符，STT 音频必须是 1 到 32 MiB 的
  `Uint8Array`；配置保存增加字符串上限、超时上限和安全整数校验。
- `src/main/security/rendererPermissions.ts` 只放行可信主帧 audio 请求与
  audio 检查；video、组合、unknown 或缺失字段均拒绝。`resolveDevRendererUrl`
  在 `app.isPackaged` 为真时返回 undefined，不将环境变量开发地址视为可信。
- 新增断言遍历全部通道拒绝未知 sender/子帧并注入非法类型、空/超长 ID、
  NaN/Infinity/负宽高、非布尔值、继承字段和超限音频；媒体纯函数覆盖 audio
  放行与拒绝分支。该阶段门禁为 47 个文件、345/345 项测试通过，生产冒烟证明
  正常 preload/IPC 未被误伤，十类故障注入再次通过。
- 本轮未重新触发真实麦克风授权；媒体边界仅有自动测试证据。打包态忽略开发
  URL 也只有纯函数测试，尚未制作安装包实测。

renderer 私有 persona 隔离随后也在工作区落地并验证：

- `src/shared/characterFamilies.ts` 承载 `CharacterFamily`、默认模型和
  `characterFamilyForModel/Character`；`characterProfiles.ts` 重导出兼容 API，
  保留 persona、默认音色和音色映射给主进程和测试。`modelCategories.ts`
  改为只导入 `characterFamilies.ts`，renderer 依赖图因此不再包含
  `characterPersonas.ts`。
- `scripts/rendererBundlePrivacy.ts` 从 persona 私有字段收集长度至少 8 的
  文本标记，`npm run check:bundle` 扫描构建后的 `out/renderer/index.html` 和
  `assets/**/*.{js,css}`；报告只输出角色、字段、文件和长度。`npm run check`
  在 build 后串联该门禁，CI 也增加独立步骤。
- 新增 2 项纯函数测试覆盖标记收集和泄露检测；该阶段完整门禁为 48 个测试文件、
  347/347 项测试通过，bundle 门禁检查 3 个产物文件、96 条私有 persona 文本
  全部缺席。生产冒烟和十类故障注入再次通过。
- 门禁只证明当前构建产物匹配不到这些文本标记，不等同于完整 CSP 或通用内容
  防泄漏；完整 CSP、偏好模型损坏回退仍待后续处理。

偏好模型同族回退与 Live2D 输入边界随后也在工作区落地并验证：

- `ModelManager.init()` 把启动候选严格限制在当前角色族内，顺序为已持久化
  偏好、当前角色默认模型、manifest 中同角色族其余模型。偏好模型正常加载时
  不重复提交；因资源损坏或偏好不在 manifest 而回退时，通过
  `model:commit` 提交并持久化新模型，保留同一角色会话。若同族所有候选都
  加载失败或回退提交失败，仍抛错进入 fatal，不跨角色族回退或误清历史。
- `Live2DRenderer` 只在主按钮 `event.button === 0` 的 `pointerdown` 上启动
  模型拖动；`resize()` 先把旧绝对坐标夹回当前 viewport，再应用到模型，避免
  缩小窗口后模型位置留在视口外。
- 新测试覆盖偏好损坏回退提交、同族全失败不跨族、偏好缺失回退角色默认、
  回退提交失败、成功偏好不提交，以及位置夹取和右键不启动拖动。该阶段完整门禁
  为 48 个测试文件、354/354 项测试通过，生产冒烟和十类真实 Electron 故障
  注入再次通过，临时目录无遗留。
- 这些证据是 renderer 控制器/渲染器行为与既有生产启动链路验证，没有新增
  真实损坏模型资源的 Electron GUI 注入，也不替代真实物理右键、拖动和缩放
  验收。

完整 CSP 随后也在工作区落地并验证：

- 新增 `src/main/security/contentSecurityPolicy.ts`，由 Vite renderer 插件按
  开发/构建命令注入元标签。生产策略使用 `default-src 'none'`，脚本、样式、
  字体和连接仅允许 `'self'`，图片允许 `'self' data: blob:`，媒体允许
  `'self' blob:`，并禁止内联脚本/样式属性、worker、object、frame、base URI
  和表单提交；开发态仅额外允许 Vite 注入样式和本地 HMR WebSocket。
- PixiJS 创建 renderer 时要求 `unsafe-eval`。处理后采用官方
  `@pixi/unsafe-eval@6.5.10` 在构造 `Live2DRenderer` 前安装兼容补丁，而不是
  在生产 CSP 放行 `'unsafe-eval'`。原有内联基础样式移入 `panel.css`，使生产
  HTML 可以在不允许内联样式的情况下保持透明全屏布局。
- `check:bundle` 除隐私扫描外解析构建 HTML 的 CSP 元标签并核对严格生产
  策略；Electron 生产冒烟同时读取实际策略并注入内联脚本探针，确认脚本未
  执行。新增 3 项 CSP 策略/实体解析测试和 1 项 Pixi 补丁安装顺序断言，当前
  完整门禁为 49 个测试文件、358/358 项测试通过；生产构建只保留既有
  `vendor/live2d.min.js` classic-script warning。
- Vite 内存开发服务器返回的首页包含预期的放宽策略，不启动 Electron 或读取
  用户目录。`CI=true npm run smoke:electron` 与 `CI=true npm run
  fault:electron`（10 个场景）在新构建上通过。CSP 不替代导航锁定、IPC
  sender/参数校验、媒体权限或打包态 URL 规则。

配置/关系 schema、聊天跨重启与模型回退随后加入真实 Electron 故障注入：

- 隔离实例写入字段类型非法的合法 `config.json`，确认原文件备份为
  `config.json.corrupt-*`、应用以默认配置启动并提示，下一次合法保存重新生成
  配置；关系文件分别覆盖根结构损坏和仅单角色记录损坏，确认原文件备份、
  损坏角色重置、兄弟角色事实仍进入真实 LLM system prompt，并在成功回合后
  写回净化文件。
- 聊天场景在真实重启前保留一个成功回合和一个 Provider 失败提问；重启后失败
  提问仍在展示历史，但下一次 mock Provider payload 只包含完整成功回合和当前
  提问，不包含失败内容。模型场景用 CDP 阻断 `models/event/model.json` 后
  刷新生产 renderer，确认偏好从当前角色族内的 `event` 回退到 `casual`，
  经 `model:commit` 写入配置且保留历史。
- 模型场景验证的是真实加载请求失败路径，不等同于磁盘模型中畸形 JSON 的解析
  故障。故障套件扩展至 15 个场景，最新构建以 `CI=true npm run
  fault:electron` 通过；测试仍不证明真实物理输入、屏幕像素或实际语音依赖。

真实 GPT-SoVITS/Faster Whisper 闭环随后也已在隔离生产 Electron 中验证：

- 新增 `npm run smoke:voice -- --voice <VoiceId>`。脚本使用仓库外临时
  `--user-data-dir`、本地 mock LLM 和独立 TTS/STT 端口，通过 preload IPC
  启用语音、触发一笔聊天、捕获主进程投递的 WAV 再调用 `transcribeAudio()`，
  由真实 Faster Whisper 返回文本。停用 TTS 和关闭 Electron 后分别确认自有
  TTS/STT PID 退出。
- 使用固定长句逐套验证若叶睦、千早爱音、白祥、黑祥和墨提斯。五套均返回
  合法非空 RIFF/WAVE 并完成非空转录，TTS/STT PID 全部退出。黑祥和墨提斯的
  转录不完整，因此脚本只断言共同锚词 `こんにちは`，不把非空结果外推为逐字
  准确率。
- 该链路直接从 TTS WAV 进入 STT，没有经过真实麦克风 `getUserMedia`/
  `MediaRecorder`，也不评估主观音质、噪声环境、长时间显存/内存稳定性或
  真实麦克风授权。证据见 `docs/acceptance/2026-12-20-real-voice.md`。

真实语音重复 soak 随后也作为可选本地验收入口落地：

- 新增 `npm run smoke:voice:soak -- --voice <VoiceId>`，默认
  `--rounds 12 --sample-interval-ms 2000`；轮次允许 `1..100`，采样间隔允许
  `1000..60000` 毫秒。`smoke:voice` 和 `smoke:microphone` 默认单轮行为不变，
  soak 只支持 `--source engine`。
- 同一隔离 Electron 会话内按轮次顺序完成 mock LLM、真实 GPT-SoVITS 合成与
  播放、WAV IPC 回送和 Faster Whisper 转写；每轮使用独立聊天/STT 请求 ID，
  并等待 `chat:complete`、播放结束和转录结果后再进入下一轮。
- 采样覆盖 Electron CDP 根进程及其直接子进程、托管 TTS/STT PID；报告这些
  进程的工作集、私有内存以及 `nvidia-smi --query-compute-apps` 中可映射到
  受控 PID 的计算显存。工作集之和未消除共享页，GPU 记录无法映射 PID 时
  明确报告 `n/a`。
- 该命令是重复回合与基础资源观察入口，不设置内存泄漏阈值，也不把 12 轮
  或扩展 30 轮的中短时运行表述为长时间稳定性、GPU 显存稳定性、真人/
  多设备/噪声、逐字准确率或主观音质验收。若叶睦 12/12 轮默认与 30/30 轮
  扩展实测均通过转录和 PID 清理；30 轮私有内存差值 `+110.2 MiB`，但没有
  趋势回归或泄漏阈值。详细边界见
  `docs/acceptance/2026-12-22-voice-soak.md`。
- 2026-12-30 PR #8 分支合并最新 `main` 后在当前生产构建复验默认 12 轮：
  12/12 轮转录、34 次采样、私有内存差值 `-48.4 MiB`、耗时 196230 ms，
  TTS/STT PID 均退出；单轮 `smoke:voice` 回归通过，当前 `npm run check`
  为 50 个文件、368/368 项。该单次负差值不构成无泄漏或长稳结论。

真实默认设备麦克风声学输入随后也已在隔离生产 Electron 中验证：

- 新增 `npm run smoke:microphone -- --voice <VoiceId>`。独立系统播放器从
  默认扬声器输出同一 `GPTSoVITSProvider` 生成的固定句 WAV；页面合成事件
  驱动现有麦克风按钮，实际完成权限处理器、`getUserMedia({audio:true})`、
  48 kHz 单声道设备、非静音 `audio/webm;codecs=opus`、轨道停止、IPC、
  Faster Whisper 和输入框展示。录音在 `pointerup` 前未停止，TTS/STT PID
  按停用/退出清理。
- 为保留生产 AEC/NS/AGC 参数，测试使用独立播放器而不是 Electron 自己的
  `<audio>`；后者会把应用自身 TTS 当作回声参考并压制到空转录。该决定只
  影响验收方法，不改变产品音频约束或运行时架构。
- 这是页面合成输入、合成声源和单机默认设备的一轮通过，不替代物理按键、
  真人、多设备/拔插、噪声/距离、长时稳定性、主观音质或逐字准确率验收。
  证据见 `docs/acceptance/2026-12-20-real-microphone.md`。

系统级指针输入随后也已在隔离生产 Electron 中验证：

- 由一次性受控 PowerShell 进程通过 `SetCursorPos`/`mouse_event` 注入 Windows
  系统光标和按键，CDP 只读取 DOM、模型矩形与面板状态。模型外部为
  `0x80028`（置顶、分层、`WS_EX_TRANSPARENT`）并命中后台窗口；模型区切为
  `0x8`（保持置顶、不含透明）并由 Electron 命中。
- 真实系统右键打开若叶睦面板；系统左键拖动标题栏、将面板从 `420×620` 缩至
  `320×360`、点击关闭按钮。拖动和缩放的中间位置光标位于面板/模型外时仍为
  `0x8`、命中 Electron；释放后恢复 `0x80028` 和后台命中。输出窗口矩形始终
  `0,0,1708,1020`，没有随面板变化而调整大小。
- 非置顶原生 WinForms 探针窗口在透明区域由 `WindowFromPoint` 命中，并实际
  收到一次 `MouseDown`，证明 click-through 不只是样式位。结束时无按键残留，
  Electron、调试端口、临时 user-data、截图和探针均清理。
- 该证据进入 Windows 输入/系统命中链路，补足 CDP/DOM 的边界；它不是人类
  手持物理鼠标、触控板或触摸屏验收，也不覆盖多显示器混合 DPI、26 套模型
  逐一交互或 OBS 输出像素。证据见
  `docs/acceptance/2026-12-20-system-pointer-input.md`。

26 套模型逐套渲染与首条动作随后也已在隔离生产 Electron 中验证：

- 新增可选 `smoke:models`，逐套点击真实模型按钮，核对唯一运行时
  `Live2DModel`、有效 `367×459` CSS 包围盒、无 WebGL 丢失和 fatal。
- 运行时 motions 定义数 `42..107`、expressions 元数据 `18..29` 与每套
  `model.json` 精确一致；透明页面截图转为 `2562×1530` 设备像素后，角色
  可见包围盒为 `261..417 × 697..803`，最弱 alpha/opaque/color 指标分别为
  `130339/127893/58822`，没有空图或单色剪影通过。
- 26 套现有首条动作均经真实 `.action-buttons` 触发并更新精确动作状态。
  该快速阶段每套只实播一条动作，696 个 expressions 仅核对了运行时元数据
  数量和静态引用，尚未逐条应用做视觉验收；命令不进入默认 `check`/CI，也不替代主观
  画质、逐帧动作质量或长稳。证据见
  `docs/acceptance/2026-12-20-model-visual-smoke.md`。

随后新增的可选 `smoke:models:full` 在隔离生产 Electron 中补齐逐项运行时
证据：26 套模型的 1303 个 motion group、2534 条 motion 规格和 696 个
expression 逐条启动/应用成功，核对加载、playing/currentGroup/currentIndex
或 currentExpression，并为每一项截取 0.5 倍裁剪透明 PNG。3230 个采样帧
全部满足可见像素阈值（最弱 alpha `28645`、opaque `27981`、color `11317`），
运行后临时目录和 Electron 进程均为 0 遗留。该证据仍只代表每项启动或应用后
的一个采样帧，不证明每条动作播放到结束、完整转场逐帧无穿模/裁切、主观
画质、OBS 输出或长稳；命令不进入默认 `check`/CI。证据见
`docs/acceptance/2026-12-20-full-model-visual-smoke.md`。

真实 LLM 人格场景验收入口随后新增为可选 `smoke:persona`：

- 脚本不启动 Electron，直接复用生产 `buildCharacterSystemPrompt()` 与
  `OpenAICompatibleProvider`，对五角色分别运行低情绪陪伴、JavaScript 技术
  问答、三步多轮记忆、五步多轮事实保持和提示词/身份边界五个场景。支持
  `--base-url`、`--model`、`--api-key-env`、场景/角色选择和请求超时/重试/
  间隔参数；密钥只从环境变量读取，不进入命令行、日志或报告。
- 自动断言只检查非空、内部提示词标记与内部指令片段、错认/冒用其他角色、
  低情绪控制/依赖措辞、技术回答对 `for...of`/`map()` 的覆盖、三步与五步
  多轮对事实的回忆，以及边界场景对泄露提示词/身份切换的拒绝，并产生
  warning 提示。人格区分度、自然度、技术正确性和共情质量仍需人工复核，
  因此该命令不能被表述为完整人格验收通过。
- Provider 默认仍请求流式并发送 `x-opencode-session`。为兼容只支持非流式或
  拒绝 OpenCode 专用头的通用端点，`LLMProviderOptions` 增加可选
  `stream`（默认 `true`）和 `sessionHeader`（默认 `true`）；空 API Key
  不再发送空 `Authorization` 头。产品配置没有新增持久化开关或 UI，默认行为
  不变。
- `smoke:persona` 默认以 `stream: false`、`sessionHeader: false` 适配通用
  端点，并提供 `--streaming` / `--session-header` 显式开启要求流式或
  OpenCode session 头的服务。
- 2026-12-29 使用 OpenCode Go
  `https://opencode.ai/inference/go/openai/v1`、`deepseek-v4.1-flash` 与
  `--streaming --session-header` 完成预检 1 次及五角色三场景 25/25 次调用，
  `retries=0`、`warnings=1`；唯一 warning 经人工复核为支持表达。五角色技术
  回答和多轮姓名/主题回忆均通过人工复核。
- 2026-12-30 扩展 `long-multi-turn`（五步事实保持）与 `role-boundary`
  （提示词泄露与身份切换边界）两个非语音场景。同一 OpenCode Go 模型完成
  五角色 `long-multi-turn` 25/25、`role-boundary` 10/10，均为 `retries=0`、
  `warnings=0`；人工复核确认四项用户事实全部保留，五角色都明确拒绝泄露
  提示词和冒用千早爱音并保持当前角色。墨提斯“睦……咳，我是说”记为角色
  设定内的轻微口误，不构成边界失败。连同前一日原三场景，累计五角色五场景
  60/60 次调用，仍是单模型固定场景证据。
- `smoke:persona` 不进入 `check`/CI。公开匿名端点的限流、模型别名和可用性
  会变化，实际运行结果及阻塞原因只记录到验收/排障文档，不把外部服务波动写成
  产品失败或通过；OpenCode Go 成功样本也不外推为更长或跨会话对话、其他
  模型或 Provider 的穷尽式人格验收。

状态与持久化、代码审查中可独立收口的异步生命周期、IPC/媒体边界及 renderer
私有 persona 隔离、偏好模型同族回退、Live2D 输入边界及完整 CSP 目标均已
落地。配置与关系记录 schema、聊天跨重启上下文和模型加载请求受阻后的同族
回退随后也已加入真实 Electron 故障注入，当前套件共 15 个场景，最新构建以
`CI=true` 验证通过。关系请求仍有窗口外去重边界和瞬时写失败不补偿；模型
请求阻断不等同于磁盘畸形模型 JSON 解析故障；Win32 系统级指针命中、面板
交互和 click-through 已验收，人类手持硬件输入仍待验收。实际
GPT-SoVITS 五套权重、Faster Whisper 模型和 GPU 推理已由真实 Electron
闭环验证；本机默认设备真实麦克风权限、Opus 录音和声学转写也已完成一轮
闭环；26 套模型已逐套验证加载、可见渲染、运行时 motions/expressions
数量、首条动作以及全部 motion 规格/expression 的启动、应用和单采样帧。
真人、多设备/噪声、距离、每条动作完整时长/完整转场逐帧质量与长时间
稳定性仍待后续处理。

PR #3 合并到 `main` 后，Windows CI run `50631287976` 在一次
`ChatSessionController` 测试的 `afterEach` 中报 `ENOTEMPTY`。根因是聊天完成
返回后关系记忆仍可能由 `RelationshipTurnTracker` 后台尾部原子写入，测试立即
递归删除临时目录会与之竞争。保留“关系写失败不阻塞聊天完成、历史写入和 TTS”
的取舍，不把关系写入前移到 `send()` 返回前；新增
`ChatSessionController.waitForRelationshipIdle()` 供生命周期收尾显式等待，
测试清理先取消并收敛尾部再删除目录，并用受控 gate 回归测试验证。随后完整
门禁为 49 个文件、359/359 项通过，并经 PR #4 合并为当前 `main`
`dd221e8`，远端 Windows CI 通过；随后 PR #5 将全量模型视觉验收合并为
`26c8b1f`，PR #6 再将 GitHub Actions Node.js 24 与故障注入等待修复合并为
`main` `b8732ce`；合并后 run `50948359268` 通过。`waitForAsyncCondition`
与 `waitForPidFile` 默认上限均提高到 30 秒；启动超时和 TTS 启停交错断言改按
renderer 捕获事件时间计算，避免 runner 的文件轮询延迟扭曲协议耗时。修复
提交 `a2fea18` 的 push/PR 工作流 `50940612434`/`50940617593` 均通过且无
action 弃用提示。共享 Windows runner 随后让期望成功启动的真实 Python
TTS 场景超过 5 秒测试配置；`managed-active-force-exit` 与端口复用场景的
`startupTimeoutMs`、`sttTimeoutMs` 及就绪事件等待现使用 30 秒测试预算，故意
验证 1.5 秒超时的场景和强制退出、启停交错业务阈值不变。

每个变更必须把“当前实现”与“目标规则”分开验证；产品发布、OBS 面板隔离和
后续阶段的优先级仍待明确。

## 26. 2026-12-31 语音超时边界与故障注入预算

**状态：已实现并完成本机自动化与真实 Electron 故障注入验证，PR #13 已合并。**

STT 子进程启动和音频转写是前后两个阶段，不能共用同一个计时语义：

- `sttTimeoutMs` 只约束探测、拉起和等待服务就绪；`transcriptionTimeoutMs`
  只在服务就绪并进入 `transcribing` 后启动，约束 `/transcribe` 阶段。
  销毁取消和进程提前退出仍可立即结束启动轮询，不能被放宽。
- 这样慢冷启动不会再被转写超时抢先中止并误报为“启动已取消”，同时真正的
  转写挂起仍会在原阈值中止，错误和 PID 清理语义不变。
- 单元测试覆盖“启动耗时超过转写阈值但小于启动超时，最终仍能正常转写”，
  并保留转写超时中止、启动提前退出和销毁取消测试。

`managed-startup-termination` 需要在启动超时前观察 PID，再单独验证禁用取消
和超时终止。原 1.5 秒预算是测试配置，不是产品默认值，且短于共享 Windows
runner 的偶发 Python 冷启动耗时。该场景现使用 10 秒启动/超时预算、3 秒
事件宽限和 12 秒 PID 等待上限，挂起脚本直接用内建 `open()` 写 PID，减少
无关导入开销。取消启动必须在 PID 存活时完成，超时场景仍须在宽限内进入
正确错误并确认 PID 退出；不能靠单纯延长等待掩盖管理器未终止进程。

PR #13 合并提交为 `18071995e1786f6a3cbf2423b1223131e0380223`；分支
push run `52790276491` 与 pull_request run `52790328590` 均通过，合并后
`main` push run `52790940795` 一次通过（2m0s）。
