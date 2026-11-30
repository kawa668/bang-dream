# 项目交接

更新时间：2026-11-30
仓库：`https://github.com/kawa668/bang-dream.git`
当前执行 worktree：detached HEAD
当前稳定基线：`6d0de4172194ffb5d16ab0dc6f7b7bff4352ae18`
标签：`v0.1.0-review-hardening`
人格深化实现基线：`e22bbcd9aca2c2b4569c5c908c6d4f9d292571d5`
当前实现 HEAD：`2a1c236`

当前 detached worktree 从 `e22bbcd` 出发，已完成深度人格和关系记忆实现；
`2a1c236` 尚未 push，也未获得远程 CI 结论。不要把该 worktree 状态混同于
已更新的远程 `main`。

当前 `main` 在稳定基线上加入恢复提示时序修复、模型快速切换竞态修复、WAV
播放超时修复、renderer 有限自动恢复、输出窗口边界拆分、交接文档和 GitHub
Actions 检查工作流，并继续拆出主进程 IPC 注册。远程 Windows CI 已首次通过，
详见本文件“最近已完成工作”。

## 一、项目目标

项目是一个 Windows Electron 桌面 Live2D 角色应用，当前功能包括：

- 透明、置顶、鼠标穿透的 Live2D 输出窗口。
- 26 套 Live2D 模型，模型右键控制面板集成聊天、语音、AI 设置和角色/动作。
- OpenAI 兼容聊天、SSE 流式回复、历史记忆和五套固定人格。
- GPT-SoVITS 语音合成、Faster Whisper 语音识别和语音对话开关。
- 基于回复关键词的表情动作联动。
- OBS 窗口捕获输出。

## 二、当前状态

当前不是“从零开发”阶段，也不是继续做大规模重构的阶段。项目已完成一轮
正确性、稳定性、安全性和工程性优化，并建立了 review-hardening 基线。

在 review-hardening 后的 detached worktree 中，本轮已加入五个深度 persona、
按角色轻量关系记忆、动态关系阶段提示词和成功-only 提交隔离。角色切换仍清空
聊天历史；关系记忆按角色独立保留。

## 三、最近已完成工作

人格深化提交范围：

```text
e22bbcd..2a1c236
```

```text
4ecfdf6 feat: define complete character personas
3f0b22e fix: restore character prompt guardrails
e03b0c1 feat: assemble dynamic character prompts
7068c42 feat: extract bounded relationship facts
afdd891 fix: validate relationship merge candidates
7016adf feat: persist per-character relationship memory
6e1c74e feat: isolate relationship turn commits
6066b3e fix: wait for newly chained relationship commits
cea4193 feat: integrate persistent character relationships
e400e23 fix: harden relationship memory retention
8a30152 docs: update relationship memory verification
2a1c236 fix: reject prompt exfiltration memory notes
```

已落地能力：

- 五个角色各有结构化深度 persona；完整 System Prompt 只在 shared/main 路径
  组装，不暴露给 renderer。
- 每次 LLM payload 使用当前角色 persona 和当前角色关系快照。
- 关系阶段：`initial` 0-2 次成功回复，`familiar` 3-11 次，`close` 12 次以上。
- `relationships.json` 位于 Electron `userData`，按角色独立保存，使用串行队列和
  原子写入；JSON root 损坏会备份并恢复空记录，该行为有自动化测试。
- 清空聊天历史或切换角色不清空关系记忆。
- 只有当前 generation 的成功非空 completion 提交关系计数；错误、空回复、取消、
  过期和重复 requestId 不提交。
- 关系记忆写入失败只记录日志并提示状态，不把聊天 complete、历史或 TTS 变成
  错误。
- 关系备注只提取至单个标点边界；凭据、健康/医疗事实和明显提示词注入或角色
  冒充内容不会被保留。
- 中文直接要求泄露、输出、展示或复述系统提示词/隐藏指令的备注会被拒绝。
- 存储错误 reporter 自身抛错会被隔离，关系提交 tail 保持 fulfilled，后续提交
  仍可运行。
- 关系记忆不通过 preload/IPC 暴露给 renderer。

优化提交范围：

```text
a04aa3b..6d0de41
```

主要修复/改进：

- 修复启动默认模型覆盖当前角色并可能导致历史丢失。
- 阻止输入控件触发数字模型快捷键。
- JSON 记忆和配置采用串行队列、原子写入和损坏文件备份。
- 配置数值边界校验、旧配置迁移、API Key 解密失败可恢复。
- 角色/音色/会话切换改为串行事务并隔离旧 generation 事件。
- 聊天 requestId 隔离，忙碌错误不再污染当前回复气泡。
- STT 串行化、超时、录音 pointerup/blur 释放竞态修复。
- TTS 子进程提前退出、请求超时和退出清理。
- SSE 尾部事件和 UTF-8 跨 chunk 修复。
- AudioPlayer 停止时正确 settle 所有队列 Promise。
- 生产资源路径、启动 fatal UI、导航/媒体权限和单实例锁。
- 删除确认无用途的代码，统一模型家族映射。
- README 和优化计划文档更新。

最新 P2 修复：

- `f56b4ed fix: clarify missing API configuration`
- Base URL 为空时不再发起相对 URL 请求。
- 提示用户先配置 Base URL 和模型名，API Key 按服务需要填写。

补充真实环境验收（2026-11-29 20:13-20:28）：

- F2 -> `event`、F1 -> `casual` 均完成真实切换。
- 输入框聚焦后输入数字 `2`，模型未切换。
- 损坏配置/历史连续三轮均生成备份并继续启动。
- 本地 OpenAI 兼容端点完成真实流式 UI、请求和 memory user/assistant 顺序验证。
- AI 回复后自动触发 GPT-SoVITS；状态到“正在合成语音”后回到“语音服务空闲”。
- 正常关闭后 Electron、GPT-SoVITS 和测试端点均退出，端口无监听。

恢复提示修复（2026-11-29 20:47 左右）：

- 新增 `RendererStatusQueue`，恢复状态在 renderer-ready 前按序排队。
- `CharacterPanel.waitUntilReady()` 等待模型清单初始化完成。
- renderer 完成状态监听和首次角色状态后才发送 `renderer:ready`。
- 隔离生产环境约 `455ms` 显示聊天历史恢复提示，早于 15 秒随机动作。

补充真实环境验收（2026-11-30 09:36-09:50）：

- 使用隔离目录 `D:\AGENT\live\.manual-userdata-20261130` 启动生产窗口。
- 使用公开的 `https://text.pollinations.ai/openai` 完成无 API Key 的外部
  OpenAI 兼容流式验收，renderer 实际收到 `start`、3 次 `delta` 和
  `complete`。
- 外部回复的 `memory.json` 严格按 user -> assistant 顺序写入。
- 使用本地 OpenAI 兼容端点完成真实麦克风的
  STT -> LLM -> TTS -> 播放结束闭环；最终识别为“今天天气不错”，GPT-SoVITS
  状态到达“正在合成语音”/“正在播放语音”后回到“语音服务空闲”。
- 正常关闭后 Electron、GPT-SoVITS、Faster Whisper 和测试端点均退出；
  `9222`、`9880`、`9881`、`18990` 无监听。
- 验收用的隔离目录和临时配置/历史已清理。

OpenCode Go 鉴权与外部语音闭环（2026-11-30 上午）：

- 首次使用旧路径 `https://opencode.ai/zen/go/v1` 返回
  `HTTP 401 Invalid credential`。
- 按 OpenCode Go 当前文档改用
  `https://opencode.ai/inference/go/openai/v1`，重新保存有效的 Console
  API Key 后鉴权通过。
- 外部流式请求收到 `start`、`delta: 鉴权成功` 和
  `complete: 鉴权成功`，`memory.json` 的 user -> assistant 顺序正确。
- 使用该带鉴权外部 LLM 完成真实麦克风闭环：
  `STT: 今天天气不错` -> LLM 流式回复 -> GPT-SoVITS 合成 -> 播放 -> idle。
- 助手最终回复：
  `嗯，阳光很温暖。这样的天气，很适合练习吉他呢。`
- 隔离配置中只有 `apiKeyEncrypted`，没有明文 `apiKey` 属性；测试结束后隔离
  目录和加密凭据均已删除。

文档提交：

- `6d0de41 docs: record completed optimization plan`

恢复提示、交接文档和 CI：

- `4371cbc fix: deliver startup status after renderer ready`
- GitHub Actions `Check` 运行 `46358413513` 在 Windows runner 上通过。

模型快速切换竞态：

- 模型切换使用单调递增序号，只有最新请求能挂载模型并更新当前角色。
- 过期请求完成后销毁已加载模型，不回填画面、角色、聊天会话或偏好。
- 自动化覆盖旧请求先完成、旧请求后完成和最新请求失败三条路径。
- 隔离生产环境中将旧请求延迟 1.8 秒后再切换 `event`，最终标签、角色和状态
  均保持为最新请求。

长音频播放超时：

- `ElectronAudioSink` 解析 WAV 的 `fmt`/`data` chunk 并计算实际时长。
- 超时取基础 30 秒和“音频时长 + 15 秒余量”的较大值；无法解析时回退 30 秒。
- 自动化覆盖 45 秒音频、正常结束、播放错误、主动停止和非法 WAV。

renderer 崩溃恢复：

- renderer 非正常退出后按 500ms、1s、2s 退避重载，最多 3 次。
- 重载后稳定运行 30 秒才清零恢复次数，避免加载后立即崩溃形成循环。
- 应用退出、窗口销毁和 `clean-exit` 不触发重载。
- 3 次仍失败时停止恢复，写入错误日志并显示一次原生错误提示。
- 自动化覆盖退避、稳定窗口、销毁取消和 reload 抛错。
- 隔离生产环境使用 DevTools `Page.crash` 主动崩溃 renderer，页面随后恢复
  Live2D canvas、模型标签和角色面板状态。

输出窗口边界拆分：

- `outputWindow.ts` 负责 BrowserWindow 配置、图标、preload 和页面加载。
- `outputWindowWiring.ts` 负责导航限制、新窗口拒绝、renderer 恢复和关闭清理。
- `main/index.ts` 只保留全局窗口引用、退出状态和恢复耗尽提示。
- 新增窗口接线测试，覆盖导航拦截和崩溃重载/关闭取消。
- 生产启动和 `Page.crash` 回归继续通过。

主进程 IPC 注册拆分：

- `ipcHandlers.ts` 集中注册当前 21 个 renderer IPC 通道。
- `main/index.ts` 只通过 getter 和回调注入当前服务、可信来源检查、状态队列、
  交互状态和错误日志。
- 现有行为保持不变，没有在本轮增加新的 sender 权限校验。
- 新增 `tests/main/ipcHandlers.test.ts`，覆盖完整通道清单、renderer-ready、
  聊天、音色切换、播放回执、历史读取和配置保存分支。
- 隔离生产环境下状态回环、`event` 模型切换和 `config:get` 均通过。

## 四、最近验证结果

### 当前人格深化分支自动门禁

时间：2026-11-30
HEAD：`2a1c236`
命令：

```powershell
npm run check
```

结果：

- TypeScript：通过。
- Vitest：44 个测试文件，243/243 项通过。
- Electron 生产构建：通过。
- 既有 warning：`vendor/live2d.min.js` classic script 不能按 module 打包。
- 沙箱内初次 build 因 worktree/config 访问受限失败；受控环境重跑完整
  `npm run check` 通过。
- 本轮为关系事实截断、敏感信息拒绝、中文提示词外泄拒绝和 reporter 异常隔离
  补充了 TDD 回归测试；未新增生产 GUI 或远程 CI 验收结论。

### 真实 LLM 单轮盲评

- 端点：公开无 API Key OpenAI 兼容服务 `https://text.pollinations.ai/openai`。
- 模型：`openai`；生成参数 `temperature 0.7`、`max_tokens 320`。
- 可用样本：15 个，覆盖五个角色在 `initial`、`familiar`、`close` 各一次。
- 盲评归属：15/15 正确。
- 白祥/黑祥区分明显；墨提斯区分明显。
- 未观察到机械 catchphrase、背景倾倒或 persona 泄漏。
- 这是条件性质量证据：低情绪、技术问答和多轮连续性未验证。

### 当前生产 GUI 验收

本执行环境未完成：

- Electron 在进入 renderer 前退出，GPU process exit code 为
  `-1073741515`。
- 软件渲染 fallback 也未能启动。
- 已终止进程，并确认 `9223`、`9880`、`9881` 和临时端点 `18080` 无监听。
- 隔离用户目录和临时工具已清理。

因此不要宣称当前 `2a1c236` 的生产 GUI 持久化、五角色实机切换、生产 IPC、
配置/语音/模型链路或 OBS 捕获通过。

### 真实环境验收

详见：

- `docs/acceptance/2026-11-29-real-environment.md`

确认通过：

- 生产启动、透明窗口、Live2D 渲染。
- 单实例锁。
- 右键面板打开、拖动、缩放、页签切换。
- F1-F4、数字键模型切换和输入框防误触。
- OBS 窗口捕获。
- GPT-SoVITS 启动、权重加载、WAV 合成。
- Faster Whisper `/health`、参考音频转写、手动麦克风识别。
- `memory.json` 写入。
- 损坏配置/记忆备份并继续启动。
- 正常关闭后端口 9880/9881 清理。

## 五、尚未完全验证的事项

不要把以下内容写成已完全通过：

1. 外部 OpenAI 兼容服务目前覆盖无鉴权公开端点和 OpenCode Go；其他第三方
   Provider 的鉴权、兼容性和流式行为没有逐一验收。
2. 黑祥、墨提斯等非默认组合没有逐个人格/音色/模型组合验收。
3. 26 套模型没有逐套真实加载、动作和贴图验收。
4. Windows 安装器、干净机器安装、升级和签名未验证。
5. 长时间运行的性能、内存和 GPU 稳定性未验证。
6. 当前 `2a1c236` 的生产 GUI 在本执行环境被 GPU 退出阻断，实机关系记忆
   持久化、五角色切换、生产 IPC 和渲染链路未复验。
7. 真实 LLM 质量证据只有 15 个单轮样本；低情绪、技术问答和多轮连续性
   未验证。
8. `2a1c236` 尚未 push，远程 Windows CI 未运行。

## 六、当前已知问题与风险

### P1/P2 级、尚未修复

- `main/index.ts` 仍负责启动流程和跨服务装配；IPC 注册和输出窗口边界已拆出，
  后续如继续拆分必须保持独立边界和小步验证。
- `OutfitId` 当前是 `string`，不是封闭联合类型。
- 模型清单在多个 UI 入口重复读取，当前本地 I/O 成本有限。
- 状态/动作 IPC 仍有回环式设计，当前功能正确但维护性一般。

### 工程/发布风险

- GitHub Actions 已首次远程通过；后续提交仍需持续观察，避免工作流随依赖或
  环境变化失效。
- 没有自动安装器、自动更新、签名和发布流水线。
- 没有完整 CSP 和 Electron E2E 自动化。
- 没有 Git LFS；仓库包含模型素材，素材授权和发布范围需要人工确认。
- `vendor/live2d.min.js` 构建 warning 保留。
- GPT-SoVITS 权重、Whisper 模型和训练音频不在仓库；干净环境需要单独配置。

### 历史设计冲突

- 早期文档提到独立控制台窗口，但当前已合并为模型右键面板。
- 早期文档提到 MediaPipe 摄像头动捕，但当前源码没有实现。
- 早期文档有些状态仍写“待实施”，不代表当前未完成；以当前源码和
  `docs/feature-status.md` 为准。

## 七、已确定、不要重复讨论的决策

已确认：

- 单窗口 + 模型右键面板。
- 面板可拖动、可缩放。
- 面板位置不持久化，打开时按模型位置重新放置。
- 面板不跟随模型。
- 五个固定角色和固定默认音色映射。
- 五个深度 persona 和按角色轻量关系记忆。
- 关系记忆只在主进程持久化，不暴露给 renderer/IPC。
- 只有当前 generation 的成功非空回复更新关系记忆。
- LLM 配置全局，不按角色保存覆盖。
- 切换角色清空聊天历史。
- 清空聊天历史或切换角色不清空关系记忆。
- 主进程掌握 API Key、文件、HTTP、子进程和安全权限。
- JSON 写入串行原子化。
- requestId + generation 隔离聊天事件。
- TTS/STT lazy start，应用管理的子进程在退出时清理。
- 当前不实现摄像头动捕、唇形同步、Wake Word、RAG 和安装器。

详细理由见 `docs/decisions.md`。

## 八、下一步行动

### 优先级 1：补完真实环境验收缺口

状态：当前 `2a1c236` 的自动门禁和 15 个单轮盲评已完成，但本执行环境的
生产 Electron GUI 被 GPU 退出阻断。下一步应先在可运行 GUI 的主机上审查/合并，
再复验生产持久化和多轮质量；`2a1c236` 未 push，远程 CI 仍待验证。

具体任务：

1. 在可启动 Electron GUI 的主机上使用隔离用户目录启动生产构建：

```powershell
.\node_modules\.bin\electron.cmd . `
  --user-data-dir="<绝对测试目录>"
```

实际操作前确认目录为空且明确属于测试，不能指向真实
`%APPDATA%\live2d-mutsumi-streaming`。

2. 复验五个角色实机切换和每个角色 payload 的 persona/关系快照隔离。

3. 复验关系持久化：
   - 成功回复后 `relationships.json` 对应角色计数更新。
   - 3 次进入 `familiar`，12 次进入 `close`。
   - `以后叫我小羽` 等显式用户事实在成功后写入并跨重启保留。
   - 切换角色再切回时 `memory.json` 清空而关系记录保留。
   - 失败、取消、迟到 generation 和重复 requestId 不改变计数。
   - 仅损坏隔离 `relationships.json` 时生成备份并显示恢复状态。

4. 复验生产 IPC、语音状态、STT、播放回执、模型切换和 OBS 捕获，确认新增关系
   记忆没有破坏既有链路。

5. 补充多轮真实 LLM 质量检查，至少覆盖低情绪、技术问题和连续对话中的关系
   记忆/阶段表现；继续不把 API Key 写入文档或日志。

6. 审查通过后推送 `2a1c236` 及后续文档提交，并等待远程 Windows `Check`
   工作流完成。

完成标准：上述结果有明确命令、日志或截图/录制记录；生产 GUI 验收与
“未验证”清单逐项对应；远程 CI 有最终结论后才能更新为远程已验证。

### 优先级 2：增加 CI

目标：让每个提交/PR 自动执行：

```text
npm ci
npm run typecheck
npm run test
npm run build
```

当前已在 `.github/workflows/check.yml` 配置 Windows runner、npm 缓存、
类型检查、测试和构建。历史远程运行 `46358413513` 曾通过，但它不代表当前
`2a1c236` 的结论；推送后必须等待新的 Windows runner 结果。

### 优先级 3：发布工程

目标：形成可交付的 Windows 构建。

需要单独决策：

- electron-builder、electron-forge 或其他打包方案。
- 安装包/便携包形态。
- 图标、版本号、签名和更新策略。
- 模型素材、GPT-SoVITS、Whisper 和训练音频的授权/分发范围。

不要在未完成这一步前宣称“可直接发布安装”。

## 九、新对话启动方式

建议新对话第一条消息直接写明：

> 先读取 `AGENTS.md` 和 `HANDOFF.md`，然后按 HANDOFF 的“下一步行动”继续。
> 不要重新阅读完整聊天历史；先不要修改功能代码，先汇报你理解的当前状态和
> 准备执行的下一批任务。

优先读取：

1. `AGENTS.md`
2. `HANDOFF.md`
3. `docs/architecture.md`
4. `docs/feature-status.md`
5. `docs/decisions.md`
6. `docs/development.md`
7. `docs/troubleshooting.md`

只有以下情况才读取 `docs/superpowers/specs/` 或
`docs/superpowers/plans/`：

- 需要追溯某个功能为什么这样设计。
- 需要了解历史方案和被放弃的方案。
- 需要核对早期验收/实施记录。

## 十、新对话必须注意的坑

- 不要使用真实 `%APPDATA%\live2d-mutsumi-streaming` 做测试。
- 恢复提示已通过 renderer-ready 验证；后续改动必须保留送达顺序测试。
- renderer IPC 注册已迁到 `ipcHandlers.ts`，不要重新把 21 个通道内联回
  `main/index.ts`。
- 快捷键状态要以对应日期和验收记录为准；F1/F2 已由 2026-11-29 补充验收更新。
- 不要把早期 MediaPipe 设计当成当前功能。
- 不要把旧文档的“待实施”当成当前状态。
- 不要在未得到确认时修改“角色切换清空历史”规则。
- 不要把“角色切换清空聊天历史”误改成清空关系记忆；两者是不同持久化边界。
- 不要把 `relationships.json`、隔离用户数据或真实关系记忆提交到 Git。
- 本执行环境的 Electron GPU 退出不代表实现回归；复验必须在可运行 GUI 的主机上
  完成。
- 不要为了清理构建 warning 破坏 Live2D classic runtime。
- 不要提交 API Key、权重、训练音频、临时用户数据或验收缓存。
- 任何代码修改都要先确认当前 Git 状态并保留已有用户修改。

## 十一、文档索引

- `docs/README.md`：文档阅读规则和历史文档边界。
- `docs/architecture.md`：当前架构、数据流、IPC 和模块职责。
- `docs/decisions.md`：关键决策、放弃方案、暂缓项。
- `docs/development.md`：环境、启动、测试、模型和隔离用户目录。
- `docs/feature-status.md`：功能实现与验证状态矩阵。
- `docs/troubleshooting.md`：故障排查和踩坑记录。
- `docs/acceptance/2026-11-29-real-environment.md`：最近一次真实环境验收摘要。
- `docs/superpowers/`：历史设计/计划，不作为当前唯一真相。
