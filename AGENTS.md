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

当前稳定基线：`v0.1.0-review-hardening`，对应提交
`6d0de4172194ffb5d16ab0dc6f7b7bff4352ae18`。

## 当前技术栈

已安装的实际版本以 `package.json` 和 `node_modules` 为准。当前核验到：

- Electron `37.10.3`
- electron-vite `3.1.0`
- TypeScript `5.9.3`
- Vitest `3.2.7`
- PixiJS `6.5.10`
- `pixi-live2d-display` `0.4.0`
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
  互动方式；完整 System Prompt 不暴露给 renderer。
- `src/main/chat/relationshipMemoryStore.ts`：按角色保存轻量关系记忆，
  负责串行原子写入、重复请求去重和损坏根文件备份。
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
   唯一有效文件。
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

## 已确认的交互约束

- 输出窗口保持透明、全屏、置顶、无边框且 `resizable: false`。
- 右键面板支持拖动和右键面板自身缩放，不改变输出窗口大小。
- 面板位置不持久化，每次打开按当前模型位置智能放置；面板不跟随模型移动。
- 面板位置/尺寸变化期间，鼠标穿透必须继续被拦截；关闭后恢复原有穿透逻辑。
- 输入框、文本域、下拉框和 contenteditable 内的数字键不得触发模型切换。

## 常用验证

```powershell
npm run typecheck
npm run test
npm run build
npm run check
```

Windows 沙箱内构建可能因 `out/` 删除触发 `EPERM`；这不是代码失败。遇到该
错误时，应在受控的沙箱外重跑完整检查，并记录证据。

最近一次有效完整验证（2026-11-30，`2a1c236`）：

- TypeScript 类型检查通过。
- 44 个测试文件，243/243 项测试通过。
- Electron 生产构建通过。
- 关系记忆抽取、中文提示词外泄拒绝和 reporter 异常隔离有新增回归测试。
- 本执行环境未完成生产 GUI 验收：Electron 在 renderer 前因 GPU 进程
  `-1073741515` 退出，软件回退也失败。
- 无 API Key 公开端点的 15 个单轮盲评样本均正确归属；低情绪、技术问题和
  多轮连续性仍未验证。
- 仍存在 `vendor/live2d.min.js` classic script 打包警告。

## 文档索引

- `HANDOFF.md`：新对话的首选入口，记录当前状态、验证边界和下一步。
- `docs/architecture.md`：当前真实架构、模块边界、IPC 和数据流。
- `docs/decisions.md`：已确定决策、原因、被放弃方案和暂缓项。
- `docs/development.md`：环境、启动、构建、配置和测试方法。
- `docs/feature-status.md`：功能实现、验证和未实现项清单。
- `docs/troubleshooting.md`：已踩过的坑、故障判断和排障顺序。
- `docs/acceptance/2026-11-29-real-environment.md`：真实环境验收记录。
- `docs/README.md`：文档层级与历史文档使用规则。
- `docs/superpowers/specs/`、`docs/superpowers/plans/`：历史设计和实施记录，
  默认不是当前实现说明；只有在需要追溯决策时才读取。
