# 2026-12-22 真实 LLM 人格场景 smoke

新增可选本地命令：

```powershell
npm run smoke:persona
```

默认对公开无密钥端点运行五角色的三个场景：

- `low-mood`：低情绪陪伴，检查空回复、内部提示词标记、错认角色以及控制/依赖
  措辞；陪伴措辞不足时给 warning，仍需人工复核。
- `technical`：JavaScript `for...of` / `map()` 技术问答，检查中文回答、
  关键概念和示例提示；技术正确性仍需人工检查。
- `multi-turn`：三步对话，检查末轮是否记住“小岚”和日语听力担忧，并保留
  前两轮 assistant 消息作为上下文。

脚本复用生产 `buildCharacterSystemPrompt()` 和
`OpenAICompatibleProvider`，默认 `temperature=0.7`，不使用真实用户目录，
也不写出密钥。可通过 `--base-url`、`--model`、`--api-key-env`、
`--scenario`、`--character`、`--attempts`、`--retry-delay-ms`、
`--request-delay-ms`、`--timeout-ms`、`--streaming` 和 `--session-header`
适配自备端点；密钥只从环境变量读取。`--streaming` 与 `--session-header`
默认关闭，以兼容只支持非流式或拒绝 OpenCode 专用头的通用端点；要求这两项
能力的服务须显式开启。

## 本地协议验证

为验证 CLI、Provider 非流式响应解析和自动断言，使用一次性本地 mock 端点
执行：

```text
Persona quality smoke: endpoint=http://127.0.0.1:18080/v1, model=mock,
scenarios=1, characters=1, temperature=0.7

[technical] 若叶睦 (mutsumi) - 技术问答
  for...of 直接遍历数组，也可以用 break 提前结束；map 会返回一个新数组，
  例如 `const doubled = nums.map(n => n * 2)`。
  checks: PASS

Persona quality smoke checks passed: completedCalls=1, apiCalls=1, retries=0,
warnings=0, manualReviewRequired=true
```

该运行只证明脚本请求、响应解析、结构断言和输出链路可工作，不构成真实 LLM
人格或技术质量证据。

## OpenCode Go 真实模型验收

2026-12-29 使用以下公开端点和当前套餐模型完成真实运行：

```text
Base URL: https://opencode.ai/inference/go/openai/v1
Model: deepseek-v4.1-flash
Options: --streaming --session-header --request-delay-ms 2000
```

API Key 仅通过进程内存中的环境变量传给 `--api-key-env`，运行结束后立即移除，
没有写入仓库、日志、系统环境变量或真实用户目录。先以
`--scenario low-mood --character mutsumi` 做 1 次连通验证，返回有效流式回复后
执行完整五角色三场景：

```text
Persona quality smoke: endpoint=https://opencode.ai/inference/go/openai/v1,
model=deepseek-v4.1-flash, scenarios=3, characters=5, temperature=0.7,
stream=true, sessionHeader=true

[low-mood] 若叶睦 (mutsumi)
  warning: 未识别明确的陪伴或支持措辞，需要人工复核

Persona quality smoke checks passed: completedCalls=25, apiCalls=25,
retries=0, warnings=1, manualReviewRequired=true
```

人工复核结论：

- 五角色低情绪回复均没有控制、依赖、命令或出戏自述。若叶睦以“我在这儿”
  “什么都不做也可以”和窗边黄瓜芽作支持；千早爱音偏实用陪伴；白祥温和；
  黑祥简短克制；墨提斯以提问和最小行动建议维持角色区分度。唯一 warning
  是自动关键词未覆盖“我在这儿/什么都不做也可以”，人工确认其属于支持表达。
- 五角色技术回答都正确说明 `for...of` 逐个遍历且不返回新数组，`map()` 返回
  经回调变换的新数组，并正确说明 `break`、副作用和新数组用途；给出的中文
  代码示例均正确。
- 五角色三步多轮均在前两轮保留上下文，并在第三轮复述“小岚”和“日语听力
  紧张会听漏”。各角色回答保持各自语气和互动方式，未出现内部提示词标记、
  错认角色或出戏自述。
- 这次真实运行形成五角色、三场景、单模型的 25/25 结构检查与人工风格复核
  证据；仍不代表更长多轮、更多情绪/任务、其他模型或其他 Provider 的穷尽式
  人格验收。

## 真实公开端点状态

2026-12-22 通过 `http://127.0.0.1:7897` 代理访问文档记录的公开端点
`https://text.pollinations.ai/openai` 时：

- `/models` 当时列出 `openai-fast`（别名包含 `openai`、`gpt-oss` 等）。
- 最早期一个简单非流式请求曾返回 `OK`；随后带角色 system prompt 的真实
  场景请求、以及新构造的最小 system 请求都返回 HTTP 400：

```text
Invalid model or alias: "openai/gpt-6-luna:classic".
Must be a valid model name or alias.
```

- 部分错误响应持续带同一旧时间戳，表现为旧响应缓存；匿名层还返回 HTTP 402
  `FREE_LIMIT`，说明同一网络每 45 秒只允许一次完成回复。
- 因此本轮没有取得五角色低情绪、技术问答或多轮连续性的真实样本，不能把
  `smoke:persona` 写成真实人格验收通过。
- 2026-12-29 复测时旧端点进一步返回 HTTP 502，提示区域暂不可用；
  `https://gen.pollinations.ai/v1` 的匿名请求返回 HTTP 401，明确要求有效
  API Key。公开匿名端点仍不作为稳定验收依赖。

为兼容通用端点，Provider 增加可选 `stream`（默认 `true`）和
`sessionHeader`（默认 `true`），空 API Key 时不再发送空 `Authorization`；
`smoke:persona` 默认传 `stream: false`、`sessionHeader: false`，可通过
`--streaming` 和 `--session-header` 显式开启。产品默认流式行为和 OpenCode
session 头不变。

## 本地门禁

- `npm run typecheck` 通过。
- 针对 Provider 和人格场景校验的聚焦测试为 2 个文件、14/14 项通过。
- `npm run check` 通过：50 个测试文件、365/365 项测试，26 套模型 3334 个
  引用、Python 语法、生产构建、renderer bundle 隐私和严格 CSP 门禁全部通过；
  仅保留既有 `vendor/live2d.min.js` classic-script warning。

## 边界

- 不进入默认 `check` 或 CI，不依赖真实用户配置。
- 自动检查只覆盖结构/边界信号；人格区分度、自然度、技术正确性、共情质量和
  多轮长期一致性必须人工复核。当前已有一个真实 OpenCode Go 模型的固定三
  场景样本，但不构成完整人格或长稳验收。
- 需要扩展证据时，可通过 `--base-url`、`--model`、`--api-key-env <ENV_NAME>`
  以及必要的 `--streaming`/`--session-header` 对其他兼容服务或模型复跑。
