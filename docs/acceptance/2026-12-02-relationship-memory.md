# 2026-12-02 关系记忆生产验收记录

> 历史边界：本记录中的“本轮未回归”只描述 2026-12-02 当次验收。后续
> 2026-12-20 `smoke:voice` 已补上五套实际 GPT-SoVITS 权重、Faster Whisper
> 和 GPU 的 TTS→IPC→STT 引擎闭环；真实麦克风录音/授权仍未验收。见
> `docs/acceptance/2026-12-20-real-voice.md`。

## 范围与基线

本记录总结 2026-12-02 在 Windows 本机对已合并关系记忆实现进行的隔离生产
验收。

基线：

```text
main = origin/main = da43753cbc7cab59fd76375812ff2a134784ef44
```

该提交是 PR #2 `codex/character-personality-depth` 的合并提交。自动门禁此前
已在本地通过：

- TypeScript typecheck。
- 44 个测试文件，243/243 项测试。
- Electron 生产构建。
- 远端 Windows `Check` 运行 `46400180716` 记录为成功。

本验收没有修改功能源码，也没有读取或输出真实
`%APPDATA%\live2d-mutsumi-streaming` 中的配置、聊天历史或关系记忆。

## 方法与证据边界

使用生产 Electron 和以下隔离目录：

```text
D:\AGENT\live\.manual-userdata-relationship-verify-20261130
```

本地 mock OpenAI 兼容服务：

```text
http://127.0.0.1:18080/v1
model = mock
```

主要操作方式：

- CDP `127.0.0.1:9223` 读取 renderer、preload 和 IPC 暴露后的真实页面状态。
- 通过真实 DOM 事件触发聊天、角色面板和 `window.api` 调用。
- 直接检查隔离目录中的 `config.json`、`memory.json` 和
  `relationships.json` 最终结果。
- 通过 mock 服务记录实际 LLM payload。

边界：

- 这验证了 renderer 状态、preload、IPC、主进程服务和持久化链路。
- 透明鼠标穿透窗口下的自动化点击可能落到下层窗口；CDP/DOM 事件不能代替
  真实物理鼠标右键、拖动、缩放和穿透验收。

## PASS

### 生产启动与基础 UI

- Electron 生产窗口正常启动，Live2D 模型实际渲染。
- renderer `readyState: complete`。
- viewport 为 `1708x1020`，DPR 为 `1.5`，canvas 全屏。
- 没有 fatal UI。
- WebGL2 和 PixiJS `6.5.10` 日志正常。

### 控制面板

- 右键控制面板实际打开。
- 默认面板尺寸为 `420x620`。
- 聊天、语音、AI、角色四个页签存在。
- 角色页加载 26 个模型按钮。
- 当前模型加载 63 个动作按钮。
- 五角色音色均存在。

### 连续成功回复与关系事实

- 使用本地 mock 完成 13 次连续成功回复。
- 第一阶段消息：

```text
以后叫我小羽。我喜欢吉他，请记住我们第一次排练。
```

- `relationships.json` 最终包含：

  - `completedTurns: 13`
  - `preferredName: 小羽`
  - `likes: ["吉他"]`
  - `notes: ["我们第一次排练"]`

实际 payload 证据：

- 前 3 次提交对应 `initial`。
- 第 4 次提交后，后续请求进入 `familiar`。
- 第 12 次提交后，下一次请求进入 `close`。
- 关系快照在成功提交后的下一次 payload 生效。

### 五角色切换与隔离

通过真实 `voice:set-voice` IPC 完成以下切换：

```text
千早爱音 -> anon
白祥 -> sakiko-white
黑祥 -> sakiko-black
墨提斯 -> mortis
```

每次切换均观察到：

- 面板标题和 AI 页当前角色更新。
- 聊天历史清空。
- LLM payload 使用对应 persona。
- 爱音使用 MyGO 背景。
- 白祥使用家庭变故前/CRYCHIC 时期。
- 黑祥使用 Ave Mujica/Oblivionis 时期。
- 墨提斯是保护睦的另一人格，不是黑化睦。

切换后的关系文件计数：

```text
mutsumi: 13
anon: 1
sakiko-white: 1
sakiko-black: 1
mortis: 1
```

### 重启恢复和按角色保留

重启同一隔离目录后：

- 配置、当前角色和音色恢复为墨提斯。
- `memory.json` 恢复墨提斯两轮聊天历史。
- AI 设置页显示墨提斯。
- 再成功回复一次后，mortis 计数变为 2。
- 切回若叶睦时聊天历史清空，但若叶睦关系统计保持 13。

最终关系计数：

```text
mutsumi: 13
anon: 1
sakiko-white: 1
sakiko-black: 1
mortis: 2
```

### 清空聊天历史不清空关系记忆

- 若叶睦再成功回复一次，计数从 13 变为 14。
- 调用 `window.api.clearChat` 后，`getChatHistory()` 返回空数组。
- 若叶睦关系记录仍为 14，称呼、喜欢和备注全部保留。

这确认“清空聊天历史”和“清空关系记忆”是独立边界。

### 失败和空回复不提交关系

- 空白消息被静默忽略，不产生聊天事件，关系计数不变。
- 停止 mock 后发送“失败路径验收”，产生：

```text
chat:error: fetch failed
```

- `memory.json` 只保存了该轮 user 记录。
- 若叶睦关系计数仍为 14，最后完成的 requestId 未改变。

这确认失败回复不会作为成功轮次提交关系。

### 损坏关系文件备份

使用第二个隔离目录：

```text
D:\AGENT\live\.manual-userdata-relationship-corrupt-20261130
```

向 `relationships.json` 注入不完整 JSON：

```json
{"version":1,"characters":
```

已确认生成：

```text
relationships.json.corrupt-1796035785694
```

这确认损坏根文件会被移出有效路径并保留备份。

## FAIL / PARTIAL

### 重启后顶部角色标题不一致

现象：

- `config.currentCharacter = mortis`
- 音色选择为“墨提斯”
- AI 页显示“当前角色：墨提斯”
- 控制面板顶部 `#panel-character-name` 仍显示静态默认值“若叶睦”

根因：

- `src/renderer/src/main.ts` 启动时没有用持久化当前角色初始化顶部标题。
- 只有后续 `character:changed` 事件会调用
  `panel.setCharacterName(character.name)`。
- 现有测试没有覆盖启动角色标题同步。

结论：

- 这是当前已知 P2 UI/状态一致性缺陷。
- 不能把“五角色启动恢复”标记为完全通过。
- 本轮没有修改功能代码。

后续修复复验（2026-12-02）：

- 当前工作区已修复启动标题同步，并隔离较新的角色事件与迟到的启动配置读取。
- 新增 2 项 renderer 回归测试；完整复验为 45 个测试文件、245/245 项通过，
  TypeScript 和生产构建通过。
- 使用新隔离目录 `.manual-userdata-character-title-20261202` 切换到墨提斯并
  重启后，顶部标题、AI 页、音色均为墨提斯，真实 `chat:history` IPC 返回空
  历史；随后切回若叶睦，三处角色状态同步更新。
- 此复验仍为 CDP/DOM 与 preload/IPC 证据，不替代真实物理输入验收。

### 损坏关系文件恢复 UI 原始受阻、后续通过

损坏文件备份成功后，该实例连续出现：

```text
GPU process exited unexpectedly: exit_code=-1073741515
GPU process isn't usable. Goodbye.
```

`--disable-gpu` 也未能恢复。因此以下结果未确认：

- renderer-ready 后恢复提示是否可见。
- 新空 `relationships.json` 是否写回。
- 损坏后继续进入 Live2D 和聊天链路。

只能记录为“备份成功，恢复提示 UI 本轮受阻”。

后续使用 `.manual-userdata-relationship-corrupt-retry-20261202` 和本地 mock
复验通过：

- renderer 正常加载，无 fatal UI，恢复提示“角色关系记忆损坏，已备份原文件并
  恢复为空记录”可见。
- 原损坏文件改名为 `relationships.json.corrupt-1796218867019`。
- 恢复启动不会立即创建新文件；通过真实设置和聊天 DOM 事件完成一次成功回复后，
  生成 `version: 1` 的新关系文件，若叶睦 `completedTurns` 为 1。
- 再次重启后新文件正常加载，聊天历史恢复，未新增损坏备份或 fatal UI。

### 真实物理鼠标穿透

- CUA 点击在透明、鼠标穿透窗口下可能被判断为落在下层 Chrome。
- AX 树可以读取 Electron 面板，但点击仍可能被拒绝。
- 本轮主要使用 CDP/DOM 事件完成状态和 IPC 链路验证。

结论：

- 真实物理右键和 click-through 仍需人工确认。
- CDP 验证通过不改变该边界。

### 本轮未回归

- OBS 窗口捕获。
- GPT-SoVITS、Faster Whisper 和真实麦克风语音闭环。
- 26 套模型逐套加载、贴图、动作和表情。
- 真实 LLM 的低情绪、技术问答和多轮连续性。
- 长时间运行、内存和 GPU 稳定性。
- Windows 安装包、升级、签名和干净机器安装。

### 后续 OBS 与物理输入复验

- OBS 32.2.1 的“窗口采集”源明确显示 `[electron.exe]: 若叶睦 Live2D`，预览中
  模型实际可见，OBS 窗口捕获通过。
- 真实物理右键在默认模型中心两次被 Windows 判定为落在下层 Codex。仅用 CDP
  尝试把模型移至右侧后再右键，虽然未出现跨窗口错误，但面板仍未打开。
- 因此物理右键、面板拖动/缩放、面板外点击和 click-through 仍待人工验收，
  不把 CDP 布置或未报错的点击记为通过。

## 清理和隔离

- 本地 mock 服务已停止，`18080` 无监听。
- 两个 `.manual-userdata-relationship-*` 目录仍未跟踪，禁止提交。
- 记录中没有写入 API Key、真实用户配置、聊天历史或关系记忆。
- 真实 `%APPDATA%\live2d-mutsumi-streaming` 未被读取、列出、修改或作为
  启动目录。

## 结论

关系记忆的核心生产链路已经获得隔离环境证据：

- 成功回复计数。
- 阶段推进。
- 有限事实提取。
- 按角色隔离。
- 跨重启持久化。
- 清空聊天历史后保留。
- 失败和空回复不提交。

原始验收后标题缺陷和损坏恢复链路均已修复或复验，但仍有以下边界：

- 真实物理鼠标穿透、语音和完整模型矩阵仍未回归；OBS 已通过后续复验。
