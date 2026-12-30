# 2026-12-22 真实语音多轮 soak

命令：

```powershell
npm run smoke:voice:soak -- --voice 若叶睦
```

该命令实际展开为：

```text
tsx scripts/voice-smoke-electron.ts --rounds 12 --sample-interval-ms 2000 --voice 若叶睦
```

结果：

```text
Electron real voice soak passed: voice=若叶睦, rounds=12, transcriptChecks=12/12,
lastBytes=428844, wav=RIFF/WAVE,
lastTranscript=こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。,
memorySamples=36, firstWorkingSetMiB=4556.1, peakWorkingSetMiB=4604.4,
firstPrivateMiB=11154.1, lastPrivateMiB=11250.1, peakPrivateMiB=11658.7,
deltaPrivateMiB=95.9, peakGpuComputeMiB=n/a,
ttsPid=30184 exited, sttPid=28356 exited, elapsedMs=147884
```

验证边界：

- 同一隔离生产 Electron 会话内连续完成 12 轮 mock LLM、真实 GPT-SoVITS
  合成与播放、renderer WAV IPC 回送、真实 Faster Whisper 转写和聊天完成；
  每轮使用独立请求 ID，并均断言转录包含锚词 `こんにちは`。
- 第 1 轮完成后开始每 2 秒采样 Electron 根进程及其直接子进程、托管 TTS 和
  STT 进程。`WorkingSet` 为受控进程工作集之和，可能包含共享页；本轮不是
  内存泄漏判定，也不建立增长阈值或长时间稳定性结论。
- `nvidia-smi --query-compute-apps` 没有再给出可映射到受控 PID 的记录，因此
  GPU 计算显存报告为 `n/a`。这不等于应用未使用 GPU，也不形成显存稳定性
  结论。
- 该验收只覆盖单音色、固定合成语音、mock LLM 和约 148 秒的 12 轮运行；
  不覆盖真实 LLM、真人语音、多设备/噪声/距离、逐字准确率、主观音质、长时间
  显存/内存稳定性、物理按键或麦克风输入。
- TTS 停用后 PID `30184` 退出，Electron 关闭后 STT PID `28356` 退出；命令
  沿用仓库外临时 `--user-data-dir` 和清理逻辑。

## 30 轮扩展复验

使用同一构建和隔离 Electron，追加参数将默认 12 轮扩展为 30 轮：

```powershell
npm run smoke:voice:soak -- --voice 若叶睦 --rounds 30 `
  --sample-interval-ms 2000 --timeout-ms 900000
```

结果：

```text
Electron real voice soak passed: voice=若叶睦, rounds=30,
transcriptChecks=30/30, lastBytes=369964, wav=RIFF/WAVE,
lastTranscript=こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。,
memorySamples=96, firstWorkingSetMiB=4548.4, peakWorkingSetMiB=4604.6,
firstPrivateMiB=11162.5, lastPrivateMiB=11272.8, peakPrivateMiB=11681.7,
deltaPrivateMiB=110.2, peakGpuComputeMiB=n/a,
ttsPid=2192 exited, sttPid=6596 exited, elapsedMs=358996
```

这轮运行在同一会话中顺序完成 30/30 轮真实 GPT-SoVITS→播放→WAV IPC→
Faster Whisper 转写，耗时约 359 秒。工作集峰值较首值增加 `56.2 MiB`，
私有内存差值 `+110.2 MiB`，托管 TTS/STT PID 均退出；GPU 计算显存仍因
`nvidia-smi` 无法映射到受控 PID 而报告 `n/a`。采样只记录首值、末值和峰值，
没有做回归斜率、稳态判定或泄漏阈值检查；这仍是 30 轮、单音色、固定合成句、
mock LLM 的中短时复验，不等于数小时稳定性、内存泄漏或 GPU 显存稳定性验收。

脚本改动后的默认单轮兼容性回归：

```text
Electron real voice smoke passed: voice=若叶睦, bytes=380204, wav=RIFF/WAVE,
transcript=こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。,
ttsPid=13592 exited, sttPid=20920 exited, elapsedMs=52708
```

当时同一工作区最终 `npm run check` 通过：49 个测试文件、359/359 项测试，26 套
模型 3334 个引用、Python 语法、生产构建以及 renderer bundle 隐私和严格 CSP
门禁全部通过；构建仍只有既有的 `vendor/live2d.min.js` classic-script warning。

## 2026-12-30 合并最新 main 后复验

PR #8 分支合并最新 `main`（含五场景人格 smoke）后，在重新生成的生产构建上
复验：

```text
Electron real voice soak passed: voice=若叶睦, rounds=12,
transcriptChecks=12/12, lastBytes=403244, wav=RIFF/WAVE,
lastTranscript=こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。,
memorySamples=34, firstWorkingSetMiB=4433.4, peakWorkingSetMiB=4472.4,
firstPrivateMiB=11069.0, lastPrivateMiB=11020.6, peakPrivateMiB=11479.3,
deltaPrivateMiB=-48.4, peakGpuComputeMiB=n/a,
ttsPid=37132 exited, sttPid=18516 exited, elapsedMs=196230
```

单轮默认入口回归：

```text
Electron real voice smoke passed: voice=若叶睦, bytes=426284, wav=RIFF/WAVE,
transcript=こんにちは。今日はとても良い天気ですね。一緒に練習しましょう。,
ttsPid=600 exited, sttPid=40344 exited, elapsedMs=46566
```

当前完整门禁 `npm run check` 通过：50 个测试文件、368/368 项测试，26 套模型
3334 个引用、Python 语法、生产构建以及 renderer bundle 隐私和严格 CSP 门禁
全部通过；构建仍只有既有 `vendor/live2d.min.js` classic-script warning。

本次默认 12 轮私有内存差值为 `-48.4 MiB`，只代表这一轮采样首末值变化，
不证明没有泄漏或长时间稳定；34 次采样仍未做趋势回归、稳态判定或泄漏阈值
分析，也仍限于单音色、固定合成句、mock LLM 的中短时运行。
