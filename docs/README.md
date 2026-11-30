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
8. `acceptance/2026-11-29-real-environment.md`：需要追溯最近一次真实环境验收时阅读。

## 当前文档

- `architecture.md`：当前代码架构、模块职责、数据流和 IPC 边界。
- `decisions.md`：关键设计决策、历史取舍、暂缓项和冲突解释。
- `development.md`：环境、命令、配置、模型准备和隔离测试方法。
- `feature-status.md`：功能状态、自动化/人工验证状态和明确未实现项。
- `troubleshooting.md`：已知问题、排障经验和不能重复踩的坑。
- `acceptance/2026-11-29-real-environment.md`：2026-11-29 真实 Windows 验收摘要。

## 历史文档

`docs/superpowers/specs/` 和 `docs/superpowers/plans/` 是项目各阶段的设计稿、
实施计划和评审记录。它们保留了当时的假设和中间方案，但存在以下情况：

- 可能描述早期但后来取消的独立控制台窗口。
- 可能包含尚未实现的 MediaPipe/摄像头动捕设计。
- 可能把某个阶段写成“待实施”，但后续已经完成。
- 可能引用已经删除或重命名的文件。

这些目录默认只用于追溯历史，不作为当前功能状态的唯一依据。当前状态以
`AGENTS.md`、`HANDOFF.md` 和实际源码为准。
