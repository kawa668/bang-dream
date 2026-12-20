# 项目文档索引

## 阅读顺序

新对话恢复项目状态时按以下顺序阅读：

1. `../AGENTS.md`：长期目标、架构原则和不可违反的开发规则。
2. `../HANDOFF.md`：当前状态、已完成/未验证内容、遗留问题和下一步。
3. `architecture.md`：需要修改代码或排查数据流时阅读。
4. `decisions.md`：需要确认方案是否已决定、为什么不采用某方案时阅读。
5. `feature-status.md`：需要判断某项功能是否真的实现时阅读。
6. `development.md`：需要启动、构建、测试或配置环境时阅读。
7. `troubleshooting.md`：遇到构建、语音、窗口、OBS 或数据问题时阅读。
8. `acceptance/2026-12-20-real-voice.md`：需要查看真实 GPT-SoVITS/Faster Whisper 隔离验收时阅读。
9. `acceptance/2026-12-20-real-microphone.md`：需要查看真实权限、Opus 录音和声学转写验收时阅读。
10. `acceptance/2026-12-20-system-pointer-input.md`：需要查看 Win32 系统命中、真实面板拖动/缩放/关闭和点击穿透证据时阅读。
11. `acceptance/2026-12-20-model-visual-smoke.md`：需要查看 26 套模型逐套加载、渲染像素、运行时动作/表情元数据和首条动作验收时阅读。
12. `acceptance/2026-12-02-relationship-memory.md`：需要查看当前关系记忆生产验收时阅读。
13. `acceptance/2026-11-29-real-environment.md`：需要追溯历史真实环境验收时阅读。

## 当前文档

- `architecture.md`：当前代码架构、模块职责、数据流、IPC 边界和已确认缺口。
- `decisions.md`：关键设计决策、历史取舍、暂缓项和第 25 节复盘待决事项。
- `development.md`：环境、命令、配置、模型准备、隔离测试和最近复验边界。
- `feature-status.md`：功能状态、验证范围、明确未实现项和未修复复盘问题。
- `troubleshooting.md`：已验证经验、当前未修复故障和不能重复踩的坑。
- `acceptance/2026-12-20-real-voice.md`：2026-12-20 五套真实 TTS 权重、
  Faster Whisper、Electron 播放/IPC 和托管进程退出的隔离验收记录。
- `acceptance/2026-12-20-real-microphone.md`：2026-12-20 本机默认扬声器/麦克风
  声学输入、Electron 权限与 `getUserMedia`、Opus `MediaRecorder`、IPC、
  Faster Whisper 和托管 PID 退出的隔离验收记录，含 AEC 诊断与输入边界。
- `acceptance/2026-12-20-system-pointer-input.md`：2026-12-20 Win32 系统级
  光标与按键注入下的透明/置顶样式切换、系统命中、面板右键打开、拖动、
  缩放、关闭、后台 WinForms 窗口真实 click-through 和隔离清理记录。
- `acceptance/2026-12-20-model-visual-smoke.md`：2026-12-20 26 套模型逐套
  生产 Electron 加载、截图可见像素、运行时 motions/expressions 数量、首条
  动作和隔离清理记录。
- `acceptance/2026-12-02-relationship-memory.md`：2026-12-02 关系记忆隔离生产
  验收及标题缺陷后续修复记录，包含损坏恢复边界。
- `acceptance/2026-11-29-real-environment.md`：2026-11-29 至 2026-11-30 的
  历史真实 Windows 验收摘要；旧发布状态已被 PR #2 合并结果取代。

## 历史文档

`docs/superpowers/specs/` 和 `docs/superpowers/plans/` 是项目各阶段的设计稿、
实施计划和评审记录。它们保留了当时的假设和中间方案，但存在以下情况：

- 可能描述早期但后来取消的独立控制台窗口。
- 可能包含尚未实现的 MediaPipe/摄像头动捕设计。
- 可能把某个阶段写成“待实施”，但后续已经完成。
- 可能引用已经删除或重命名的文件。

这些目录默认只用于追溯历史，不作为当前功能状态的唯一依据。当前状态以
`AGENTS.md`、`HANDOFF.md` 和实际源码为准。
