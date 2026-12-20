# 2026-12-20 真实 Electron 麦克风声学验收

## 目标

验证隔离生产 Electron 在系统现有麦克风授权下的真实权限处理器、默认输入设备、
`getUserMedia({ audio: true })`、`MediaRecorder` 压缩、renderer IPC 和
Faster Whisper 的实际声学输入链路。验收不读取或修改真实用户目录，也不把
页面合成事件当成真实物理键鼠验收。

## 方法与链路

新增命令：

```powershell
npm run smoke:microphone -- --voice 若叶睦
```

它复用 `scripts/voice-smoke-electron.ts` 的 `--source microphone` 分支，在系统
临时目录创建隔离 `--user-data-dir`，启动生产构建：

1. 通过 `voice:set-enabled` 启动真实 GPT-SoVITS 服务并加载所选音色。
2. 使用同一 `GPTSoVITSProvider.synthesize()` 生成固定句 WAV，再由独立
   Windows PowerShell `System.Media.SoundPlayer.PlaySync()` 从默认扬声器
   播放。独立声源避免 Electron 自己的 `<audio>` 被 Chromium 默认回声消除当作
   远端参考后抑制；应用仍保留 `echoCancellation: true`、
   `noiseSuppression: true` 和 `autoGainControl: true`。
3. 页面内合成 `contextmenu` 和麦克风按钮 `PointerEvent`，经现有
   `ChatPanel` 监听器发起真实 `getUserMedia({ audio: true })`。发送前先把
   CDP 虚拟指针移离按钮，避免 hover 离开误触产品的停止录音保护。
4. 录音维持到外部播放结束并余留 600 ms，再合成 `pointerup`，由现有
   `MediaRecorder` Blob → `window.api.transcribeAudio()` IPC → 主进程
   Faster Whisper 完成识别，并等待结果进入聊天输入框。
5. 断言录音在 `pointerup` 前没有提前停止，轨道随后被 `track.stop()` 释放，
   且没有把生成的 WAV 直接交给 STT；随后停用 TTS、关闭 Electron，并确认
   TTS/STT 托管 PID 退出和临时目录清理。

固定声源句：

```text
こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。
```

## 最近一次通过结果

环境为 Windows、Electron `37.10.3`、Realtek 麦克风阵列与 Realtek 扬声器、
当前仓库外 GPT-SoVITS 权重、参考音频、Faster Whisper `large-v3-turbo` 和
CUDA GPU。

```text
voice=若叶睦
sourceBytes=382764
constraints=[{"audio":true}]
sampleRate=48000
channels=1
recording=audio/webm;codecs=opus
recordedBytes=117047
recordedMs=7239
sourcePlaybackMs=6353
decodedRms=0.0374
maxWindowRms=0.1065
activeWindows=44
transcript=こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。
ttsPid=32588 exited
sttPid=33836 exited
elapsedMs=49345
```

脚本实际断言：

- `getUserMedia` 只请求一次、无拒绝，约束为 `{ audio: true }`，返回 1 条
  48 kHz 单声道实时音轨。
- `MediaRecorder` 原生生成 `audio/webm;codecs=opus` 非空分片，录音不早于
  `pointerup` 停止；解码后的编码音频不是静音。
- `pointerup` 后录音停止、轨道被显式停止，转录结果通过 IPC 到达并写入聊天
  输入框；没有直接调用 WAV IPC，也没有访问 mock LLM。
- 转录包含锚词 `こんにちは`；本次恰好得到完整固定句，但脚本不把单次完整结果
  当逐字准确率保证。
- 停用 TTS 后自有 TTS PID 退出；关闭 Electron 后自有 STT PID 退出；临时
  userData 已删除。

同一脚本回归原有直接 WAV IPC 模式：

```powershell
npm run smoke:voice -- --voice 若叶睦
```

结果为 `bytes=359724`、合法 `RIFF/WAVE`、完整固定句转录，TTS PID `8184`
与 STT PID `35208` 均在对应停用/退出后消失。

## 诊断记录

- 首次让 Electron 自己的 `<audio>` 播放 TTS 时，应用仍能通过真实
  `getUserMedia` 拿到 48 kHz 麦克风并录出 227 KB Opus，但活跃窗口只有 14 个、
  最大 100 ms RMS 约 0.045，Whisper 最终空文本。保持生产参数不变、改用独立
  系统进程播放同一 GPT-SoVITS 输出后，活跃窗口升到 28 至 44、最大 100 ms
  RMS 约 0.106 至 0.120，并得到包含锚词的真实转录。这符合 Chromium 回声消除
  把应用自身回放当作远端参考的行为；测试没有为通过而关闭产品 DSP。
- 在录音开始后再拉起外部播放器，会使页面收到 `blur`/`pointerleave`，按现有
  产品保护提前停止录音。脚本改为在按下麦克风前先启动播放器并等待其就绪，
  按下后才发送播放信号。
- CDP 虚拟指针曾自动产生 `pointerleave`。最终脚本只把 CDP 用于移开虚拟指针，
  用页面 `PointerEvent` 驱动同一按钮处理逻辑；这明确不是真实物理按键验收。

## 边界

- 声源是真实 GPT-SoVITS 合成并经过实际扬声器/房间/麦克风的声学回放，不是
  真人说话，也不是直接复制参考音频。
- 本次只验收一台机器的默认输入/输出设备、一个音色和单次连续输入；未覆盖
  多设备选择、拔插、极低/高音量、距离、强噪声、多人声、长时连续对话、显存/
  内存增长、主观音质或逐字准确率。
- 页面事件由脚本合成，不能替代真实物理右键、按住麦克风按钮、拖动、缩放和
  透明窗口鼠标穿透验收。
- 没有重置 Windows 麦克风隐私开关或触发首次授权/拒绝弹窗；证据只覆盖系统
  已允许该应用时 Electron 权限处理器、实际设备采集与后续链路。
- 该命令依赖本机 Windows 音频设备、GPT-SoVITS/Faster Whisper 运行时、模型
  权重、参考音频和 GPU，不加入默认 `npm run check` 或 CI。
