# 2026-12-20 真实 Electron 语音闭环验收

## 目标与环境

验证真实 GPT-SoVITS 五套权重、Faster Whisper `large-v3-turbo`、CUDA GPU：
依赖和 Electron preload/IPC、TTS 播放、STT 转录及托管进程退出链路。验收
不读取或修改真实 `%APPDATA%` 用户目录。

当时环境：

- Windows，Electron `37.10.3` 生产构建。
- GPU：NVIDIA GeForce RTX 5060 Laptop GPU，8151 MiB，驱动 `617.42`。
- GPT-SoVITS Python `3.9.13`，PyTorch `2.7.0+cu128`，CUDA 可用。
- GPT-SoVITS 五套 `.ckpt/.pth` 权重、五份参考音频和 Faster Whisper
  `large-v3-turbo` 模型文件均存在。
- 验收开始时默认语音端口无监听。

## 执行方式

本轮新增 `scripts/voice-smoke-electron.ts` 和命令：

```powershell
npm run smoke:voice -- --voice 若叶睦
```

脚本在系统临时目录创建 `live2d-voice-smoke-*` 隔离 `--user-data-dir`，从
默认配置克隆测试配置，并为 TTS、STT 和本地 mock LLM 分配独立本机端口。
运行链路：

1. 启动生产 Electron，等待 renderer、preload、IPC 和模型就绪。
2. renderer 通过 `window.api.setVoiceEnabled()` 启用并加载真实语音服务与权重。
3. mock LLM 返回固定日语句子，主进程真实触发 GPT-SoVITS 合成；生命周期状态
   依次进入 `synthesizing`、`playing`、`idle`。
4. renderer 收到 `voice:play` 的真实 WAV `Uint8Array`，确认 RIFF/WAVE 头后
   通过 `window.api.transcribeAudio()` 交回主进程和真实 Faster Whisper。
5. 等待真实转录结果，停用 TTS 并确认托管 TTS PID 退出；关闭 Electron 后
   确认托管 STT PID 退出并删除临时目录。

固定验收句为：

```text
こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。
```

脚本只断言归一化转录包含锚词 `こんにちは`，不宣称整句逐字识别。若 STT
已进入 `idle` 但超过 2 秒没有结果，脚本立即按“空转录”失败，不等待总超时。

## 五套音色结果

五套均使用同一脚本、生产构建和固定句逐套运行：

| 音色 | WAV 字节 | 真实 Whisper 转录 | TTS/STT PID 退出 | 脚本耗时 |
| --- | ---: | --- | --- | ---: |
| 若叶睦 | 398124 | こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。 | 是 / 是 | 44.1 秒 |
| 千早爱音 | 382764 | こんにちは。今日はとてもいい天気ですね。一緒に練習しましょう。 | 是 / 是 | 41.3 秒 |
| 白祥 | 323884 | こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。 | 是 / 是 | 39.7 秒 |
| 黑祥 | 293164 | こんにちは。今日はとても良い天気ですね。いっそ見練習しましょう。 | 是 / 是 | 45.4 秒 |
| 墨提斯 | 313644 | こんにちは! | 是 / 是 | 39.9 秒 |

五套均返回非空、合法 RIFF/WAVE，完成了真实语音播放状态迁移和 Faster
Whisper 非空转录。黑祥、墨提斯的尾部/整句识别不完整，说明该结果只能证明
真实语音链路可用，不能作为逐字转写准确率证据。

## 诊断与边界

- 最初使用短句 `おはようございます` 时，前四套通过，墨提斯 TTS 返回了
  非静音 WAV（1.42 秒、RMS 3741、峰值 22448），但 Whisper VAD 返回空文本。
  换用较长固定句后墨提斯稳定返回 `こんにちは!`；脚本随后加入空转录收敛。
- 本验收覆盖实际 GPT-SoVITS/Faster Whisper 依赖、五套 TTS 权重、真实 WAV
  合成与播放、真实 STT 模型推理、GPU、主进程托管进程退出和隔离清理。
- TTS 生成的 WAV 直接经 renderer `transcribeAudio` IPC 回送，没有经过真实
  麦克风 `getUserMedia`/`MediaRecorder`，因此不替代真实麦克风权限、设备
  选择、录音压缩、噪声环境和真人语音验收。
- 未做主观音质评分、长时间连续语音会话、显存/内存泄漏和并发压力测试。
- `smoke:voice` 依赖仓库外权重、训练参考音频和本地 GPU，不加入默认
  `npm run check` 或 CI。

同一阶段执行 `npm run check`：

```text
TypeScript typecheck: pass
models: 26 models, 3334 file references verified
Python syntax: pass
Vitest: 49 files, 358/358 tests passed
production build: pass
bundle/CSP: 3 files, 96 private persona strings absent; strict CSP present
```

构建仅保留既有 `vendor/live2d.min.js` classic-script warning。本轮改动仍未
提交 Git。
