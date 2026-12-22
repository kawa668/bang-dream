# 若叶睦 AI 桌面 Live2D

Windows 桌面 Live2D 角色应用，集成多角色聊天、GPT-SoVITS 语音合成、Faster Whisper 语音识别、表情联动和 OBS 直播输出。

## 功能

- 26 套 Live2D 模型：若叶睦 4 套、千早爱音 17 套、丰川祥子 5 套。
- 五个全局角色人设：若叶睦、千早爱音、白祥、黑祥、墨提斯。
- OpenAI 兼容接口聊天，支持流式回复、历史记录和会话内记忆。
- GPT-SoVITS v2Pro 语音合成，支持五套音色。
- Faster Whisper 语音输入，可选择时自动开启连续语音对话。
- 根据回复内容自动切换 Live2D 表情。
- 透明、置顶、鼠标穿透的 Live2D 输出窗口，适合 OBS 窗口捕获。
- 模型右键控制面板，集成聊天、语音、AI 设置、人物和动作切换，支持拖动和缩放。

## 环境要求

- Windows 10/11。
- Node.js LTS 和 npm。
- 可选：本地 GPT-SoVITS v2Pro 安装，用于语音合成和语音识别运行时。

Node 依赖安装在仓库的 `node_modules` 中。仓库不包含 GPT-SoVITS 权重、Whisper 模型、参考音频或 API Key。

## 快速启动

双击 `start-live2d.bat`。脚本会：

1. 检查 Node.js/npm。
2. 缺少 `node_modules` 时执行 `npm install`。
3. 缺少模型清单时执行 `npm run prepare:models`。
4. 通过 `npm run dev` 启动应用。

也可以手动启动：

```powershell
npm install
npm run dev
```

只有在替换或重新生成 Live2D 模型资源时，才需要执行：

```powershell
npm run prepare:models
```

该脚本默认从 `D:\codex\模型下载\live2d` 读取源模型，可通过 `LIVE2D_SOURCE_ROOT` 修改。

## 测试与构建

```powershell
npm run check
```

`npm run check` 会依次执行 TypeScript 类型检查、模型引用完整性检查、Python
脚本语法检查、全部 Vitest 测试、Electron 生产构建和 renderer 构建产物隐私
检查。构建完成后可单独运行：

```powershell
npm run check:bundle
npm run smoke:electron
npm run smoke:models
npm run smoke:models:full
npm run fault:electron
npm run smoke:voice -- --voice 若叶睦
npm run smoke:microphone -- --voice 若叶睦
```

`check:bundle` 扫描生产构建的 `out/renderer/index.html`、JS 和 CSS，确认
角色私有 persona 文本没有进入 renderer bundle，并核对严格生产 CSP。
`smoke:electron` 在系统临时目录创建隔离 `--user-data-dir`，启动生产构建并通过 CDP
检查 renderer、preload/IPC、模型清单、Pixi/WebGL 和当前模型状态，随后关闭
并清理临时目录。`fault:electron` 进一步注入配置与关系 schema 损坏恢复、
聊天跨重启上下文隔离、模型请求失败同族回退、跨文件角色错配启动、慢 SSE 取消、
真实原子写屏障成功/失败、旧 STT 代际、外部语音服务存活、真实 Python 解释器
受控提前退出、启动挂起后禁用/超时时的 PID 退出，以及运行中服务忽略退出命令
后的强制终止；同时覆盖 TTS 禁用后立即重新启用的启停交错和托管服务崩溃后的
语音端口复用。它不替代真实物理输入、OBS，也不代表实际 GPT-SoVITS/Faster
Whisper 依赖、权重或 GPU 环境已验收。

`smoke:models` 在同一个仓库外临时 `--user-data-dir` 的生产 Electron 中逐套
点击 26 个模型按钮，核对唯一当前 `Live2DModel`、有效包围盒、运行时 motions/
expressions 数量与各自 `model.json` 一致；再解码透明页面截图，要求彩色的
非透明角色像素处于合理范围，并逐套点击首条动作确认状态更新。该命令是可选的
可见桌面 WebGL 验收，不加入默认 `check` 或 CI。`smoke:models:full` 进一步
逐条启动全部 motion 规格、应用全部 expression，并检查每一项后的裁剪可见
采样帧；它不证明每条动作完整时长、完整转场逐帧质量、主观画质，也不替代
物理输入、OBS 输出或长时间稳定性验收。详细结果见
`docs/acceptance/2026-12-20-model-visual-smoke.md` 与
`docs/acceptance/2026-12-20-full-model-visual-smoke.md`。

`smoke:voice` 需要本机 GPT-SoVITS 运行时、五套权重、训练参考音频和 GPU。
它用隔离目录和本机 mock LLM 启动真实生产 Electron，将 GPT-SoVITS 合成并
播放的 WAV 经 renderer IPC 交给 Faster Whisper 转录，随后确认 TTS/STT
托管进程退出。2026-12-20 已用同一固定句逐套通过五个音色；它不等同于真实
麦克风录音、权限和噪声环境验收，也不加入默认 `check` 或 CI。

`smoke:microphone` 还要求本机 Windows 默认扬声器和麦克风。它由独立系统播放器
输出真实 GPT-SoVITS 固定句，生产 Electron 通过页面合成事件触发现有麦克风
按钮，实际执行 `getUserMedia({ audio: true })`、`MediaRecorder` Opus、IPC
和 Faster Whisper，并确认轨道与托管 PID 释放。2026-12-20 已在默认设备上
通过一次；页面合成输入不等同于真实物理按键，合成声源也不替代真人、噪声/
多设备或长时间稳定性验收，不加入默认 `check` 或 CI。

2026-12-20 还以一次性隔离 PowerShell/Win32 脚本完成系统级指针验收：在仓库外
临时 `--user-data-dir` 的生产 Electron 中，`SetCursorPos`/`mouse_event` 经
Windows 命中测试完成模型右键开面板、标题栏拖动、右下角缩放、关闭和穿透恢复；
拖动/缩放期间光标位于面板外仍保持拦截，输出窗口矩形始终 `0,0,1708,1020`，
后台原生 WinForms 探针实际收到一次 click-through 点击。CDP 仅用于读取状态，
该证据不是人类手持硬件鼠标或触控验收；详见
`docs/acceptance/2026-12-20-system-pointer-input.md`。

生产构建输出到 `out/`，该目录可随时重新生成，是应用运行资源目录，不是 Windows
安装包。当前项目没有自动更新和正式 Windows 安装器。

如果全局 `npx` 或 `npm` 启动异常，可以直接使用项目内命令：

```powershell
.\node_modules\.bin\vitest.cmd run
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\electron-vite.cmd build
```

## 配置

运行配置保存在：

```text
%APPDATA%\live2d-mutsumi-streaming\config.json
```

聊天历史保存在同目录的 `memory.json`，文件带有版本和 `characterId` 所有权；
与当前角色错配的历史会被隔离备份而不会挂载。角色关系记忆保存在
`relationships.json`。API Key 使用系统安全存储加密，不会以明文写入配置；
密钥与保存时的 LLM endpoint origin 绑定。仅修改同 origin 下的路径会保留
密钥；更换为其他 origin 时需要重新输入，旧密钥不会被转发到新地址。
当前角色、Live2D 模型偏好和音色也由 `config.json` 保存；旧版
`control-panel.model` 本地键会在启动时清理，不再作为偏好来源。

右键 Live2D 模型打开控制面板，可以拖动标题栏调整位置，并通过右下角手柄调整大小。面板可以配置：

- LLM 地址、模型、温度、超时和最大历史条数。
- 当前 Live2D 角色/服装、五套音色、语音回复和连续语音对话开关。

TTS/STT 服务地址、GPT-SoVITS 安装目录、参考音频目录、Whisper 模型和超时目前不在
控制面板中编辑，需要通过 `config.json` 修改。常用字段包括：

- `voice.ttsEndpoint`、`voice.sttEndpoint`
- `voice.gptSovitsDir`、`voice.trainingAudioDir`
- `voice.whisperModel`、`voice.sttPrecision`
- `voice.sttTimeoutMs`、`voice.sttTranscriptionTimeoutMs`、`voice.startupTimeoutMs`

## 语音服务

### GPT-SoVITS

默认 TTS 地址为 `http://127.0.0.1:9880`。服务未运行时，应用会尝试通过配置的 `voice.gptSovitsDir` 自动启动。

语音合成需要：

- `GPT_weights_v2Pro\*.ckpt`
- `SoVITS_weights_v2Pro\*.pth`
- `voice.trainingAudioDir` 下对应的参考音频

当前默认参考音频目录：

```text
D:\GPT-SOVITS\训练音频
```

音色和参考文本定义在 `src/main/voice/voiceCatalog.ts`。

### Faster Whisper

默认 STT 地址为 `http://127.0.0.1:9881`。服务未运行时，应用会使用 GPT-SoVITS 自带 Python 启动 `scripts/asr_api.py`。

默认模型目录：

```text
<gptSovitsDir>\tools\asr\models\faster-whisper-large-v3-turbo
```

完整的 `large-v3-turbo` 模型必须包含 `model.bin`。首次启动可能需要加载数秒到十几秒。

## 角色与提示词

五个角色的结构化 persona、行为边界和默认音色定义在：

```text
src/shared/characterPersonas.ts
src/shared/characterTypes.ts
```

最终 System Prompt 由 `src/shared/characterPrompt.ts` 在每次请求时组装；
当前没有单独的 `systemPrompt` 字符串字段。角色显示名、默认音色和模型家族
映射的适配导出在 `src/shared/characterProfiles.ts`；renderer 只导入轻量的
`src/shared/characterFamilies.ts` 做模型分组和图标映射。修改语音参考文本时编辑
`src/main/voice/voiceCatalog.ts` 中的 `promptText`。静态 persona、动态关系
事实和最终组装提示词只在主进程提示词链路使用，不会进入 renderer bundle；
`npm run check:bundle` 会检查构建产物以防共享依赖重新带入私有文本。

## 热键

- `F1`：若叶睦便装
- `F2`：若叶睦活动剧情装
- `F3`：千早爱音常服
- `F4`：千早爱音生日 2024

输出窗口聚焦时也可以使用数字键 `1-4` 切换。

## OBS

1. 新建“窗口捕获”。
2. 选择“若叶睦 Live2D”输出窗口。
3. 开启透明通道。
4. 如需给直播伴侣使用，再开启 OBS Virtual Camera。

## 项目结构

```text
src/main/       Electron 主进程、聊天、配置、TTS、STT、记忆
src/preload/    IPC 桥接
src/renderer/   Live2D 输出窗口和模型右键控制面板
src/shared/     角色、音色、模型、表情和共享类型
scripts/        Live2D 模型整理和 ASR API
tests/          Vitest 测试
docs/           设计和实施记录
resources/      应用图标
```

## 交接文档

- `AGENTS.md`：长期目标、架构原则和开发规则。
- `HANDOFF.md`：当前状态、已验证内容、遗留问题和下一步。
- `docs/architecture.md`：当前真实架构和数据流。
- `docs/decisions.md`：关键决策和历史取舍。
- `docs/feature-status.md`：功能实现和验证状态。
- `docs/troubleshooting.md`：已知问题和排障记录。

`docs/superpowers/` 中的内容主要是历史设计和实施记录，不代表当前实现状态。

## 常见问题

### TTS 提示参考音频不存在

检查 `voice.trainingAudioDir`，并确认对应角色的目录和参考文件实际存在。路径错误会在启动音色前直接显示完整缺失路径。

### 语音识别一直停在“正在启动”

检查 `model.bin` 和其他 Whisper 模型文件是否完整。应用现在会在 Python 子进程退出时立即显示错误，不再等待完整超时。

### F1-F4 注册失败

其他程序可能占用了快捷键。关闭冲突程序后重启应用；右键模型打开控制面板后
也可在“角色”页切换模型，当前没有独立控制台窗口。

### 输出窗口不响应鼠标

窗口默认点击穿透；鼠标移动到模型区域后会自动恢复交互，离开时重新穿透。
