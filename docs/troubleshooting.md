# 故障排查与踩坑记录

本文只记录已经发生过的现象、已知原因和后续避免方式。不要把这里的旧尝试
当成无需验证的修复。

## 1. 沙箱内构建报 `EPERM`

现象：

- `npm run check` 或 `electron-vite build` 在 Windows 沙箱内失败。
- 常见位置是删除 `out/renderer/assets` 时出现 `EPERM`。

判断：

- 通常是文件权限/沙箱限制，不是 TypeScript 编译或测试失败。
- 应检查完整命令输出和退出码，不要直接修改构建逻辑。

处理：

- 在受控的沙箱外重新运行完整检查。
- 记录 `npm.cmd run check` 的实际退出码。
- 只把真正的 TypeScript、Vitest 或 Vite 错误归为代码问题。

## 2. 只改 `%APPDATA%` 没有隔离 Electron

历史现象：

- 首次验收只设置临时 `%APPDATA%`，但应用仍使用了真实用户目录：

```text
C:\Users\34328\AppData\Roaming\live2d-mutsumi-streaming
```

原因：

- Electron 的 Chromium/userData 状态不只看 `%APPDATA%`。
- 可能写入 cache、偏好或本地存储。

后续规则：

- 必须使用 `--user-data-dir=<绝对目录>`。
- 不读取、打印或提交真实配置内容。
- 发现误用后立即停止，重新用隔离目录启动。

## 3. 损坏配置恢复提示被启动状态覆盖（已修复）

现象：

- 已确认 `config.json.corrupt-<timestamp>` 备份生成。
- 应用可以继续启动。
- 但恢复提示的可见显示没有可靠截图证据。

已确认的代码事实：

- `ConfigService` 在 JSON `SyntaxError` 时 rename 备份并返回默认配置。
- 主进程通过 `queueOutputStatus` / `sendToOutput('app:status')` 传递恢复消息。
- renderer 启动末尾会主动上报“随机动作模式”。
- 定时随机动作每 15 秒也可能更新全局状态。

根因：

- 主进程在 `did-finish-load` 时刷新恢复消息，但 renderer 的 `app:status`
  监听可能尚未注册。
- 即使用户看到消息，`CharacterPanel` 的异步清单刷新也可能再次上报“当前服装”，
  覆盖较早的恢复提示。

修复：

- 新增 `RendererStatusQueue`，renderer-ready 前只排队，不提前发送。
- renderer 只有在状态监听、模型初始化和角色面板清单刷新完成后才发送
  `renderer:ready`。
- 主进程先投递 renderer 的初始状态，再按顺序刷新配置/历史恢复消息。
- 回归测试覆盖排队顺序、ready 后立即发送、重复 ready 不重发，以及
  `CharacterPanel.waitUntilReady()` 的初始化边界。

验证：

- 隔离目录中同时破坏 `config.json` 和 `memory.json`。
- 生产页面在约 `455ms` 时显示：
  `聊天历史文件损坏，已备份原文件并恢复为空历史`
- 15 秒随机动作触发前已可靠显示最后一条恢复提示。

## 4. 损坏 `memory.json` 恢复

现象：

- 生成 `memory.json.corrupt-<timestamp>`。
- 应用可继续启动。

当前判断：

- 备份和空历史恢复逻辑有效。
- 恢复提示与 config 共用 renderer-ready 状态队列，已完成生产环境验证。

注意：

- 不要手工删除 `.corrupt-*` 文件，除非确认不再需要追溯。
- 不要通过“把损坏文件当空数组”规避备份逻辑。

## 5. GPT-SoVITS 启动失败

常见原因：

- `gptSovitsDir` 路径错误。
- `runtime\python.exe` 不存在。
- `api_v2.py` 不存在。
- 权重文件不存在或路径名不匹配。
- 参考音频不存在。
- 端口 9880 被其他程序占用。
- 模型或环境加载时间超过 `startupTimeoutMs`。

当前行为：

- 应用会先探测 `/tts`。
- 如果服务已运行，使用外部服务，不接管。
- 如果应用自己启动的进程提前退出，会读取 stderr 并快速报错。
- 启动超时会显示明确错误。

不要：

- 把 API Key 或训练音频路径写入日志。
- 用终止外部服务的方式“清理端口”，除非确认服务不是用户其他进程。

## 6. Faster Whisper 启动或识别失败

常见原因：

- 缺少 `runtime\python.exe`。
- `large-v3-turbo` 模型文件不完整。
- `model.bin`、`config.json`、`tokenizer.json` 或 `vocabulary.json` 缺失。
- CUDA/精度配置与当前环境不兼容。
- 首次下载模型耗时超过启动超时。

当前行为：

- `/health` 返回 `{ "ok": true }` 才认为服务就绪。
- STT 同时只允许一个请求。
- 转写有 `sttTranscriptionTimeoutMs`（默认 120 秒）。
- 服务启动有 `sttTimeoutMs`（默认 600 秒）。
- 正常关闭会请求服务退出并清理应用管理的子进程。

验收时要确认：

```text
9880
9881
```

在应用关闭后没有残留监听。

## 7. 音频播放超过 30 秒误报超时（已修复）

旧实现：

```text
ElectronAudioSink timeoutMs = 30000
```

固定超时会让长于约 30 秒的音频在播放完成前进入错误状态。

当前实现：

- 从完整 WAV 的 `fmt` 和 `data` chunk 计算音频时长。
- 使用基础 30 秒与“音频时长 + 15 秒余量”中的较大值。
- 非法或无法解析的 WAV 回退 30 秒。
- 超时会先发送对应 `voice:stop` 再拒绝主进程等待，renderer 不会继续播放。
- 正常结束、播放错误和主动停止都会清理计时器。

修改该逻辑时必须同时测试长音频、正常结束、播放错误和主动停止，不要简单改为
无限等待。

## 8. renderer 崩溃后自动恢复（已实现）

当前行为：

- 非正常 renderer 退出后先清除模型、面板和拖拽交互状态。
- 按 500ms、1s、2s 退避重载，最多 3 次。
- 每次加载后稳定运行 30 秒才清零恢复次数。
- 应用退出、窗口销毁和 `clean-exit` 不触发重载。
- 3 次仍失败时停止恢复，写入 `live2d-error.log` 并显示一次原生错误提示。

排障注意：

- 不要去掉稳定窗口后只按加载次数判断，否则“加载后立即崩溃”会形成快速循环。
- 不要改成无上限自动 reload。
- 修改恢复策略时必须测试退避、稳定窗口、销毁取消和 reload 抛错。

## 9. 快捷键与输入冲突

已修复：

- 全局 F1-F4 由 Electron 注册。
- 窗口内数字键 1-4 只在非编辑控件中生效。
- `keyboardShortcuts.ts` 会忽略 `INPUT`、`TEXTAREA`、`SELECT` 和
  contenteditable。

仍需注意：

- F1-F4 可能被其他程序占用；注册失败只写 console warning。
- F1-F4 均已有真实独立切换证据，最近补充记录以
  `docs/acceptance/2026-11-29-real-environment.md` 为准。
- 修改快捷键时必须测试输入框首次数字输入、IME、窗口失焦和全局冲突。

## 10. 透明窗口/鼠标穿透下自动化操作不稳定

现象：

- 自动化工具在透明、鼠标穿透窗口中右键或长按麦克风时可能失焦或丢失事件。
- 曾经通过人工/元素定位完成右键和麦克风验证。
- 2026-12-02 的 CUA 点击仍可能被判断为落在下层 Chrome。
- AX 树能读取 Electron 面板，但 CUA `click` 仍可能被拒绝。

当前判断：

- 没有证据证明这是应用缺陷。
- 透明窗口 + `setIgnoreMouseEvents` + 模型命中测试会使自动化工具更难模拟。
- 这不是单一工具故障，也不能通过“AX 树可见”推导物理点击可达。
- 2026-12-20 已在隔离生产 Electron 中用 Win32 系统级指针输入完成一轮验收：
  `SetCursorPos`/`mouse_event` 经系统命中打开面板、拖动、缩放和关闭，
  `WS_EX_TRANSPARENT` 在 `0x80028`/`0x8` 间正确切换，后台原生 WinForms 窗口
  也实际收到 click-through 点击。该证据不是 CDP 合成事件，但仍不是人类
  手持硬件鼠标或触控验收。

可复用处理：

- 使用本机 CDP（本轮为 `127.0.0.1:9223`）检查 renderer 状态、触发真实 DOM
  事件并验证 preload/IPC/持久化链路。
- CDP/DOM 证据只标记为“状态与事件验证”，不能标记为真实鼠标穿透通过。
- 需要操作系统输入证据时，可在隔离生产 Electron 中用 Win32
  `SetCursorPos`/`mouse_event`，并同时记录 `GetWindowLongPtrW` 的
  `WS_EX_TRANSPARENT`、`WindowFromPoint` 根窗口、输出窗口矩形和后台探针
  实际收到的 `MouseDown`。只调用 CDP 或只读 AX 树都不够。
- 自动化期间要保持系统光标稳定并核对按钮已释放；本轮曾因人工移动鼠标让
  右键释放前漂出模型区，误表现为“面板没打开”，停止移动后同脚本通过。
- 需要人类手持硬件结论时，仍须用真实鼠标人工回归，并记录右键位置、面板
  拖动/缩放、关闭、面板外点击和在后台窗口的穿透结果。

后续人工回归顺序：

1. 先把鼠标移动到模型内部。
2. 右键并确认面板打开。
3. 用面板标题栏拖动。
4. 用右下角手柄缩放。
5. 再测试面板外点击和穿透。

## 11. OBS 捕获

已确认：

- OBS 窗口捕获可识别：

```text
[electron.exe]: 若叶睦 Live2D
```

- 预览中透明模型正常显示。

如果看不到：

1. 确认选择的是应用输出窗口，不是开发工具或其他 Electron 进程。
2. 确认窗口不是最小化。
3. 检查 OBS 窗口捕获的透明通道设置。
4. 重新选择窗口源，必要时重启 OBS。

## 12. Live2D 构建 warning

现象：

```text
<script src="./vendor/live2d.min.js"> can't be bundled without type="module"
```

当前判断：

- classic script 是 Live2D 运行时的既有加载方式。
- 构建仍成功，生产窗口和 OBS 已通过真实环境启动验证。

不要在没有生产启动、模型加载和 OBS 回归的情况下把它改成 module。

## 13. 模型清单资源无法生成

检查：

- `LIVE2D_SOURCE_ROOT` 是否指向正确目录。
- 源目录下是否有 `338`、`037`、`341` 角色目录。
- 每个服装目录是否有 `buildData.asset`。
- `.moc`、贴图和物理文件是否实际存在。

`prepare-models.ts` 只注册实际存在的文件；缺少 `.moc` 会明确抛错，缺少可选
动作/表情会被跳过。

## 14. API Key 解密失败

当前行为：

- `ConfigService.getApiKey` 捕获解密失败并返回空字符串。
- `apiKeyError` 会进入配置视图，UI 提示重新输入。
- 配置加载不应因为 Key 解密失败而阻止应用启动。

不要：

- 把解密错误当成可恢复的明文 Key。
- 将加密值打印到日志。
- 删除配置来“修复”用户 Key，除非用户明确同意。

## 15. 模型快速切换被旧请求覆盖（已修复）

现象：

- 快速选择多个模型时，较早请求可能最后完成。
- 旧模型可能覆盖新模型，并触发错误角色、音色或会话切换。

根因：

- 多个 `switchModel()` 并发等待 `Live2DModel.from()`。
- 旧调用没有“是否仍为最新请求”的判定，完成时会无条件挂载并更新当前模型。

修复：

- `ModelManager` 使用单调递增切换序号。
- `Live2DRenderer.load()` 在加载完成后检查序号；过期模型直接销毁。
- 加载预检后通过 `model:commit` 等待主进程提交；只有主进程接受的模型才更新
  面板、聊天头像和角色页。
- 同角色换装保留聊天会话，跨角色切换仍清空历史；提交失败或悬空候选会在所有
  切换结束后恢复到已提交模型。

验证：

- 自动化覆盖旧请求先完成、旧请求后完成和最新请求失败。
- 隔离生产环境中将旧请求延迟 1.8 秒，最终仍保持最新请求的模型和角色。

## 16. 重启后顶部角色标题仍为“若叶睦”（已修复）

现象：

- 隔离实例重启后，配置、音色选择和 AI 页都恢复为墨提斯。
- 控制面板顶部 `#panel-character-name` 仍显示静态默认值“若叶睦”。

根因：

- `src/renderer/src/main.ts` 启动时没有用持久化当前角色调用
  `panel.setCharacterName()`。
- 现有 `window.api.onCharacterChanged` 只覆盖后续角色切换事件。
- `src/renderer/index.html` 中的静态默认标题在启动恢复路径没有及时被覆盖。

修复和验证：

- `SettingsPanel` 将启动配置中的角色名同步到顶部标题，后续角色事件也统一走
  `setCharacterName()`。
- 启动读取期间记录角色 revision；如果更新的角色事件先到达，迟到的启动配置只
  恢复 LLM 字段，不覆盖角色名。
- 2 项 renderer 回归测试覆盖墨提斯启动恢复和迟到启动配置隔离。
- 隔离生产实例已验证墨提斯重启后的顶部标题、AI 页、音色和聊天历史一致，
  随后切回若叶睦也一致。

## 17. 损坏 `relationships.json` 恢复（后续复验通过）

现象：

- 在隔离目录中注入不完整 `relationships.json`。
- 已生成 `relationships.json.corrupt-<timestamp>`。
- 同一实例随后连续出现 GPU `-1073741515`，无法确认 renderer-ready 后的恢复
  提示，也无法确认新空文件写回。

后续结论：

- 新隔离实例已确认恢复提示、备份、成功聊天后的有效文件写回和再次重启加载。
- 恢复加载只恢复内存空记录，不立即创建新文件；首次成功提交才原子写回。
- 早期 GPU `-1073741515` 属于环境波动记录，不再阻断该验收项。

复验方法：

- 使用新的隔离 `--user-data-dir`。
- 注入损坏文件前记录文件时间戳。
- 启动后先检查 `.corrupt-*` 是否生成，再检查新 `relationships.json`。
- renderer 就绪后检查恢复状态是否在随机动作状态之后仍可见。

## 18. Electron GPU 进程 `-1073741515` 具有环境波动

现象：

- 某些生产隔离实例可以正常渲染 WebGL2、Live2D 和完整控制面板。
- 另一些新目录实例会在 renderer 前退出：

```text
GPU process exited unexpectedly: exit_code=-1073741515
GPU process isn't usable. Goodbye.
```

- `--disable-gpu` 在失败实例中也不能保证恢复。

判断：

- 该错误不能在当前环境中简单归因于某次功能代码回归。
- GPU 崩溃会阻断生产 UI 验收，但不等于 TypeScript、Vitest 或构建失败。
- “一次启动成功”不能保证后续每个新隔离目录都成功；反之，一次失败也不能
  直接证明最新实现不可运行。

处理：

- 记录启动命令、隔离目录、GPU/软件渲染参数和退出码。
- 重新创建干净隔离目录并最小化启动参数。
- 不要在未获用户确认时删除真实用户目录或系统缓存。
- 如果同一基线在不同实例间表现不一致，分别保留成功和失败证据。

## 19. 更换 LLM 地址后旧 API Key 被发往新端点（已修复）

历史现象与触发条件：

- 已保存 API Key 后，在设置页只改 Base URL、密钥输入留空并保存。
- 旧实现会在下一次聊天解密旧密钥并发往新 Base URL。密钥没有出现在配置
  视图，但请求层已经完成转发。

根因与修复：

- `ConfigService` 现在用 `apiKeyOrigin` 保存密钥绑定的 endpoint origin。
- 同一 origin 下修改路径保留密文；修改为不同 origin 且密钥留空会清除旧密文
  和绑定，重新输入后才加密并绑定新 origin。
- 升级前缺少 `apiKeyOrigin` 的旧配置在加载迁移时绑定到当时持久化的 Base URL
  origin。
- `getApiKey()` 解密前再次比较当前 Base URL origin 与绑定；不符时返回空值并
  报告“不匹配，请重新输入”。
- 设置页在换 origin 清除旧密钥后显示重新输入提示。
- 回归测试覆盖旧配置迁移、同源保留、跨源清除、新密钥重绑定、请求层拒绝
  陈旧绑定、设置页提示和明文不落盘。

当前结论：该缺陷已在交付分支 `codex/hardening-and-verification` 修复、提交，
通过定向与完整自动测试及 PR #3 两次远端 Windows CI。
仍不要打印解密值或完整请求头；若未来新增其他凭据、代理档或 provider 级
覆盖，必须继续验证凭据与 endpoint origin 的绑定，不能只依赖 `hasApiKey`。

## 20. 启动失败后进程仍在但永远没有窗口（已修复）

历史典型现象：

- 文件权限、占用、迁移写入或关系加载在 `app.whenReady()` 的异步启动链中
  抛错。
- 用户看不到窗口；进程仍在后台；第二次启动因单实例锁立即退出。
- 仅看到 `unhandledRejection` 日志或 `live2d-error.log`，没有 fatal UI。

排查顺序：

根因与修复：

- 旧 `whenReady().then(async …)` 启动链没有顶层 catch；拒绝只进入全局日志，
  进程不退出、不释放单实例锁，也没有错误对话框。
- 当前 `runStartupTask()` 包裹整个启动任务；拒绝后依次调用错误报告、启动失败
  对话框和 `app.exit(1)`。
- 错误报告和对话框各自在隔离的 try/catch 中，任一抛错都不能阻止后续退出；
  退出本身抛错也不会制造第二个 unhandled rejection。
- 测试覆盖成功启动、拒绝路径调用顺序，以及报告和对话框同时抛错时仍退出。

当前结论：顶层启动 Promise 拒绝已具备退出收敛，避免后台进程继续占锁；该结论
来自自动化边界测试，尚未在真实 Electron 故障注入中重新验收。renderer 已创建
后的错误仍由 fatal UI 或恢复链路处理。GPU `-1073741515` 是独立环境记录，
见第 18 节。

## 21. 设置显示已保存却回退、重启后角色与内容错配（部分修复）

历史现象：

- 设置保存与语音开关相近发生，之后某组设置回退或全局配置与控制器不一致。
- 换角色过程中退出，重启后 `config.json` 是新角色而 `memory.json` 是旧历史。
- 模型切换保存失败时，renderer 已改本地偏好和标题，主进程仍是旧角色；
  重启后模型、头像、人格或音色属于不同角色。

已修复：

- `ConfigService` 持有当前配置并用 `commit(update)` 串行生成新快照；LLM 设置、
  角色切换、语音设置和控制器交叉写入不再互相覆盖，全局 `appConfig` 镜像已移除。
- `currentModel` 已迁入 `config.json`；renderer 启动恢复该值，旧
  `control-panel.model` 键仅清理。模型切换提交失败会回滚画面，不再出现
  renderer 偏好领先于主进程角色的分裂。
- `memory.json` 保存角色所有权；角色切换跨文件窗口重启时会隔离错配历史，
  不会把旧内容挂到新角色。
- `memory.json` v2 用内部 `turnId` 区分展示历史和 LLM 上下文：失败或取消的
  用户消息仍可见，但只有同一 `turnId` 配对的成功用户/助手回合会在重启后
  进入会话；上下文按完整回合裁剪，不拆问答对。
- `config.json` 加载时校验已知容器和字段类型；JSON 或类型损坏会备份原文件并
  恢复默认配置。数值越界或旧格式字段仍走迁移回退，不按损坏文件处理。

剩余边界：

- 跨文件角色错配的磁盘后果已通过隔离 Electron 启动注入验证：新角色保持，
  旧历史改名为 `.other-character-*` 且 renderer 历史为空。写入过程中实时强杀
  仍不是该场景的覆盖范围；配置/关系 schema 损坏恢复也仍以自动化测试为主。
- 其他异步风险转入第 22 节的真实 Electron 注入与剩余边界。

排查时先确认所有路径使用同一个隔离 userData；区分 ConfigService 已提交快照、
控制器内存状态和 renderer 当前显示状态。角色问题同时记录重启前后配置和
`memory.json.characterId`；不要通过手工清空关系记忆验证，清空聊天与关系记忆
是两份独立数据。

## 22. 聊天/语音状态卡住、发送消失或应用退出很慢（工作区已修复，已有真实注入）

现象：

- 回复生成中保存 LLM 设置，回复被取消，但界面没有 complete/error，输入框
  一直禁用。
- 刚点清空又立即发送，随后完成的清空取消新请求并清掉界面。
- 音频转写期间切角色，旧转写完成仍自动发送到新会话；说话声音未被当前角色
  使用，或关闭后仍收到旧启动流程的 `error`。
- 关闭应用时卡在语音服务；TTS 服务重启后播放了错误角色权重。

已修复：

- `ChatSessionController.send()` 经串行受理队列处理，清空/设置更新/角色切换
  会取消在途回复并发出 `chat:cancelled`，迟到 chunk/complete 不再发出；
  renderer 收到终态后恢复输入。写盘期间的旧会话事件先缓冲：失败时原样放行，
  成功时丢弃并只发取消终态，避免回复在 I/O 期间污染清空或新角色历史。
- STT 在 IPC 入口捕获 speech epoch，清空、设置更新、切换角色或销毁后返回的
  旧结果会被丢弃；renderer 在活跃回复期间排队语音对话文本，当前回复结束
  后再发送，取消或清空时丢弃，避免绕过忙碌锁。
- TTS/STT 管理器保留自有进程句柄，后续健康探测不会把自有进程改认成外部
  服务；启动中禁用、播放中停用、切音色和意外退出重启会更新代际并清空旧
  音色缓存，外部端口服务不会被停止。启动轮询、探测、退出请求和退出等待
  均有超时，STT dispose 会中止启动轮询。TTS 启动 Promise 绑定启用代际，
  禁用尚未收敛时立即重新启用不会复用已取消任务；停止操作只等待受理时快照
  的旧启动，不会误等后来创建的新启动。播放等待超时会先发送 `voice:stop`。

已有真实 Electron 注入：

- 隔离实例预置跨文件错配后，真实启动保持新角色、将旧历史改名隔离并使
  renderer 历史为空。
- 本地慢 SSE 在 renderer 触发清空后真实断开，只出现一次 `chat:cancelled`，
  无迟到 complete/error；随后新消息正常完成，旧提示未进入新 Provider payload。
- 写屏障成功路径检测到真实 `config.json.<pid>.<uuid>.tmp` 后释放完成回复，
  旧回合只发一次 `chat:cancelled` 且后续使用已提交配置；失败路径把
  `config.json` 替换为目录触发真实 rename `EPERM`，缓冲 complete 原样放行，
  完整回合保留且未提交配置不生效。
- 延迟的旧代际 STT HTTP 响应在清空后未产生 `stt:result`，新代际结果正常送达；
  外部 TTS 停用和 Electron 退出也未向 mock 服务发送退出请求。
- 复制本机真实 Python 解释器后，受控 TTS 脚本与仓库 STT 脚本的 torch stub
  提前退出均使 TTS/STT 约 2.1 秒内进入 error，没有等待 5 秒启动超时。
- 真实 Python 子进程无限挂起时，TTS 启动中禁用约 5ms 进入 `off`，TTS/STT
  启动超时约 1.54 秒进入 `error`；场景在触发前确认 PID 存活，随后确认三个
  PID 都已退出。
- 受控真实 Python TTS/STT HTTP 服务响应探测和音色命令但忽略退出命令时，
  TTS 停用约 5.02 秒进入 `off`，STT 随 Electron 退出约 5.09 秒终止，两者均
  确认 PID 消失。
- TTS 用 800ms 延迟探测保持旧启动任务未收敛，禁用并立即重新启用约 0.95 秒
  内启动新 PID，最终 `off` 且无错误事件；修复前该路径会复用旧启动 Promise
  并错误报取消。另一阶段验证运行中服务禁用并立即启用约 2.07 秒完成替换，
  不会额外等待完整 5 秒退出超时；单元测试还覆盖已启动旧进程被终止且新进程
  存活，以及停止操作不误等新启动。
- 托管 TTS/STT 崩溃后由外部 HTTP 服务接管同一端口，TTS 停用/重新启用、
  STT 转录及 Electron 退出均未向外部服务发送退出请求，也未重复拉起托管
  进程，外部服务保持健康。

仍需保留的验证边界：

- 写屏障注入覆盖真实原子写入的成功和失败路径，但不证明任意进程崩溃窗口；
  启动挂起后的禁用/超时、端口复用和启停交错已覆盖；实际 GPT-SoVITS 五套
  权重、Faster Whisper 和 GPU 推理已由 `smoke:voice` 验证，但真实麦克风
  录音、授权和噪声环境仍待专项验收。

排查顺序：

1. 以 requestId 串起 start/delta/complete/error/cancelled/clear，并单独记录
   STT `stt:result` 的 speech epoch 与聊天输出事件。
2. 记录用户动作顺序与回调到达顺序，尤其设置保存、清空、角色切换和语音发送
   是否并行。
3. 语音进程分别记录：启用/禁用代际、启动 Promise、探测、自有进程句柄、
   当前 endpoint、`loadedVoice` 和退出请求；不要打印音频或凭据。
4. 应用退出卡住时确认是 TTS 还是 STT 的等待；检查是否等待自有进程退出或
   外部端口探测，并保留现有有界超时证据。
5. 复测必须包含正常完成、主动取消、超时、子进程提前退出、启停交错和外部
   端口复用，不能只测启动成功。

## 23. 合法 JSON 仍导致启动失败、静默丢失或重复计数（已修复，已通过真实 Electron 故障注入验证）

判断要点：

- 根 JSON 语法正确不代表业务合法。`ConfigService` 现在在归一化前校验已知
  `config.json` 容器和字段类型；字段类型错误会备份为
  `config.json.corrupt-<timestamp>` 并恢复默认配置，不再由 `.trim()` 抛
  `TypeError`。合法类型但数值越界或旧字段仍按迁移规则回退并写回。
- `memory.json` 现在校验 `version/characterId/entries`；v2 还校验每条记录的
  role/content/createdAt/非空 `turnId`。非法结构和条目会进入 `.corrupt-*`
  备份，不再送入启动或 Provider。旧裸数组和 v1 文件会先绑定当前角色，再把
  相邻 user/assistant 配为成功回合并迁移到 v2；错配文件在迁移前隔离。
- 展示读取仍保留孤立用户提问，便于重启后看到失败提问；`loadTurns()` 只投影
  同一 `turnId` 配对的完整成功回合，孤立助手会被忽略，失败、取消、空回复
  不会进入后续 Provider payload。对话裁剪按完整回合进行。
- `relationships.json` 根结构损坏仍整文件备份并恢复空记录。只有单角色记录
  不合法时，先复制原文件到 `.corrupt-<timestamp>`，只重置损坏角色、保留其他
  角色，并在启动状态中显示涉及角色；下一次成功提交才写回净化后的文件，原始
  备份保留。
- 关系请求按角色保存最近 128 个已完成 ID。窗口内 `A -> B -> A`、并发同 ID
  和跨重启重放不会重复计数；进行中同 ID 会被静默拒绝，不会覆盖原回合或启动
  第二次请求。更早 ID 已裁剪，不保证去重；这是有界窗口，不是无限期幂等。
- 关系写失败不改变聊天终态，但失败轮没有待提交补偿；文件恢复后不会自动补回。

排查时应先把原文件复制到仓库外的受限临时目录做结构化脱敏统计，不记录用户
内容；确认真实用户数据时禁止迁移或覆盖原文件。

## 24. 测试、验收和发布结论的适用边界

- 当前 50 个文件、369/369 单元测试、模型引用检查、Python 语法检查和
  renderer bundle 隐私检查通过，
  只证明这些静态/行为断言。模型检查确认仓库中的 26 套模型和 3334 个文件
  引用存在且路径安全，不检查贴图内容、动作质量或运行期损坏回退；Python
  检查只做标准库编译；实际 torch/FastAPI/Faster Whisper 环境另由
  `smoke:voice` 验证，但不等于真实麦克风录音验收。
- `smoke:electron` 已实际启动生产构建，并在仓库外临时 `--user-data-dir` 下
  通过 CDP 核对 renderer 就绪、preload/IPC、26 个模型按钮、Pixi/WebGL、
  当前模型和 clean exit。它是自动化的状态/事件证据，自身不检查屏幕像素，
  也不替代 Win32 系统级命中/click-through、人工硬件鼠标穿透或 OBS 回归；
  逐套模型像素与状态由下述独立 `smoke:models` 覆盖。
- `smoke:models` 在 2026-12-20 以隔离生产 Electron 逐套点击 26 个现有模型
  按钮并通过 26/26：每套仅有一个运行时 `Live2DModel`、有效包围盒、无
  WebGL 丢失或 fatal；透明页面截图解码后的最弱指标为 alpha 130339、
  opaque 127893、彩色 58822、较亮 105970 像素。运行时 motions 定义数
  `42..107`、expressions 元数据数 `18..29` 与各自 `model.json` 精确一致；
  26 套首条现有动作均经真实动作按钮和 IPC 接受并更新精确状态。该快速
  命令只覆盖逐套加载、元数据和首条动作；命令不进入默认 `check`/CI。
- `smoke:models:full` 随后在同日以隔离生产 Electron 逐条覆盖 26 套模型的
  1303 个 motion group、2534/2534 条 motion 规格与 696/696 个 expression：
  每项要求真实运行时启动/应用成功、加载与当前 group/index/expression 匹配，
  并检查裁剪透明 PNG 的 alpha/opaque/color/bright 像素和包围盒。
  3230 个采样帧全部通过，最弱为 alpha 28645、opaque 27981、color 11317。
  每个 motion/expression 只有一个采样帧，不等于播放到自然结束或逐帧无穿模，
  也不证明主观画质、OBS 输出或长时间稳定性；同样不进入默认 `check`/CI。
- `fault:electron` 最新构建以 `CI=true` 实跑通过 15 个场景，覆盖配置与关系
  根/单角色 schema 损坏恢复、聊天跨重启展示与上下文隔离、CDP 阻断生产模型
  请求后的同族回退提交、错配历史启动隔离、慢 SSE 取消与续聊、真实原子写屏障
  成功/失败、旧 STT 代际、外部 TTS/STT 存活、真实 Python 解释器受控提前退出、
  启动挂起终止，以及运行中服务忽略退出命令时的有界等待和强制终止。TTS 启停
  交错和端口复用也已验证；播放超时先发送 `voice:stop` 有单元测试。它不覆盖
  实际 GPT-SoVITS/Faster Whisper 依赖、权重、GPU 推理、物理输入或屏幕像素；
  PR #3 的 push run `50630325174` 和 pull_request run `50630349057` 已证明
  新增步骤在远端 Windows runner 通过，旧 PR #2 结果不再作为这些步骤的证据。
- `smoke:voice` 在 2026-12-20 以隔离生产 Electron 逐套跑通若叶睦、千早爱音、
  白祥、黑祥、墨提斯。五套实际 GPT-SoVITS 权重均生成合法非空 WAV，完成
  renderer 播放、WAV IPC 回送、Faster Whisper `large-v3-turbo` 非空转录，
  并确认停用/退出后的自有 TTS/STT PID 消失。脚本只断言转录包含锚词
  `こんにちは`；墨提斯只返回 `こんにちは!`，黑祥后半句误识别，不能把非空
  结果外推为逐字准确率或主观音质。该路径未经 `getUserMedia`/`MediaRecorder`，
  不替代真实麦克风授权、设备/噪声和长时间稳定性验收。
- `smoke:voice:soak` 在 2026-12-22 以若叶睦在同一隔离生产 Electron 中完成
  12/12 轮真实 GPT-SoVITS→播放→WAV IPC→Faster Whisper 闭环，每轮独立请求
  ID 且转录包含锚词 `こんにちは`，TTS/STT 托管 PID 均退出。默认每 2 秒采样
  Electron 根/直接子进程及托管 Python 进程，共 36 次；工作集之和可能包含
  共享页，私有内存首值 11154.1 MiB、末值 11250.1 MiB、峰值 11658.7 MiB、
  差值 `+95.9 MiB`。`nvidia-smi` 没有可映射到受控 PID 的计算显存记录，
  因此报告 `n/a`，不能把它理解为 0 MiB 或应用未使用 GPU。该命令未设置泄漏
  阈值，不构成数小时稳定性、内存泄漏、GPU 显存稳定性、真人/多设备/噪声、
  逐字准确率或主观音质验收；证据见 `docs/acceptance/2026-12-22-voice-soak.md`。
  同一构建追加 `--rounds 30 --timeout-ms 900000` 后完成 30/30 轮、96 次采样、
  耗时 358996 ms，TTS/STT PID 均退出；私有内存差值 `+110.2 MiB`、峰值
  11681.7 MiB，工作集峰值 4604.6 MiB。工程上仍把 30 轮视为中短时复验：
  没有趋势回归、稳态判定或泄漏阈值，不得写成长时间稳定性通过。
- `smoke:microphone` 在 2026-12-20 以真实 GPT-SoVITS 固定句经独立系统播放器
  从默认扬声器输出，页面合成事件驱动现有按钮完成一次真实权限、
  `getUserMedia({audio:true})`、48 kHz 单声道设备、Opus `MediaRecorder`、
  IPC、Faster Whisper 和轨道/进程释放。它使用合成页面输入与合成声源，不替代
  物理按键、真人、多设备/噪声或长时稳定性；诊断见第 26 节。
- 隔离生产 Electron 的系统级鼠标交互同日在同一类临时 `--user-data-dir` 中
  通过 Win32 `SetCursorPos`/`mouse_event` 验收：模型右键开面板、标题栏
  拖动、右下角缩放、关闭按钮、过程外拦截、释放后恢复及后台 WinForms 窗口
  收到实际点击均通过。该证据穿过真实 Windows 命中和消息路径，不替代人类
  手持鼠标、触控硬件、多显示器混合 DPI 或 OBS 输出像素验收；详见
  `docs/acceptance/2026-12-20-system-pointer-input.md`。
- API Key 绑定、启动 Promise 收敛、配置串行提交、聊天历史角色隔离、关系
  窗口内幂等、聊天命令终态/受理顺序、STT speech epoch，以及 TTS/STT 自有
  进程所有权和有界退出已有自动化证据；其中配置/关系 schema、聊天跨重启、
  写屏障和进程生命周期的代表性路径另有真实 Electron 注入，其余不能由该套件
  推定为已覆盖。关系窗口外去重和瞬时写失败补偿仍是明确边界。
- 偏好模型损坏时只在当前角色族内按“偏好、角色默认、同族其他模型”回退并
  通过 `model:commit` 持久化，同族全失败或回退提交失败仍 fatal；真实 Electron
  场景已通过 CDP 阻断模型加载请求验证回退提交和聊天历史保留，但不等于磁盘中
  畸形模型 JSON 的解析故障。Live2D 只允许主按钮启动拖动，resize 会把旧坐标
  夹回当前视口，已有 renderer 自动测试和 Win32 系统级指针验收；仍无人类手持
  硬件设备、多显示器混合 DPI 或 26 套模型逐套拖动验收。
- renderer 生产 CSP 使用 `default-src 'none'`，脚本/样式/字体/连接只允许
  `'self'`，图片和媒体仅按需要允许 `data:`/`blob:`，并禁止内联脚本/样式
  属性、eval、worker、object、frame、base URI 和表单提交；开发态仅额外允许
  Vite 样式注入与 HMR WebSocket。PixiJS 通过官方
  `@pixi/unsafe-eval@6.5.10` 在 renderer 创建前安装兼容补丁，因此生产策略
  没有 `'unsafe-eval'`。`check:bundle` 精确核对构建 HTML，生产冒烟确认真实
  meta 生效且内联脚本探针未执行；开发态策略只经 Vite 内存开发服务器首页
  确认，不替代打包安装实测。
- 22 个 IPC 通道已统一检查可信输出窗口主帧并校验运行时参数，测试遍历全部
  通道拒绝未知 sender/子帧和非法 payload；正常 preload/IPC 已由新构建的
  隔离冒烟复验。媒体权限只允许可信主帧 `audio`，video/组合/unknown/缺失
  被拒绝；真实主帧 `getUserMedia({audio:true})` 已由 `smoke:microphone`
  在本机默认设备通过一次。打包态忽略 `ELECTRON_RENDERER_URL` 仍仅由纯函数
  覆盖，尚未做安装包实测。
- Electron 透明窗口的普通 reload 不会走 `render-process-gone` 复位链路；
  若拖动/面板状态残留，先检查旧交互边界是否仍被主进程轮询使用。
- renderer 私有 persona 已通过 `characterFamilies.ts` 拆分移出；用
  `npm run check:bundle` 确认构建后的 `out/renderer/index.html`、JS 和 CSS
  不含 `CHARACTER_PERSONAS` 私有字段文本（当前 3 个文件、96 条标记）。
  `characterPersonas.ts` 仍位于 `src/shared/` 并进入主进程提示词组装，不要
  仅凭目录位置判断前端产物；门禁失败时检查 `modelCategories` 等共享依赖是否
  重新指向 `characterProfiles.ts`，不要删除扫描标记或复制 persona 绕过。
- 打开控制面板属于输出窗口的同一 OBS 捕获内容；观察模型捕获正常不等于
  已解决直播时隐藏控制面的问题。
- `.manual-userdata-*/` 已被 `.gitignore` 排除；ignore 不等于清理或加密。
  排查或验收产生的配置、历史、关系文件、缓存和日志仍不得读取或提交；优先
  使用仓库外隔离目录。
- 模型资源已进入 Git，而历史设计写明仅限个人使用。私有运行、测试通过和
  可公开分发是三件不同的事；在许可证确认前不得推导出可发布结论。

## 25. 真实语音闭环：STT 回到 idle 却没有 `stt:result`

现象：

- 真实 GPT-SoVITS 已通过 `voice:play` 返回非空 RIFF/WAVE，播放也回到 `idle`。
- `stt:state` 显示 `starting -> transcribing -> idle`，但 renderer 一直收不到
  `stt:result`，等待总超时会掩盖真正结果。

已确认原因与边界：

- `STTManager.transcribe()` 只有在 provider 返回去除首尾空白后的非空文本时
  才调用 `onResult`；空文本仍会把状态设回 `idle`。`ipcHandlers.ts` 也不会为
  空字符串发送 `stt:result`。因此 **STT `idle` 不等于产生了可用转录**。
- 2026-12-20 的真实墨提斯场景中，短句 `おはようございます` 合成出 1.42 秒、
  RMS 3741、峰值 22448 的非静音 WAV，但 Faster Whisper 的 VAD/解码链返回
  空文本；同一服务对较长固定句返回 `こんにちは!`。所以不能用“非静音 WAV +
  STT idle”证明识别成功，也不能仅凭空转录断言 TTS 损坏。
- TTS 音频直接回送 `transcribeAudio()` 时，Provider 仍以 `audio.webm` 文件名
  和 MIME 提交；本机 Faster Whisper 能从内容识别实际 WAV。这个兼容性不能
  外推为所有文件格式、损坏音频或未来模型版本都能被接受。

排查顺序：

1. 同时记录 `stt:state`、`stt:result`、请求 `requestId` 和会话 speech epoch；
   若状态已 `idle` 且超过短暂事件排序余量仍无 `stt:result`，按空结果处理并
   快速失败，不要等待整个启动/转录超时。
2. 只记录 WAV 字节数、RIFF/WAVE 头和解析后的时长/采样参数，不把完整音频或
   用户语音写入日志；需要判断是否静音时只在隔离临时文件做 RMS/峰值统计。
3. 把同一临时 WAV 直接提交给真实 ASR `/transcribe`，分别检查 HTTP 状态、
   JSON `text` 和超时；再换较长固定句重试，以区分静音、VAD 过滤、模型质量
   和 Electron IPC 问题。
4. 若直接请求能返回文本而 Electron 未收到，再查 `speech epoch`、请求上界
   和可信 sender；若直接请求也返回空，不要归因于 preload/IPC。
5. 复测必须包含至少一条较长固定句、真实 TTS 输出、Faster Whisper 非空结果、
   TTS 停用后的 PID 退出和 Electron 关闭后的 STT PID 退出；不经过真实
   `getUserMedia`/`MediaRecorder` 的结果不能标成真实麦克风验收。

## 26. 真实麦克风验收被 AEC 或失焦提前停止

现象：

- `getUserMedia({audio:true})` 已真实授权，`MediaRecorder` 返回非空 Opus，
  但应用自己 `<audio>` 播放 TTS 时转录为空或严重缺字。
- 外部声源播放器在录音开始后才启动时，录音只持续十几毫秒到数秒就被停止，
  停止栈来自 `ChatPanel.stopRecording()`。

已确认原因与处理：

- 生产默认约束会让 Chromium 开启 `echoCancellation`、`noiseSuppression` 和
  `autoGainControl`。当 Electron 自己通过 `<audio>` 播放 TTS 时，AEC 会把
  同一回放当作远端参考并明显抑制它；隔离诊断中 14.1 秒录音只有 14 个活跃
  100 ms 窗口、最大 RMS 约 0.045，Whisper 返回空文本。测试没有为通过而关闭
  产品 DSP；`smoke:microphone` 改由独立 Windows `SoundPlayer` 从默认扬声器
  播放真实 GPT-SoVITS 输出，保留生产 `{audio:true}`，随后得到 44 个活跃窗口、
  最大 RMS 0.1065 和完整固定句。
- `ChatPanel` 在按钮 `pointerleave`/`pointercancel` 和窗口 `blur` 时主动停止
  录音，这是既定交互保护。自动化在按下后再启动外部进程容易触发该路径；
  `smoke:microphone` 先让播放器进程启动并报告 ready，再合成按下事件，确认
  录音维持到显式 `pointerup` 才停止。不要把这种提前停止误判为麦克风或
  `MediaRecorder` 硬件故障。
- CDP 虚拟指针也可能自动产生 `pointerleave`。最终脚本把 CDP 仅用于移开虚拟
  指针，以页面内合成 `PointerEvent` 驱动同一按钮处理逻辑；这属于状态/事件
  验收，不是真实物理鼠标或触摸长按验收。
- `MediaStreamTrack.stop()` 不以保证派发 `ended` 事件作为完成凭据；脚本包装
  观测实际 `track.stop()` 调用，同时保留录音 `stoppedAt` 必须不早于
  `pointerup` 的断言。

## 27. Windows 测试清理偶发 `ENOTEMPTY`，疑似关系持久化失败

现象：

- 同一代码树的 PR Windows `Check` 通过，但合并后的 `main` run
  `50631287976` 有一个 `ChatSessionController` 测试在 `rm()` 测试临时目录时
  报 `ENOTEMPTY`。
- 日志发生在测试 `afterEach` 清理阶段，不是业务断言或 `writeJsonAtomic()`
  自身报错。

已确认原因与处理：

- `ChatSessionController.send()` 等待聊天完成，但成功回复触发的关系记忆写入
  由 `RelationshipTurnTracker` 的串行尾部在后台继续执行；这是“关系写失败
  不改变聊天 complete、历史写入和 TTS 行为”的既有语义。
- 测试 `afterEach` 立即递归删除 `controller-relationships-*`，Windows 上可能
  与仍在运行的 `relationships.json` 原子写入竞争，导致删除非空目录时报错。
- 新增 `ChatSessionController.waitForRelationshipIdle()`，转发
  `RelationshipTurnTracker.waitForIdle()`；测试 helper 在删除临时目录前先
  `dispose()` 并等待该尾部收敛。生产 `send()` 的返回时机与无阻塞语义不变。
- 新增带受控 Promise gate 的确定性回归测试，确认空闲等待会阻塞到尾部提交
  真正完成。修复后完整门禁为 49 个文件、359/359 项测试通过，控制器文件
  连续重复运行 20 次通过；修复经 PR #4 合并入 `main` `dd221e8`，
  远端 Windows CI 通过。

排查顺序：

1. 先区分 `ENOTEMPTY` 来自测试删除临时目录，还是来自业务原子写入；不要仅凭
   测试清理异常判断关系文件格式或用户数据损坏。
2. 检查测试结束前是否还有由聊天完成事件排入后台的 `RelationshipTurnTracker`
   尾部提交；不要用固定 `sleep` 或吞掉删除错误掩盖竞态。
3. 测试清理应先取消并收敛待处理异步工作，再删除临时目录；本路径应使用
   `waitForRelationshipIdle()`，并保留 gate 回归测试验证真正等待。
4. 检查 `%TEMP%` 中可疑目录时先核对创建时间/文件名，避免把修复前保留的旧
   测试目录误判为本次泄漏；不得读取真实用户目录来排查测试竞态。

## 28. Windows CI 偶发等待后台文件写回或托管 PID 文件超时

现象：

- 同提交的 push 与 pull_request 两套 Windows `Check` 中，一套通过而另一套
  在 `fault:electron` 的 `relationship-record-schema` 或
  `managed-active-force-exit` 场景等待后台文件超时。
- Electron/业务断言未先失败；同场景在另一个 runner 或本地运行下通过。

已确认原因与处理：

- 关系记录场景通过 `waitForAsyncCondition` 等待后台文件原子写回，原默认上限
  12 秒；托管 Python 场景通过 `waitForPidFile` 等待真实解释器写出启动 PID，
  原默认上限 5 秒。共享 Windows runner 的磁盘和进程启动偶发较慢；例如 run
  `50939629711` 的 `managed-active-force-exit` 在 5 秒后等待 active STT PID
  文件超时，而同提交的 PR run 通过。
- 两个 helper 的默认上限现已统一为 30 秒，继续要求相同的文件内容、PID 和
  进程退出断言；没有吞错或用固定 sleep 替代条件等待。启动超时与 TTS 启停
  交错断言改按 renderer 捕获事件时间计时，避免 runner 文件轮询延迟扭曲应用
  协议耗时。
- UI 事件等待仍为 12 秒，mock HTTP 请求仍为 8 秒；场景失败语义不变。
- 修复提交 `a2fea18` 的 push/PR runs `50940612434`/`50940617593` 均通过。
- PR #6 已合并为 `main` `b8732ce`，合并后的 push run `50948359268` 通过。
- 后续 Windows run 又让 `managed-active-force-exit` 在等待 TTS `idle` 时
  超过测试配置仅 5 秒的 `startupTimeoutMs`，应用按测试配置正确进入
  “GPT-SoVITS 启动超时”；产品默认启动超时为 5 分钟。期望真实 Python
  服务成功启动的 `managed-active-force-exit` 与端口复用场景，其
  `startupTimeoutMs`、`sttTimeoutMs` 和就绪事件等待现统一使用 30 秒测试
  预算；故意验证 1.5 秒启动超时的场景不变，强制退出和启停交错业务阈值也
  不改。
- 排查时应先比较同提交另一套 run 与失败步骤位置，不要把单次 runner 慢 I/O
  误判为关系持久化或语音进程逻辑回归；如果 30 秒仍失败，应按真实场景故障继续
  定位，不得继续盲目放宽。

## 29. `smoke:persona` 被公共端点或 OpenCode Go 兼容要求挡住

现象：

- 公开匿名端点返回 HTTP 402 `FREE_LIMIT`，提示同一网络每 45 秒只能完成
  1 次回复，或返回 HTTP 429 `RATE_LIMITED`。
- 模型列表仍列出某个别名，但实际请求返回 HTTP 400
  `Invalid model or alias: "openai/gpt-6-luna:classic"`；相同请求体还可能
  持续返回带同一时间戳的旧错误。
- 直接用户请求偶尔返回缓存的成功样本，但带角色 system prompt 的新请求仍
  失败；这不能作为人格场景验收样本。

处理方式：

- 先请求公开服务的 `/models` 核对当前别名，再用 `smoke:persona -- --model
  <Model>` 指定；需要稳定验收时优先使用自备 OpenAI 兼容服务，并通过
  `--api-key-env <ENV_NAME>` 让脚本读取环境变量。不要把密钥写进命令行、
  日志或文档。
- 公开匿名端点若继续使用，应按服务提示设置足够的 `--request-delay-ms` 和
  `--retry-delay-ms`，不要把瞬时限流当作产品 Provider 回归。
- 脚本对通用公开端点使用非流式请求并关闭 `x-opencode-session` 头；这是
  `stream`/`sessionHeader` 的可选兼容能力，产品默认仍为流式并发送该头。
- 端点持续返回 400/限流时应把真实样本验收标为受阻，只保留自动检查与传输
  测试证据；不得把超时、重试耗尽或缓存旧成功写成五角色人格验收通过。
- OpenCode Go 返回 `MissingSessionID` 时传 `--session-header`；返回
  `Model ... isn't included in OpenCode Go` 时先查询
  `https://opencode.ai/inference/go/v1/models`，使用当前套餐模型 ID。2026-
  12-29 的可用验收命令使用 Base URL
  `https://opencode.ai/inference/go/openai/v1`、模型
  `deepseek-v4.1-flash`、`--streaming --session-header`，并已完成预检 1 次和
  五角色三场景 25/25 次真实调用；2026-12-30 继续以
  `--scenario long-multi-turn` 和 `--scenario role-boundary` 完成新增场景
  25/25 与 10/10 次调用，均为 `retries=0`、`warnings=0`，两次运行累计
  五角色五场景 60/60。公开匿名端点仍因 502/401/限流不作为稳定依赖。

## 30. Windows CI 故障注入的 STT 超时与 Python 冷启动抖动

现象：

- 同提交另一套 Windows `Check` 通过，而失败运行在
  `managed-startup-termination` 报 `Timed out waiting for TTS startup
  cancellation PID file`，或在 `managed-exit` 观察到的 STT 消息为
  “语音识别服务启动已取消”，没有出现预期的“语音识别服务启动失败”。

已确认原因与处理：

- `STTManager.transcribe()` 原先把 `transcriptionTimeoutMs` 从调用开始即
  启动，计时覆盖了探测、拉起和等待服务就绪的整个冷启动。测试同时把
  `sttTimeoutMs` 和 `transcriptionTimeoutMs` 设为 5 秒时，共享 runner
  的 Python 冷启动若先触发转写计时，就会用 `AbortController` 中止启动
  轮询并报取消，而不是观察子进程提前退出。
- 现在转写计时仅在 `ensureStarted()` 完成后启动；服务启动阶段只受
  `sttTimeoutMs`、销毁取消和进程退出控制。销毁仍会中止启动或转写，
  启动提前退出仍优先报告启动失败，真正挂起的转写仍按原阈值中止。
- `managed-startup-termination` 需要在超时前写出 PID 再验证取消，原 1.5 秒
  测试预算不足以覆盖共享 Windows runner 的偶发 Python 冷启动。现改为
  10 秒启动/超时预算和 3 秒事件宽限，PID 等待上限与其对齐，并让挂起脚本
  用内建 `open()` 写 PID、移除 `pathlib` 导入。产品默认启动/转写超时不变。
- 验证结果：慢启动测试通过；完整 `npm run check` 为 50 个测试文件、
  369/369 项；`npm run fault:electron` 十五类通过，STT 提前退出约 2.0 秒、
  TTS 启动禁用约 4ms、TTS/STT 启动超时约 10.02 秒且 PID 均退出。
- 排查时应区分三件事：真实子进程是否提前退出、启动轮询是否被错误的转写
  计时中止、以及测试预算是否短于 runner 冷启动。不要只提高 PID 等待上限；
  若管理器已因超时杀掉进程，延长等待无法形成有效取消证据。
- 修复经 PR #13 合并为 `main`
  `18071995e1786f6a3cbf2423b1223131e0380223`；分支 push run
  `52790276491`、pull_request run `52790328590` 和合并后 `main` push run
  `52790940795` 均一次通过，合并后工作流耗时 2m0s。
