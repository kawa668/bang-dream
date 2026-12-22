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
`--request-delay-ms` 和 `--timeout-ms` 适配自备端点；密钥只从环境变量读取。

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

为兼容通用端点，Provider 增加可选 `stream`（默认 `true`）和
`sessionHeader`（默认 `true`），空 API Key 时不再发送空 `Authorization`；
`smoke:persona` 对公开端点使用 `stream: false`、`sessionHeader: false`。
产品默认流式行为和 OpenCode session 头不变。

## 本地门禁

- `npm run typecheck` 通过。
- 针对 Provider 和人格场景校验的聚焦测试为 2 个文件、14/14 项通过。
- `npm run check` 通过：50 个测试文件、365/365 项测试，26 套模型 3334 个
  引用、Python 语法、生产构建、renderer bundle 隐私和严格 CSP 门禁全部通过；
  仅保留既有 `vendor/live2d.min.js` classic-script warning。

## 边界

- 不进入默认 `check` 或 CI，不依赖真实用户配置。
- 自动检查只覆盖结构/边界信号；人格区分度、自然度、技术正确性、共情质量和
  多轮长期一致性必须人工复核。
- 需要真实样本时，应等公开端点恢复，或通过 `--base-url`、`--model` 和
  `--api-key-env <ENV_NAME>` 使用可用的自备 OpenAI 兼容服务重新执行。
