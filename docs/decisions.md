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
- System Prompt 只存在于共享常量/main 可加载代码中，不发送完整提示词给
  renderer。

实现位置：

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
- ChatSessionController 使用 generation 丢弃旧会话事件。

原因：

- 忙碌错误不能污染正在流式输出的助手气泡。
- 角色切换后迟到的网络/语音回调不能写入新人格。

## 10. JSON 持久化串行、原子化

**状态：已采用**

`SerialTaskQueue` 保证同一文件的读改写顺序；写文件使用同目录临时文件再
rename。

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

JSON 语法损坏时：

- `config.json` -> `config.json.corrupt-<timestamp>`
- `memory.json` -> `memory.json.corrupt-<timestamp>`

配置恢复默认值，聊天历史恢复为空。应用继续启动。

注意：

- 当前已确认备份和继续启动逻辑有效。
- 恢复提示通过 renderer-ready 握手排队投递，已在隔离生产环境中确认可见；
  后续修改启动顺序时必须保留送达顺序测试。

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
- 媒体权限只开放给可信主 frame。
- 单实例锁避免多个服务/配置写入者。
- 配置损坏不导致永久无法启动。

需要继续注意：

- 当前没有完整 CSP。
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

- renderer -> main 的现有 21 个通道集中注册在 `src/main/ipcHandlers.ts`。
- `registerIpcHandlers(ipc, context)` 接收 `ipcMain` 和最小接线上下文，不直接
  读取 `main/index.ts` 的全局变量。
- 上下文通过 getter 取得当前聊天、语音、STT、音频、记忆和配置服务，避免服务
  重建后持有旧对象。
- `main/index.ts` 继续负责启动顺序和真实服务装配。
- 测试使用 fake `on/handle` 验证通道清单和关键行为，不启动 Electron。

本轮是保持行为不变的边界拆分。没有增加新的 IPC，也没有改变 sender 权限
语义；安全加固必须另立任务并补充对应行为测试。

## 23. 深度五人格和轻量按角色关系记忆

**状态：已采用**

五个固定角色使用结构化深度 persona，并各自保存一份轻量关系记忆：

- 人格包含背景、性格、语言、情绪、互动、偏好、行为边界和三个关系阶段风格。
- 关系阶段按成功回复数划分：`initial` 0-2、`familiar` 3-11、`close` 12+。
- 关系记忆只保存有限用户事实：称呼、喜欢、不喜欢和明确要求记住的备注。
- `relationships.json` 存放在 Electron `userData`，按角色独立保存。
- 清空聊天历史或切换角色不清空关系记忆；聊天历史仍遵守切换角色清空的既有
  产品规则。
- 只有当前 generation 的成功非空回复提交；错误、空回复、取消、过期和重复
  requestId 不提交。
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

- 自动化覆盖 persona、提示词、阶段阈值、事实过滤、串行原子保存、根损坏备份、
  成功-only、取消/失败/过期/重复隔离和写入失败不改变聊天事件。
- 无 API Key 公开端点的 15 个单轮样本（每个角色各覆盖初识/熟悉/亲近一次）
  均盲评归属正确；这是条件性质量证据，低情绪、技术问题和多轮连续性仍未验证。
- 本执行环境未完成生产 GUI 验收，不能宣称当前生产窗口持久化或五角色实机切换
  通过。
