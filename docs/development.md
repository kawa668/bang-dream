# 开发与运行

## 环境

目标环境：Windows 10/11。

- Node.js 当前核验版本：`24.18.0`
- npm 当前核验版本：`11.16.0`
- 项目包版本：`0.1.0`
- Electron：`37.10.3`
- 依赖已安装在项目的 `node_modules/`

如果 PowerShell 的 `npm.ps1` 被环境策略阻断，直接使用：

```powershell
& 'C:\Program Files\nodejs\npm.cmd' <command>
```

## 安装和启动

首次安装：

```powershell
npm install
```

开发启动：

```powershell
npm run dev
```

也可以双击根目录的 `start-live2d.bat`。该脚本会检查 Node/npm、缺少
`node_modules` 时安装依赖、缺少模型清单时准备模型，然后执行 `npm run dev`。

## 构建

```powershell
npm run build
```

输出：

```text
out/main/index.js
out/preload/index.js
out/renderer/
```

`out/` 不是安装包，也不会生成更新器。应用图标在 `resources/`。

已知构建 warning：

```text
<script src="./vendor/live2d.min.js"> ... can't be bundled without type="module" attribute
```

这是当前 classic Live2D 运行时加载方式的既有现象，不代表构建失败。生产启动
和 OBS 捕获仍应做人工回归。

Windows 沙箱内构建可能无法删除 `out/renderer/assets`，出现 `EPERM`。这不是
TypeScript 或业务测试失败；应在受控的沙箱外重新执行完整 `npm run check`，
并记录命令和退出码。

## 测试

完整检查：

```powershell
npm run check
```

单独执行：

```powershell
npm run typecheck
npm run test
npm run test:watch
npm run build
```

当前测试覆盖方向：

- LLM URL、SSE、尾行、超时、取消、空配置提示。
- 聊天 busy、历史追加、requestId 隔离。
- 角色切换事务、generation 隔离、配置保存失败回滚。
- 配置迁移、数值校验、损坏文件备份、API Key 加密视图。
- 聊天历史和关系记忆的串行、原子写入。
- 五个深度人格、动态角色提示词、关系阶段阈值和事实过滤；关系备注仅保留一个
  有界标点子句，并拒绝常见凭据、健康/医疗事实和明显指令/角色冒充内容。
- 关系记忆只统计当前 generation 的成功非空回复；错误、空回复、取消、过期和
  重复 requestId 不提交。
- 关系记忆写入失败不改变聊天 complete、历史写入和 TTS 行为，只记录错误并
  投递状态提示；reporter 自身抛错会被隔离，后续提交仍能运行。
- 面板位置、尺寸、页签、拖动/缩放边界。
- 键盘数字键不干扰输入控件。
- 输出窗口导航、新窗口拒绝、崩溃恢复和关闭取消。
- 语音 Provider、TTS/STT 生命周期、音频队列和进程退出。
- 可信 renderer URL、媒体权限边界和鼠标穿透。

最近一次有效结果（2026-11-30，`e400e23`）：

```text
TypeScript: pass
Vitest: 44 files, 243/243 tests passed
electron-vite production build: pass
```

该完整门禁在受控环境通过；沙箱内的初次构建失败是 worktree/config 访问被
拒绝的执行环境问题，不是源码或测试失败。既有
`vendor/live2d.min.js` classic-script warning 仍然保留。当前执行环境未能进入
生产 renderer，不能把本轮当作生产 GUI 回归。

## 用户数据隔离

真实用户数据路径：

```text
C:\Users\34328\AppData\Roaming\live2d-mutsumi-streaming
```

禁止在排查、验收、截图或测试中读取、打印、覆盖该目录里的配置和历史。

只设置临时 `%APPDATA%` 不足以隔离 Electron 的 Chromium/userData 状态。必须
使用 Electron 的 `--user-data-dir`。

生产构建后可用直接 Electron 参数验证：

```powershell
.\node_modules\.bin\electron.cmd . `
  --user-data-dir="D:\AGENT\live\.manual-userdata"
```

首次测试前确认该路径是空的或明确属于测试。不要把 `.manual-userdata`、
`.acceptance`、`relationships.json` 或其中的日志/历史/关系记忆提交到 Git。

隔离 `userData` 中除 `config.json`、`memory.json` 外，还会保存：

```text
relationships.json
```

`relationships.json` 保存五个角色各自的轻量关系记忆。有效文件为
`version: 1` 和 `characters` 根对象；单条角色记录无效时只重置该角色，其他角色
保留。JSON 根结构损坏时，主进程会把它改名为
`relationships.json.corrupt-<timestamp>`，然后恢复空记录，并在 renderer-ready
后显示恢复状态。

清空聊天历史或切换角色时，不要手工删除或覆盖 `relationships.json` 来验证
聊天清空；关系记忆是独立持久化数据，预期继续保留。只有明确测试数据恢复时才
可以在隔离目录内构造损坏文件。

验证结束后应关闭应用，并确认：

- Electron 主进程已退出。
- GPT-SoVITS/Whisper Python 子进程已退出。
- 端口 `9880`、`9881` 没有残留监听。

## 模型资源

模型清单：

```text
src/renderer/public/models/manifest.json
```

当前 26 套：

- 若叶睦 4 套：`casual`、`event`、`school_summer`、`school_winter`。
- 千早爱音 17 套：`037_*`。
- 丰川祥子 5 套：`341_*`。

重新生成：

```powershell
npm run prepare:models
```

默认源目录：

```text
D:\codex\模型下载\live2d
```

可覆盖变量：

```powershell
$env:LIVE2D_SOURCE_ROOT = 'D:\path\to\live2d'
$env:LIVE2D_DEST_ROOT = 'src\renderer\public\models'
npm run prepare:models
```

模型准备脚本会：

1. 按 `338`、`037`、`341` 角色前缀收集服装目录。
2. 读取 `buildData.asset`。
3. 只注册实际存在的 `.moc`、贴图、物理、动作和表情文件。
4. 复制资源并生成 `model.json` 和 `manifest.json`。

大体积模型素材、训练音频和权重不属于本项目发布资源；发布前必须单独确认授权。

## GPT-SoVITS 和 Whisper

默认 TTS 服务：

```text
http://127.0.0.1:9880
```

默认 STT 服务：

```text
http://127.0.0.1:9881
```

GPT-SoVITS 目录默认值、训练音频目录、端点、Whisper 模型和超时字段保存在
`config.json`，目前不在右键面板中编辑。

语音目录至少应包含：

```text
<gptSovitsDir>\runtime\python.exe
<gptSovitsDir>\api_v2.py
<gptSovitsDir>\GPT_weights_v2Pro\*.ckpt
<gptSovitsDir>\SoVITS_weights_v2Pro\*.pth
<gptSovitsDir>\tools\asr\models\faster-whisper-large-v3-turbo\
```

参考音频目录和文件名由 `src/main/voice/voiceCatalog.ts` 定义。

## 配置和 API Key

LLM 配置可在右键面板的“AI”页签编辑：

- Base URL
- API Key
- 模型名
- Temperature
- 超时
- 历史消息数

API Key 使用 Electron `safeStorage` 加密后保存为 `apiKeyEncrypted`。renderer
只能看到是否已保存和解密错误，不接收明文。

本地无鉴权的 OpenAI 兼容服务可以留空 API Key；Base URL 和模型名是必填项。
Base URL 为空时聊天不会发起网络请求，而会显示配置提示。

TTS/STT 相关字段目前需要直接编辑测试用户的 `config.json`。修改前确认是隔离
测试目录，不要操作真实 `%APPDATA%` 配置。

## 已知工程边界

- 没有自动安装器、自动更新和发布签名。
- 已有 `.github/workflows/check.yml`，会在 Windows runner 上执行
  `npm ci`、类型检查、测试和构建；远程运行 `46358413513` 已首次通过。
- 没有完整 CSP。
- 没有 Git LFS 配置。
- 没有 Electron E2E 测试；当前真实窗口行为仍需人工验收。
- `ElectronAudioSink` 按 WAV 时长计算播放等待时间；非法 WAV 回退固定 30 秒。
