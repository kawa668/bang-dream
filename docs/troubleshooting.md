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
- 正常结束、播放错误和主动停止都会清理计时器。

修改该逻辑时必须同时测试长音频、正常结束、播放错误和主动停止，不要简单改为
无限等待。

## 15. renderer 崩溃后自动恢复（已实现）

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

## 8. 快捷键与输入冲突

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

## 9. 透明窗口/鼠标穿透下自动化操作不稳定

现象：

- 自动化工具在透明、鼠标穿透窗口中右键或长按麦克风时可能失焦或丢失事件。
- 曾经通过人工/元素定位完成右键和麦克风验证。

当前判断：

- 没有证据证明这是应用缺陷。
- 透明窗口 + `setIgnoreMouseEvents` + 模型命中测试会使自动化工具更难模拟。

后续人工回归顺序：

1. 先把鼠标移动到模型内部。
2. 右键并确认面板打开。
3. 用面板标题栏拖动。
4. 用右下角手柄缩放。
5. 再测试面板外点击和穿透。

## 10. OBS 捕获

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

## 11. Live2D 构建 warning

现象：

```text
<script src="./vendor/live2d.min.js"> can't be bundled without type="module"
```

当前判断：

- classic script 是 Live2D 运行时的既有加载方式。
- 构建仍成功，生产窗口和 OBS 已通过真实环境启动验证。

不要在没有生产启动、模型加载和 OBS 回归的情况下把它改成 module。

## 12. 模型清单资源无法生成

检查：

- `LIVE2D_SOURCE_ROOT` 是否指向正确目录。
- 源目录下是否有 `338`、`037`、`341` 角色目录。
- 每个服装目录是否有 `buildData.asset`。
- `.moc`、贴图和物理文件是否实际存在。

`prepare-models.ts` 只注册实际存在的文件；缺少 `.moc` 会明确抛错，缺少可选
动作/表情会被跳过。

## 13. API Key 解密失败

当前行为：

- `ConfigService.getApiKey` 捕获解密失败并返回空字符串。
- `apiKeyError` 会进入配置视图，UI 提示重新输入。
- 配置加载不应因为 Key 解密失败而阻止应用启动。

不要：

- 把解密错误当成可恢复的明文 Key。
- 将加密值打印到日志。
- 删除配置来“修复”用户 Key，除非用户明确同意。

## 14. 模型快速切换被旧请求覆盖（已修复）

现象：

- 快速选择多个模型时，较早请求可能最后完成。
- 旧模型可能覆盖新模型，并触发错误角色、音色或会话切换。

根因：

- 多个 `switchModel()` 并发等待 `Live2DModel.from()`。
- 旧调用没有“是否仍为最新请求”的判定，完成时会无条件挂载并更新当前模型。

修复：

- `ModelManager` 使用单调递增切换序号。
- `Live2DRenderer.load()` 在加载完成后检查序号；过期模型直接销毁。
- 只有实际应用的加载才更新模型偏好、面板、聊天角色和主进程会话。

验证：

- 自动化覆盖旧请求先完成、旧请求后完成和最新请求失败。
- 隔离生产环境中将旧请求延迟 1.8 秒，最终仍保持最新请求的模型和角色。
