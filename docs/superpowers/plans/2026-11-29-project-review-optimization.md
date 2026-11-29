# 项目审查问题优化实施计划

> **执行状态：** 本计划的任务已实施并完成验收，对应提交范围为 `a04aa3b..27947a0`。验收后补充完成“未配置 API 时返回可操作提示”的 P2 修复，最终校验为 TypeScript 通过、167 项测试全部通过、Electron 生产构建通过。以下步骤保留为本次实施的历史记录。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在不改变现有产品规则和用户操作习惯的前提下，优先修复会导致聊天历史丢失、角色状态错误、配置覆盖和服务卡死的问题，并完成低风险的历史代码清理。

**Architecture:** 采用渐进式修复，不重写现有 Electron 单窗口架构。先修复启动同步和输入快捷键，再建立串行、原子的 JSON 持久化与统一配置校验，随后将会话切换改为可回滚事务，最后处理请求级 UI 状态、语音生命周期、生产资源和安全边界。

**Tech Stack:** Electron 37、TypeScript 5、electron-vite、PixiJS 6、pixi-live2d-display、Vitest 3、Node.js `fs/promises`、Python FastAPI、Faster Whisper、GPT-SoVITS。

## Global Constraints

- 本计划只用于后续实施；执行前必须得到用户明确确认。
- 不新增联网账户、云同步或跨设备配置。
- 不改变“切换角色会清空聊天历史”的既有业务规则。
- 不实现面板跟随模型移动；面板仍按右键时的模型位置重新智能放置。
- API Key 不得以明文写入配置、日志或测试快照。
- 所有生产配置数值必须在主进程边界重新校验，不能只依赖 HTML `min`/`max`。
- 持久化写入不得直接覆盖唯一有效文件；必须先写同目录临时文件，再原子重命名。
- 每项改动必须先增加失败测试，再实现最小修复。
- 每项任务完成后运行对应测试和 TypeScript 检查，再提交一个可独立审查的 commit。

## 决策总览

| 审查项 | 决策 | 原因 |
| --- | --- | --- |
| 启动默认模型覆盖角色并清空历史 | 立即修改 | 高概率数据丢失，必须修复 |
| 输入框数字键触发模型切换 | 立即修改 | 普通输入即可触发，可能清空历史 |
| 记忆读改写竞态与非原子写入 | 立即修改 | 会丢消息或使旧记录复活 |
| 损坏记忆被当成空历史 | 立即修改 | 会静默覆盖原记录 |
| 会话切换失败后聊天失去事件 | 立即修改 | 核心聊天功能会进入僵尸状态 |
| 配置数值未校验 | 立即修改 | `maxHistory=0` 可清空上下文 |
| 语音配置多副本覆盖 | 立即修改 | 设置会回退或只在运行时生效 |
| 旧角色迁移回退错误 | 立即修改 | 升级用户会丢失当前角色 |
| 配置或 Key 解密失败阻止启动 | 修改 | 应允许进入设置页恢复 |
| 聊天忙碌时仍持久化用户消息 | 修改 | 会产生幽灵历史 |
| 保存 LLM 设置后运行时上下文丢失 | 修改 | UI 历史与模型上下文不一致 |
| STT 并发与无超时 | 修改 | 结果乱序或请求永久挂起 |
| 麦克风授权晚于 pointerup | 修改 | 可能持续录音 |
| TTS 子进程退出无法检测 | 修改 | 启动或退出可能挂起数分钟 |
| 生产构建图标绝对路径 | 修改 | 生产模式资源失效 |
| 媒体权限与导航未限制 | 修改 | 降低本地 IPC 和麦克风暴露面 |
| 配置多入口写入与无单实例锁 | 修改 | 配置覆盖和多进程竞争 |
| SSE 尾巴丢失 | 修改 | 改动小、风险低 |
| AudioPlayer 丢队列 Promise | 修改 | 改动小、可测试 |
| ElectronAudioSink 固定 30 秒超时 | 暂缓 | 当前回复通常较短，改成按时长计算需额外验证 |
| 模型快速切换最后完成者获胜 | 暂缓 | 需要取消框架，当前收益低于风险 |
| 模型清单重复读取 | 暂缓 | 本地 I/O 成本有限 |
| `OutfitId` 强类型化 | 暂缓 | 跨文件类型改造大，先增加运行时校验 |
| `main/index.ts` 大文件拆分 | 暂缓 | 整体拆分风险高，先抽小协调函数 |
| 状态/动作 IPC 回环 | 暂缓 | 维护性一般，但当前功能正确 |
| 渲染进程崩溃自动恢复 | 暂缓 | 需避免 reload 循环，先提供 fatal UI |
| Git LFS、安装包和 CI | 后续独立计划 | 与运行时正确性解耦 |
| 第三方模型素材授权 | 发布前人工核实 | 非代码缺陷 |
| `Live2DRenderer.destroy()` | 保留 | 后续窗口重建和测试清理会使用 |
| `Live2DRenderer.setParams()` | 确认无计划后删除 | 当前无调用 |
| `TTSManager.setModel()` | 删除 | 已被 `trackModel()` 和角色切换取代 |
| `getSttState` IPC | 删除 | 当前无生产调用 |
| 旧设计文档 | 保留并标记已被替代 | 是有价值的历史记录 |

## 优先级、影响与风险矩阵

下表把“是否值得改”与用户功能、风险和验证绑定起来。P0 先在独立分支或独立提交中处理；
每个任务都不得顺带改变现有右键面板交互和角色业务规则。

| 任务 | 优先级 | 影响功能/模块 | 预期收益 | 主要风险 | 必测项 |
| --- | --- | --- | --- | --- | --- |
| 1. 启动模型与角色同步 | P0 | 启动、模型选择、角色切换、聊天历史、preload IPC | 不再用默认 `casual` 覆盖非若叶睦角色并清空历史 | 启动报告顺序错误、旧偏好迁移错误 | 首次启动、重启、旧配置、角色历史保留 |
| 2. 输入控件不触发模型快捷键 | P0 | 聊天输入框、键盘快捷键、模型切换 | 普通数字输入不会意外切模型或清空历史 | 拦截范围过大导致快捷键失效 | 输入框内 `1-4`、输入框外快捷键、IME |
| 3. 串行、原子 JSON 持久化 | P0 | `JSONMemoryStore`、`ConfigService`、文件错误处理 | 并发写入不丢消息，崩溃时不覆盖唯一文件 | 临时文件残留、队列异常传播、rename 失败 | 并发 append、损坏文件、写入失败、恢复 |
| 4. 配置校验、迁移和密钥恢复 | P0 | 配置加载、数值边界、旧角色迁移、API Key | 非法数值不生效，旧用户角色和 Key 不丢失 | 严格校验拒绝历史合法配置、迁移重复写 | `maxHistory=0`、负数/NaN、旧角色、解密失败 |
| 5. 会话变更事务化 | P0 | 角色切换、LLM 设置、语音、会话和事件 generation | 切换失败仍可聊天，设置更新不丢上下文 | 清空成功但持久化失败、旧请求迟到事件 | 清空失败、持久化失败、设置更新、旧事件 |
| 6. requestId 聊天隔离与已接受消息保存 | P1 | ChatManager、ChatPanel、preload/global、memory | 忙碌错误不污染当前气泡，幽灵消息不落盘 | IPC 事件字段变更导致旧监听器失效 | 并发 busy、迟到事件、历史加载竞态 |
| 7. 语音配置状态同步 | P1 | TTS、ChatSessionController、模型切换、设置 | 模型切换不再覆盖语音开关，UI 与持久化一致 | 多个异步写入互相覆盖 | 连续开关、模型切换、重启恢复 |
| 8. STT 串行化与录音生命周期 | P1 | 麦克风、录音、STT、配置 | 不并发转写，超时可取消，授权晚到不会继续录音 | Abort 与服务启动互相影响、指针状态遗漏 | 并发请求、超时、按住后立即释放、窗口失焦 |
| 9. TTS 进程探测、I/O 超时和退出 | P1 | GPT-SoVITS 子进程、语音播放 | 子进程提前退出快速报错，退出流程有上限 | 平台进程退出信号不一致、取消被误报 | 启动退出、请求超时、退出超时 |
| 10. 生产资源路径与 fatal UI | P1 | 构建资源、图标、启动失败 | 打包后图标可加载，启动失败有可见提示 | Electron 路径解析、开发/生产分支差异 | `electron-vite build` 后启动、图标、异常提示 |
| 11. 导航、媒体权限与单实例锁 | P1 | 窗口导航、权限、IPC、第二实例 | 非可信页面不能申请麦克风，不能重复启动服务 | 合法开发 URL 被拦截、过宽权限判断 | 精确 file URL、开发 URL、远程导航、双实例 |
| 12. SSE 尾部解析 | P2 | LLM 流式回复 | 末条事件不因缺少换行丢失 | 解析逻辑误处理 keep-alive | 无尾换行、跨 chunk、`[DONE]` |
| 13. AudioPlayer Promise 生命周期 | P2 | 语音队列、停止播放、错误传播 | `stopAll()` 后队列全部 settle，避免挂起 | 当前播放 reject 后产生未处理拒绝 | 队列停止、当前播放停止、重复停止 |
| 14. 死代码和重复模型映射清理 | P2 | 语音、模型映射、preload、渲染层 | 降低维护成本和新旧实现并存风险 | 误删仍有动态引用的路径 | 全仓引用检查、完整测试、手动模型切换 |
| 15. 文档和工程检查 | P2 | README、设计文档、npm 脚本、CSS | 文档与当前行为一致，验证命令可重复执行 | 脚本改动影响开发习惯 | `npm run check`、完整构建、面板回归 |

---

### Task 1: 修复启动模型与角色同步

**Files:**
- Create: `src/renderer/src/modelPreference.ts`
- Create: `src/main/chat/modelChangeRouter.ts`
- Modify: `src/renderer/src/modelManager.ts`
- Modify: `src/renderer/src/main.ts`
- Modify: `src/preload/api.ts`
- Modify: `src/renderer/src/global.d.ts`
- Modify: `src/main/index.ts`
- Test: `tests/renderer/modelPreference.test.ts`
- Test: `tests/renderer/modelManager.test.ts`
- Test: `tests/chat/modelChangeRouter.test.ts`

**Interfaces:**
- Produces: `loadModelPreference(storage?): OutfitId | null`
- Produces: `saveModelPreference(storage, id): void`
- Produces: `handleModelReport(payload, controller, voice): Promise<boolean>`
- Changes: `ModelManager.init(preferredId?: OutfitId | null): Promise<void>`
- Changes: `window.api.reportModel(id: OutfitId, initial?: boolean): void`

- [ ] **Step 1: 写启动模型偏好失败测试**

```ts
// tests/renderer/modelPreference.test.ts
import { describe, expect, it } from 'vitest'
import {
  loadModelPreference,
  saveModelPreference,
  MODEL_PREFERENCE_KEY
} from '../../src/renderer/src/modelPreference'

describe('modelPreference', () => {
  it('loads a saved model id', () => {
    const storage = {
      getItem: (key: string) => key === MODEL_PREFERENCE_KEY ? '037_casual-2023' : null,
      setItem: () => {}
    }
    expect(loadModelPreference(storage)).toBe('037_casual-2023')
  })

  it('returns null for malformed storage', () => {
    const storage = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => {}
    }
    expect(loadModelPreference(storage)).toBeNull()
  })

  it('saves the selected model', () => {
    let saved = ''
    saveModelPreference({
      getItem: () => null,
      setItem: (_key, value) => { saved = value }
    }, 'casual')
    expect(saved).toBe('casual')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/renderer/modelPreference.test.ts`

Expected: FAIL because `modelPreference.ts` does not exist.

- [ ] **Step 3: 实现模型偏好存储**

```ts
// src/renderer/src/modelPreference.ts
import type { OutfitId } from '../../shared/types'

export const MODEL_PREFERENCE_KEY = 'control-panel.model'

interface ModelStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function loadModelPreference(
  storage: ModelStorage | null = safeLocalStorage()
): OutfitId | null {
  if (!storage) return null
  try {
    const value = storage.getItem(MODEL_PREFERENCE_KEY)?.trim()
    return value || null
  } catch {
    return null
  }
}

export function saveModelPreference(
  storage: ModelStorage | null,
  id: OutfitId
): void {
  if (!storage) return
  try {
    storage.setItem(MODEL_PREFERENCE_KEY, id)
  } catch {
    return
  }
}

function safeLocalStorage(): ModelStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
```

- [ ] **Step 4: 写初始模型选择测试**

```ts
// tests/renderer/modelManager.test.ts
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ModelManager } from '../../src/renderer/src/modelManager'
import type { ModelDescriptor } from '../../src/shared/types'

const manifest: ModelDescriptor[] = [
  { id: 'casual', displayName: '若叶睦·便装', modelJsonUrl: 'models/casual/model.json' },
  { id: '037_casual-2023', displayName: '千早爱音·常服', modelJsonUrl: 'models/037/model.json' }
]

describe('ModelManager', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(
      JSON.stringify(manifest),
      { headers: { 'Content-Type': 'application/json' } }
    )))
  })

  it('loads the saved model when it exists in the manifest', async () => {
    const load = vi.fn().mockResolvedValue(undefined)
    const manager = new ModelManager({ load } as never)
    await manager.init('037_casual-2023')
    expect(load).toHaveBeenCalledWith('models/037/model.json')
    expect(manager.getCurrent()).toBe('037_casual-2023')
  })

  it('falls back to casual for an unknown saved model', async () => {
    const load = vi.fn().mockResolvedValue(undefined)
    const manager = new ModelManager({ load } as never)
    await manager.init('missing')
    expect(load).toHaveBeenCalledWith('models/casual/model.json')
  })
})
```

- [ ] **Step 5: 实现可恢复的初始模型加载**

```ts
async init(preferredId: OutfitId | null = null): Promise<void> {
  const models = await fetchModelManifest()
  for (const model of models) this.descriptors.set(model.id, model)
  const initial = preferredId && this.descriptors.has(preferredId)
    ? preferredId
    : 'casual'
  await this.switchModel(initial)
}
```

- [ ] **Step 6: 写模型上报路由测试**

```ts
// tests/chat/modelChangeRouter.test.ts
import { describe, expect, it, vi } from 'vitest'
import { handleModelReport } from '../../src/main/chat/modelChangeRouter'

describe('handleModelReport', () => {
  it('does not switch character for the initial model report', async () => {
    const switchToModel = vi.fn()
    const trackModel = vi.fn()
    await handleModelReport(
      { id: 'casual', initial: true },
      { switchToModel } as never,
      { trackModel } as never
    )
    expect(switchToModel).not.toHaveBeenCalled()
    expect(trackModel).toHaveBeenCalledWith('casual')
  })

  it('switches character for a user model report', async () => {
    const switchToModel = vi.fn().mockResolvedValue(true)
    const trackModel = vi.fn()
    await handleModelReport(
      { id: '037_casual-2023', initial: false },
      { switchToModel } as never,
      { trackModel } as never
    )
    expect(switchToModel).toHaveBeenCalledWith(
      '037_casual-2023',
      expect.stringMatching(/^model-change-/)
    )
    expect(trackModel).toHaveBeenCalledWith('037_casual-2023')
  })
})
```

- [ ] **Step 7: 实现模型上报路由并接入主进程**

```ts
// src/main/chat/modelChangeRouter.ts
import type { ChatSessionController } from './chatSessionController'
import type { OutfitId } from '../../shared/types'
import { createRequestId } from '../../shared/requestId'

interface VoiceModelTracker {
  trackModel(id: OutfitId): void
}

export async function handleModelReport(
  payload: { id: OutfitId; initial?: boolean },
  controller: Pick<ChatSessionController, 'switchToModel'>,
  voice: VoiceModelTracker
): Promise<boolean> {
  if (payload.initial) {
    voice.trackModel(payload.id)
    return true
  }
  const switched = await controller.switchToModel(
    payload.id,
    createRequestId('model-change')
  )
  if (switched) voice.trackModel(payload.id)
  return switched
}
```

- [ ] **Step 8: 接入渲染层和 preload**

```ts
// src/renderer/src/main.ts
await modelManager.init(loadModelPreference())
```

```ts
// src/preload/api.ts
reportModel: (id: OutfitId, initial = false): void => {
  ipcRenderer.send('model:changed', { id, initial })
},
```

```ts
// src/renderer/src/main.ts
const initialModel = modelManager.getCurrent() ?? 'casual'
saveModelPreference(getPanelSizeStorage(), initialModel)
window.api.reportModel(initialModel, true)
```

在 `switchModel()` 成功分支保存偏好：

```ts
await modelManager.switchModel(id)
saveModelPreference(getPanelSizeStorage(), id)
window.api.reportModel(id, false)
```

在主进程 `model:changed` 中调用 `handleModelReport()`，`initial` 上报只跟踪模型，不切换角色。

- [ ] **Step 9: 运行测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/renderer/modelPreference.test.ts tests/renderer/modelManager.test.ts tests/chat/modelChangeRouter.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

Expected: 所有测试和类型检查通过。

- [ ] **Step 10: 提交**

```powershell
git add src/renderer/src src/main/chat src/main/index.ts src/preload/api.ts tests/renderer tests/chat
git commit -m "fix: preserve persona during startup model hydration"
```

---

### Task 2: 阻止输入控件触发数字模型快捷键

**Files:**
- Create: `src/renderer/src/keyboardShortcuts.ts`
- Modify: `src/renderer/src/main.ts`
- Test: `tests/renderer/keyboardShortcuts.test.ts`

**Interfaces:**
- Produces: `modelShortcutIndex(key: string, target: ShortcutTarget | null): number | null`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest'
import { modelShortcutIndex } from '../../src/renderer/src/keyboardShortcuts'

describe('modelShortcutIndex', () => {
  it('maps digits outside editable controls', () => {
    expect(modelShortcutIndex('1', { tagName: 'CANVAS' })).toBe(0)
    expect(modelShortcutIndex('4', null)).toBe(3)
  })

  it('ignores digits in editable controls', () => {
    expect(modelShortcutIndex('1', { tagName: 'INPUT' })).toBeNull()
    expect(modelShortcutIndex('2', { tagName: 'TEXTAREA' })).toBeNull()
    expect(modelShortcutIndex('3', { tagName: 'SELECT' })).toBeNull()
    expect(modelShortcutIndex('4', { tagName: 'DIV', isContentEditable: true })).toBeNull()
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/renderer/keyboardShortcuts.test.ts`

Expected: FAIL because `keyboardShortcuts.ts` does not exist.

- [ ] **Step 3: 实现纯函数**

```ts
export interface ShortcutTarget {
  tagName?: string
  isContentEditable?: boolean
}

const EDITABLE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])

export function modelShortcutIndex(
  key: string,
  target: ShortcutTarget | null
): number | null {
  if (target && (target.isContentEditable || EDITABLE_TAGS.has(target.tagName ?? ''))) {
    return null
  }
  const index = ['1', '2', '3', '4'].indexOf(key)
  return index >= 0 ? index : null
}
```

- [ ] **Step 4: 接入键盘处理**

```ts
window.addEventListener('keydown', (event) => {
  const index = modelShortcutIndex(event.key, event.target as HTMLElement | null)
  if (index === null) return
  switchModel(localShortcutIds[index])
})
```

- [ ] **Step 5: 验证并提交**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/renderer/keyboardShortcuts.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
git add src/renderer/src/main.ts src/renderer/src/keyboardShortcuts.ts tests/renderer/keyboardShortcuts.test.ts
git commit -m "fix: ignore model shortcuts in editable controls"
```

---

### Task 3: 建立串行、原子的 JSON 持久化

**Files:**
- Create: `src/main/storage/serialJsonFile.ts`
- Modify: `src/main/config.ts`
- Modify: `src/main/memory/memoryStore.ts`
- Modify: `src/main/index.ts`
- Test: `tests/main/storage/serialJsonFile.test.ts`
- Modify: `tests/chat/configService.test.ts`
- Modify: `tests/main/memory/memoryStore.test.ts`

**Interfaces:**
- Produces: `SerialTaskQueue.run<T>(task: () => Promise<T>): Promise<T>`
- Produces: `writeJsonAtomic(filePath: string, value: unknown): Promise<void>`
- Changes: `JSONMemoryStore` constructor accepts `{ onRecovery?: (backupPath: string) => void }`

- [ ] **Step 1: 写串行队列和原子写入失败测试**

```ts
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SerialTaskQueue, writeJsonAtomic } from '../../src/main/storage/serialJsonFile'

describe('SerialTaskQueue', () => {
  it('runs tasks in invocation order', async () => {
    const queue = new SerialTaskQueue()
    const order: number[] = []
    await Promise.all([
      queue.run(async () => { await new Promise((r) => setTimeout(r, 10)); order.push(1) }),
      queue.run(async () => { order.push(2) })
    ])
    expect(order).toEqual([1, 2])
  })
})

describe('writeJsonAtomic', () => {
  it('writes JSON and leaves no temp file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atomic-json-'))
    const file = join(dir, 'data.json')
    await writeFile(file, '{"old":true}')
    await writeJsonAtomic(file, { next: true })
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ next: true })
    expect((await readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([])
    await rm(dir, { recursive: true, force: true })
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/main/storage/serialJsonFile.test.ts`

Expected: FAIL because the storage module does not exist.

- [ ] **Step 3: 实现串行队列和原子写入**

```ts
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'

export class SerialTaskQueue {
  private tail: Promise<void> = Promise.resolve()

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task)
    this.tail = result.then(() => undefined, () => undefined)
    return result
  }
}

export async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true })
  const tempPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`
  try {
    await writeFile(tempPath, JSON.stringify(value, null, 2), 'utf8')
    await rename(tempPath, filePath)
  } finally {
    await rm(tempPath, { force: true }).catch(() => undefined)
  }
}
```

- [ ] **Step 4: 写并发记忆测试**

```ts
it('keeps both entries when appends start concurrently', async () => {
  const store = new JSONMemoryStore(join(dir, 'memory.json'))
  await Promise.all([
    store.append({ role: 'user', content: 'u', createdAt: 1 }),
    store.append({ role: 'assistant', content: 'a', createdAt: 2 })
  ])
  expect((await store.load()).map((entry) => entry.content)).toEqual(['u', 'a'])
})

it('does not resurrect entries when clear races with append', async () => {
  const store = new JSONMemoryStore(join(dir, 'memory.json'))
  await store.append({ role: 'user', content: 'old', createdAt: 1 })
  await Promise.all([
    store.append({ role: 'user', content: 'new', createdAt: 2 }),
    store.clear()
  ])
  const contents = (await store.load()).map((entry) => entry.content)
  expect(contents).toEqual([])
})
```

第二个测试要求调用顺序固定为 append 后 clear，队列必须让最终结果为空。

- [ ] **Step 5: 实现 MemoryStore 单队列和恢复备份**

```ts
export interface MemoryStoreOptions {
  onRecovery?: (backupPath: string) => void
}

export class JSONMemoryStore implements MemoryStore {
  private readonly queue = new SerialTaskQueue()
  private cache: MemoryEntry[] | null = null

  load(): Promise<MemoryEntry[]> {
    return this.queue.run(async () => [...(await this.loadUnsafe())])
  }

  append(entry: MemoryEntry): Promise<void> {
    return this.queue.run(async () => {
      const entries = [...(await this.loadUnsafe()), entry]
      await writeJsonAtomic(this.filePath, entries)
      this.cache = entries
    })
  }

  clear(): Promise<void> {
    return this.queue.run(async () => {
      await writeJsonAtomic(this.filePath, [])
      this.cache = []
    })
  }

  private async loadUnsafe(): Promise<MemoryEntry[]> {
    if (this.cache) return this.cache
    try {
      const parsed = JSON.parse(await readFile(this.filePath, 'utf8')) as unknown
      if (!Array.isArray(parsed)) throw new SyntaxError('memory root is not an array')
      this.cache = parsed as MemoryEntry[]
      return this.cache
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.cache = []
        return this.cache
      }
      if (error instanceof SyntaxError) {
        const backupPath = `${this.filePath}.corrupt-${Date.now()}`
        await rename(this.filePath, backupPath)
        this.options.onRecovery?.(backupPath)
        this.cache = []
        return this.cache
      }
      throw error
    }
  }
}
```

- [ ] **Step 6: 让 ConfigService 的保存也经过单队列**

```ts
private readonly writeQueue = new SerialTaskQueue()

save(config: AppConfig): Promise<void> {
  const snapshot = structuredClone(config)
  return this.writeQueue.run(() => writeJsonAtomic(this.filePath, snapshot))
}
```

- [ ] **Step 7: 处理 fire-and-forget 写入错误**

将 `void memoryStore?.append(...)` 改为：

```ts
void memoryStore?.append(entry).catch(writeErrorLog)
```

在主进程中缓存 `onRecovery` 警告，并在窗口 `did-finish-load` 后发送到 `app:status`。

- [ ] **Step 8: 运行测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/main/storage/serialJsonFile.test.ts tests/main/memory/memoryStore.test.ts tests/chat/configService.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

Expected: 所有测试通过。

- [ ] **Step 9: 提交**

```powershell
git add src/main/storage src/main/config.ts src/main/memory src/main/index.ts tests/main/storage tests/main/memory tests/chat/configService.test.ts
git commit -m "fix: serialize and atomically persist application data"
```

---

### Task 4: 强化配置校验、迁移和密钥恢复

**Files:**
- Create: `src/main/configValidation.ts`
- Modify: `src/main/config.ts`
- Modify: `src/main/chat/conversationManager.ts`
- Modify: `src/renderer/src/settingsPanel.ts`
- Modify: `src/shared/chat.ts`
- Modify: `src/main/index.ts`
- Test: `tests/chat/configValidation.test.ts`
- Modify: `tests/chat/configService.test.ts`
- Modify: `tests/chat/conversationManager.test.ts`

**Interfaces:**
- Produces: `validateLLMSettingsSave(value: unknown): LLMSettingsSave`
- Produces: `normalizePositiveInteger(value: unknown, fallback: number): number`
- Changes: `LLMSettingsView.apiKeyError?: string`

- [ ] **Step 1: 写非法数值测试**

```ts
import { describe, expect, it } from 'vitest'
import { validateLLMSettingsSave } from '../../src/main/configValidation'

const valid = {
  baseUrl: 'https://relay.example.com/v1',
  apiKey: '',
  model: 'deepseek-v4-flash',
  temperature: 0.8,
  timeoutMs: 30000,
  maxHistory: 20
}

describe('validateLLMSettingsSave', () => {
  it('accepts valid settings', () => {
    expect(validateLLMSettingsSave(valid)).toEqual(valid)
  })

  it.each([
    [{ ...valid, temperature: -1 }, 'temperature'],
    [{ ...valid, temperature: 3 }, 'temperature'],
    [{ ...valid, timeoutMs: 0 }, 'timeoutMs'],
    [{ ...valid, maxHistory: 0 }, 'maxHistory'],
    [{ ...valid, maxHistory: 1.5 }, 'maxHistory'],
    [{ ...valid, baseUrl: 'not-a-url' }, 'baseUrl']
  ])('rejects invalid settings: %j', (value, field) => {
    expect(() => validateLLMSettingsSave(value)).toThrow(field)
  })
})
```

持久化配置也必须在加载时走同一组数值边界，不能只校验设置面板提交：

```ts
it('falls back invalid persisted numeric values instead of applying them', async () => {
  await writeFile(join(dir, 'config.json'), JSON.stringify({
    llm: { temperature: -1, timeoutMs: 0, maxHistory: 0 },
    voice: { sttTimeoutMs: 0, startupTimeoutMs: 0 }
  }), 'utf8')
  const config = await new ConfigService(
    join(dir, 'config.json'),
    new FakeSecretStore()
  ).load()

  expect(config.llm.temperature).toBe(0.8)
  expect(config.llm.timeoutMs).toBe(30000)
  expect(config.llm.maxHistory).toBe(20)
  expect(config.voice.sttTimeoutMs).toBe(600000)
  expect(config.voice.startupTimeoutMs).toBe(300000)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/chat/configValidation.test.ts`

Expected: FAIL because validation module does not exist.

- [ ] **Step 3: 实现主进程权威校验**

```ts
export function validateLLMSettingsSave(value: unknown): LLMSettingsSave {
  if (!value || typeof value !== 'object') throw new Error('配置格式无效')
  const source = value as Record<string, unknown>
  const baseUrl = String(source.baseUrl ?? '').trim()
  const model = String(source.model ?? '').trim()
  const apiKey = String(source.apiKey ?? '')
  const temperature = Number(source.temperature)
  const timeoutMs = Number(source.timeoutMs)
  const maxHistory = Number(source.maxHistory)

  let parsedUrl: URL
  try {
    parsedUrl = new URL(baseUrl)
  } catch {
    throw new Error('baseUrl 无效')
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) throw new Error('baseUrl 协议无效')
  if (!model) throw new Error('model 不能为空')
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    throw new Error('temperature 必须在 0 到 2 之间')
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000) {
    throw new Error('timeoutMs 必须是不小于 1000 的整数')
  }
  if (!Number.isInteger(maxHistory) || maxHistory < 1) {
    throw new Error('maxHistory 必须是不小于 1 的整数')
  }
  return { baseUrl, apiKey, model, temperature, timeoutMs, maxHistory }
}
```

在 `ConfigService.mergeDefaults()` 中复用同一套边界规则，而不是继续使用无范围的
`normalizeNumber()`：LLM 数值和现有语音启动/转写超时非法时回退 `DEFAULT_CONFIG`；这样即使
`config.json` 被手工编辑，主进程也不会带着 `maxHistory=0` 或负超时启动。Task 8 新增
`sttTranscriptionTimeoutMs` 时沿用同一 helper，并补充对应默认值断言。

- [ ] **Step 4: 写迁移回退测试**

```ts
it('uses legacy currentCharacter when selectedVoice is missing', async () => {
  await writeFile(join(dir, 'config.json'), JSON.stringify({
    currentCharacter: 'anon',
    llm: { model: 'custom-model' }
  }))
  const config = await new ConfigService(
    join(dir, 'config.json'),
    new FakeSecretStore()
  ).load()
  expect(config.currentCharacter).toBe('anon')
  expect(config.voice.selectedVoice).toBe('千早爱音')
})
```

- [ ] **Step 5: 修复旧角色回退**

```ts
const legacyCharacter = legacyCharacterId(value?.currentCharacter)
const fallbackVoice = legacyCharacter
  ? DEFAULT_VOICE_FOR_CHARACTER[legacyCharacter]
  : DEFAULT_CONFIG.voice.selectedVoice
const voice = normalizeVoice(value?.voice, fallbackVoice)
```

`legacyCharacterId()` 映射：

```ts
mutsumi -> mutsumi
anon -> anon
sakiko -> sakiko-white
```

- [ ] **Step 6: 防御 ConversationManager 非法值**

```ts
const limit = Number.isFinite(maxHistory)
  ? Math.max(1, Math.floor(maxHistory))
  : 1
```

在构造函数中使用 `limit`。

- [ ] **Step 7: API Key 解密失败改为可恢复状态**

```ts
getApiKey(config: AppConfig): string {
  if (!config.llm.apiKeyEncrypted) return ''
  try {
    return this.secretStore.decrypt(config.llm.apiKeyEncrypted)
  } catch {
    this.apiKeyError = 'API Key 无法解密，请重新输入'
    return ''
  }
}
```

`toView()` 返回 `apiKeyError`，`SettingsPanel.applyView()` 优先显示该错误。

- [ ] **Step 8: 配置 JSON 损坏时备份并恢复默认值**

`ConfigService.load()` 对 `SyntaxError`：

1. 将原文件重命名为 `config.json.corrupt-<timestamp>`。
2. 调用 `onRecovery` 回调。
3. 返回 `cloneDefaults()`。
4. 其他 I/O 错误继续抛出。

- [ ] **Step 9: 运行测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/chat/configValidation.test.ts tests/chat/configService.test.ts tests/chat/conversationManager.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

Expected: 所有测试通过。

- [ ] **Step 10: 提交**

```powershell
git add src/main/configValidation.ts src/main/config.ts src/main/chat/conversationManager.ts src/renderer/src/settingsPanel.ts src/shared/chat.ts src/main/index.ts tests/chat
git commit -m "fix: validate config and recover invalid startup state"
```

---

### Task 5: 将会话变更改为串行事务并保留设置更新时的上下文

**Files:**
- Modify: `src/main/chat/conversationManager.ts`
- Modify: `src/main/chat/chatManager.ts`
- Modify: `src/main/chat/chatSessionController.ts`
- Modify: `tests/chat/chatSessionController.test.ts`
- Modify: `tests/chat/chatManager.test.ts`

**Interfaces:**
- Produces: `ConversationManager.snapshot(): ChatMessage[]`
- Produces: `ChatManager.snapshot(): ChatMessage[]`
- Changes: `ChatSessionController` serializes `switchTo`, `updateConfig`, `clear`

- [ ] **Step 1: 写失败后仍可聊天的测试**

```ts
it('keeps the old session usable when updateConfig provider creation fails', async () => {
  let providers = 0
  const events: string[] = []
  const controller = createController({
    createProvider: () => {
      providers += 1
      if (providers === 2) throw new Error('provider failed')
      return {
        async *chat() {
          yield 'ok'
        }
      }
    },
    onChatEvent: (event) => events.push(event.type)
  })

  await expect(controller.updateConfig(nextConfig)).rejects.toThrow('provider failed')
  await controller.send('after-failure', 'hello')

  expect(events).toEqual(['start', 'delta', 'complete'])
})
```

- [ ] **Step 2: 写清空失败不切换会话的测试**

```ts
it('does not commit a character switch when memory clearing fails', async () => {
  const persisted: AppConfig[] = []
  const controller = createController({
    persist: async (config) => persisted.push(config),
    clearMemory: async () => { throw new Error('clear failed') }
  })

  const switched = await controller.switchTo('anon', 'req-switch')

  expect(switched).toBe(false)
  expect(controller.characterId).toBe('mutsumi')
  expect(persisted.at(-1)?.currentCharacter).toBe('mutsumi')
})
```

- [ ] **Step 3: 写设置更新保留上下文的测试**

```ts
it('preserves current conversation when LLM settings change', async () => {
  const requests: ChatMessage[][] = []
  const controller = createController({
    createProvider: () => ({
      async *chat(messages) {
        requests.push(messages)
        yield 'reply'
      }
    })
  })

  await controller.send('first', 'remember this')
  await controller.updateConfig({
    ...defaultTestConfig,
    llm: { ...defaultTestConfig.llm, temperature: 0.2 }
  })
  await controller.send('second', 'continue')

  expect(requests.at(-1)?.some((message) => message.content === 'remember this')).toBe(true)
})
```

- [ ] **Step 4: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/chat/chatSessionController.test.ts`

Expected: 失败后继续聊天和上下文保留测试失败。

- [ ] **Step 5: 增加快照接口**

```ts
snapshot(): ChatMessage[] {
  return this.messages.map((message) => ({ ...message }))
}
```

`ChatManager.snapshot()` 直接调用 `this.conversation.snapshot()`。

- [ ] **Step 6: 串行化控制器变更操作**

```ts
private readonly mutationQueue = new SerialTaskQueue()

private mutate<T>(task: () => Promise<T>): Promise<T> {
  return this.mutationQueue.run(task)
}
```

`switchTo()`、`updateConfig()`、`clear()` 全部通过 `mutate()` 执行。读取和发送不进入变更队列。

- [ ] **Step 7: 调整提交流程**

角色切换顺序改为：

1. 创建候选会话，但不在控制器中发布。
2. 持久化新配置。
3. 清空持久化记忆。
4. 若第 3 步失败，尝试重新持久化旧配置并保留旧会话。
5. 取消旧聊天和旧语音。
6. 递增 generation。
7. 原子替换 config/session。
8. 应用新音色。
9. 广播 clear 和 character changed。

LLM 设置更新顺序改为：

1. 保存当前会话快照。
2. 创建携带快照的新会话。
3. 持久化新配置。
4. 成功后取消旧请求和语音。
5. 替换 config/session。

这一任务只保证单文件原子写入和进程内可回滚，不声称 `config.json` 与 `memory.json`
具备数据库级跨文件事务能力。若应用在两次文件写入之间崩溃，启动时应根据持久化状态给出可见
恢复提示；跨文件日志/事务表不在本轮范围内，避免把修复扩大成存储层重写。

- [ ] **Step 8: 运行测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/chat/chatSessionController.test.ts tests/chat/chatManager.test.ts tests/chat/conversationManager.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

Expected: 所有测试通过。

- [ ] **Step 9: 提交**

```powershell
git add src/main/chat tests/chat
git commit -m "fix: make chat session mutations transactional"
```

---

### Task 6: 按 requestId 隔离聊天并只保存已接受消息

**Files:**
- Modify: `src/main/chat/chatManager.ts`
- Modify: `src/main/index.ts`
- Modify: `src/renderer/src/chatPanel.ts`
- Modify: `src/preload/api.ts`
- Modify: `src/renderer/src/global.d.ts`
- Modify: `tests/chat/chatManager.test.ts`
- Create: `tests/renderer/chatPanel.test.ts`
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- Changes: `ChatEvent` start event becomes `{ type: 'start'; requestId: string; text: string }`
- Produces: `ChatPanel.destroy(): void`

- [ ] **Step 1: 增加 jsdom 测试环境依赖**

Run:

```powershell
npm install --save-dev jsdom @types/jsdom
```

Expected: `package.json` 和 `package-lock.json` 只出现这两个测试依赖。

- [ ] **Step 2: 写 ChatManager start 事件测试**

```ts
it('emits the accepted user text with the start event', async () => {
  const events: ChatEvent[] = []
  const manager = new ChatManager(
    new ConversationManager(10, 'system'),
    { async *chat() { yield 'reply' } },
    (event) => events.push(event)
  )

  await manager.sendUserMessage('req-1', 'hello')

  expect(events[0]).toEqual({ type: 'start', requestId: 'req-1', text: 'hello' })
})
```

- [ ] **Step 3: 写 ChatPanel 并发隔离测试**

```ts
// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChatPanel } from '../../src/renderer/src/chatPanel'

type ChatStartListener = (event: { requestId: string; text: string }) => void
type ChatErrorListener = (event: { requestId: string; message: string }) => void

function captureApiListeners(): {
  chatStart?: ChatStartListener
  chatError?: ChatErrorListener
} {
  const listeners: {
    chatStart?: ChatStartListener
    chatError?: ChatErrorListener
  } = {}
  const unsubscribe = (): void => {}
  vi.stubGlobal('api', {
    getChatHistory: vi.fn().mockResolvedValue([]),
    onChatStart: vi.fn((callback: ChatStartListener) => {
      listeners.chatStart = callback
      return unsubscribe
    }),
    onChatDelta: vi.fn(() => unsubscribe),
    onChatComplete: vi.fn(() => unsubscribe),
    onChatError: vi.fn((callback: ChatErrorListener) => {
      listeners.chatError = callback
      return unsubscribe
    }),
    onChatClear: vi.fn(() => unsubscribe),
    onSttState: vi.fn(() => unsubscribe),
    onSttResult: vi.fn(() => unsubscribe)
  })
  return listeners
}

afterEach(() => {
  vi.unstubAllGlobals()
})

it('does not render a busy error inside the active assistant bubble', async () => {
  const listeners = captureApiListeners()
  const root = document.createElement('section')
  const panel = new ChatPanel(root, {
    getCurrentModel: () => 'casual',
    isVoiceConversationEnabled: () => false
  })

  listeners.chatStart?.({ requestId: 'req-1', text: 'hello' })
  listeners.chatError?.({ requestId: 'req-busy', message: '上一条消息还在回复中' })

  expect(root.querySelectorAll('.chat-assistant')).toHaveLength(1)
  expect(root.querySelector('.chat-assistant .chat-content')?.textContent).toBe('')
  expect(root.querySelector('.chat-system')?.textContent).toContain('上一条消息还在回复中')
  panel.destroy()
})
```

- [ ] **Step 4: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/chat/chatManager.test.ts tests/renderer/chatPanel.test.ts`

Expected: 新测试失败。

- [ ] **Step 5: 主进程只在 start 事件后保存用户消息**

```ts
function handleChatEvent(event: ChatEvent): void {
  if (event.type === 'start') {
    void memoryStore?.append({
      role: 'user',
      content: event.text,
      createdAt: Date.now()
    }).catch(writeErrorLog)
    sendToOutput('chat:start', event)
    return
  }
  if (event.type === 'complete') {
    currentEmotion = detectEmotion(event.message)
    sendToOutput('chat:complete', { ...event, emotion: currentEmotion })
    sendToOutput('ai:expression', { emotion: currentEmotion })
    void memoryStore?.append({
      role: 'assistant',
      content: event.message,
      createdAt: Date.now()
    }).catch(writeErrorLog)
    void voiceManager?.speak(event.message, event.requestId)
    return
  }
  broadcastChatEvent(event)
}
```

删除 `ipcMain.on('chat:send')` 中提前 `memoryStore.append()` 的代码。

- [ ] **Step 6: ChatPanel 使用 requestId 映射**

```ts
private readonly assistantBubbles = new Map<string, HTMLDivElement>()
private activeRequestId: string | null = null
private historyReady: Promise<void>

private setSending(active: boolean): void {
  this.require<HTMLButtonElement>('#chat-send').disabled = active
  this.require<HTMLInputElement>('#chat-input').disabled = active
}
```

事件处理必须验证 `event.requestId`：

```ts
window.api.onChatDelta((event) => {
  const content = this.assistantBubbles.get(event.requestId)
  if (!content) return
  content.textContent += event.delta
})
```

`onChatComplete()` 和 `onChatError()` 删除对应 requestId；无对应请求时作为系统消息显示。

- [ ] **Step 7: 防止历史加载和新消息乱序**

构造函数保存 `this.historyReady = this.loadHistory()`，加载完成前禁用发送。`sendMessage()` 首先 `await this.historyReady`。

增加 `destroy()` 按注册的 unsubscribe 函数移除全部监听器。

- [ ] **Step 8: 运行测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/chat/chatManager.test.ts tests/renderer/chatPanel.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

Expected: 所有测试通过。

- [ ] **Step 9: 提交**

```powershell
git add src/main/chat/chatManager.ts src/main/index.ts src/renderer/src/chatPanel.ts src/preload/api.ts src/renderer/src/global.d.ts tests/chat/chatManager.test.ts tests/renderer/chatPanel.test.ts package.json package-lock.json
git commit -m "fix: correlate chat events and persist accepted messages"
```

---

### Task 7: 同步语音配置状态，避免模型切换覆盖开关

**Files:**
- Modify: `src/main/chat/chatSessionController.ts`
- Modify: `src/main/voice/ttsManager.ts`
- Modify: `src/main/index.ts`
- Modify: `tests/chat/chatSessionController.test.ts`
- Modify: `tests/voice/ttsManager.test.ts`

**Interfaces:**
- Produces: `ChatSessionController.updateVoiceSettings(changes): void`
- Changes: `TTSManagerOptions.persist` receives all voice setting changes after local state update

- [ ] **Step 1: 写配置不回退测试**

```ts
it('keeps voice settings when switching to another character', async () => {
  let persisted = defaultTestConfig
  const controller = createController({
    persist: async (config) => { persisted = config }
  })

  controller.updateVoiceSettings({
    enabled: true,
    voiceConversationEnabled: true
  })
  await controller.switchToModel('341_casual-2023', 'switch')

  expect(persisted.voice.enabled).toBe(true)
  expect(persisted.voice.voiceConversationEnabled).toBe(true)
  expect(persisted.voice.selectedVoice).toBe('白祥')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/chat/chatSessionController.test.ts`

Expected: FAIL because `updateVoiceSettings()` does not exist.

- [ ] **Step 3: 实现受控更新**

```ts
updateVoiceSettings(changes: {
  enabled?: boolean
  selectedVoice?: VoiceId
  voiceConversationEnabled?: boolean
}): void {
  this.config = this.options.applyVoiceConfig(this.config, changes)
}
```

添加必要回调接口，使控制器可调用现有 `ConfigService.applyVoiceConfig()`。

- [ ] **Step 4: 主进程在 TTS persist 后同步控制器**

```ts
persist: (changes) => {
  if (!configService || !appConfig) return
  appConfig = configService.applyVoiceConfig(appConfig, changes)
  chatSessionController?.updateVoiceSettings(changes)
  void configService.save(appConfig).catch(writeErrorLog)
}
```

- [ ] **Step 5: 删除语音对话开关的重复保存**

`voice:set-conversation` 只调用：

```ts
voiceManager?.setVoiceConversation(Boolean(payload.enabled), payload.requestId)
```

由 TTS 的 persist 回调统一更新 `appConfig` 和控制器，删除该 IPC handler 中提前保存配置的代码。

- [ ] **Step 6: 运行测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/chat/chatSessionController.test.ts tests/voice/ttsManager.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

Expected: 所有测试通过。

- [ ] **Step 7: 提交**

```powershell
git add src/main/chat/chatSessionController.ts src/main/voice/ttsManager.ts src/main/index.ts tests/chat/chatSessionController.test.ts tests/voice/ttsManager.test.ts
git commit -m "fix: synchronize voice settings across session state"
```

---

### Task 8: 串行化 STT 并修复按住说话的释放竞态

**Files:**
- Modify: `src/main/voice/interfaces.ts`
- Modify: `src/main/voice/fasterWhisperProvider.ts`
- Modify: `src/main/voice/sttManager.ts`
- Modify: `src/shared/chat.ts`
- Modify: `src/main/config.ts`
- Modify: `src/main/index.ts`
- Modify: `src/renderer/src/chatPanel.ts`
- Modify: `tests/chat/configService.test.ts`
- Modify: `tests/chat/chatSessionController.test.ts`
- Modify: `tests/voice/ttsManager.test.ts`
- Modify: `tests/voice/sttManager.test.ts`
- Modify: `tests/voice/fasterWhisperProvider.test.ts`
- Modify: `tests/renderer/chatPanel.test.ts`

**Interfaces:**
- Changes: `SpeechToTextProvider.transcribe(audio, language?, signal?): Promise<string>`
- Adds config: `voice.sttTranscriptionTimeoutMs: number`, default `120000`
- Updates every hand-written `VoiceConfig`: `DEFAULT_CONFIG`, ConfigService normalization and its fixture,
  ChatSessionController fixture and TTSManager fixture
- Passes the new timeout into `STTManagerOptions.transcriptionTimeoutMs` from `src/main/index.ts`
- Produces: ChatPanel press-to-talk gate that never starts after release

- [ ] **Step 1: 写 STT 并发测试**

```ts
it('does not start a second transcription while one is active', async () => {
  let resolveFirst!: (text: string) => void
  const provider = new FakeProvider()
  const launcher = new FakeLauncher()
  const transcribe = vi.spyOn(provider, 'transcribe')
    .mockImplementationOnce(() => new Promise<string>((resolve) => { resolveFirst = resolve }))
    .mockResolvedValue('second')
  const { manager } = createManager(provider, launcher)

  const first = manager.transcribe(new Uint8Array([1]), 'first')
  const second = await manager.transcribe(new Uint8Array([2]), 'second')
  resolveFirst('first')

  expect(second).toBe('')
  expect(transcribe).toHaveBeenCalledTimes(1)
  await expect(first).resolves.toBe('first')
})
```

同时更新配置和测试夹具：

```ts
expect(config.voice.sttTranscriptionTimeoutMs).toBe(120000)
```

`tests/chat/configService.test.ts` 的默认值和完整配置快照、
`tests/chat/chatSessionController.test.ts` 的 `defaultTestConfig.voice`、
`tests/voice/ttsManager.test.ts` 的 `voiceConfig` 都必须包含该字段。

- [ ] **Step 2: 写转写超时测试**

```ts
it('aborts a transcription after the request timeout', async () => {
  const provider = new FakeProvider()
  const launcher = new FakeLauncher()
  vi.spyOn(provider, 'transcribe').mockImplementation(
    (_audio, _language, signal?: AbortSignal) => new Promise<string>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('aborted')))
    })
  )
  const { manager } = createManager(provider, launcher, 2000, 20)
  await expect(manager.transcribe(new Uint8Array([1]), 'req')).resolves.toBe('')
})
```

同时把现有 `createManager()` 签名扩展为：

```ts
function createManager(
  provider: FakeProvider,
  launcher: FakeLauncher,
  startupTimeoutMs = 2000,
  transcriptionTimeoutMs = 120000
) {
  // 构造 STTManager
  // timeoutMs: startupTimeoutMs,
  // transcriptionTimeoutMs,
}
```

- [ ] **Step 3: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/voice/sttManager.test.ts`

Expected: 并发和超时测试失败。

- [ ] **Step 4: 实现 STT 互斥与 AbortController**

```ts
private activeRequestId: string | null = null

async transcribe(audio: Uint8Array, requestId: string): Promise<string> {
  if (this.disposed || this.activeRequestId) return ''
  this.activeRequestId = requestId
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(),
    this.config.transcriptionTimeoutMs
  )
  try {
    await this.ensureStarted(requestId)
    this.setRuntimeState('transcribing', requestId)
    const text = await this.config.provider.transcribe(audio, 'auto', controller.signal)
    this.setRuntimeState('idle', requestId)
    if (text.trim()) this.config.onResult(requestId, text.trim())
    return text.trim()
  } catch (error) {
    this.setRuntimeState('error', requestId, errorText(error))
    return ''
  } finally {
    clearTimeout(timer)
    this.activeRequestId = null
  }
}
```

- [ ] **Step 5: 修复录音释放竞态**

```ts
private pointerHeld = false

private async startRecording(): Promise<void> {
  if (this.mediaRecorder) return
  this.pointerHeld = true
  this.recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true })
  if (!this.pointerHeld) {
    this.recordingStream.getTracks().forEach((track) => track.stop())
    this.recordingStream = null
    return
  }
  // 创建并启动 MediaRecorder
}

private stopRecording(): void {
  this.pointerHeld = false
  if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
    this.mediaRecorder.stop()
  }
}
```

在 `pointercancel`、窗口 `blur`、面板关闭和 `ChatPanel.destroy()` 中同样调用 `stopRecording()`。

- [ ] **Step 6: 根据 STT 状态禁用麦克风按钮**

`onSttState` 收到 `starting` 或 `transcribing` 时禁用按钮；收到 `idle` 或 `error` 时恢复。转写进行期间不允许开始新录音。

- [ ] **Step 7: 运行测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/voice/sttManager.test.ts tests/voice/fasterWhisperProvider.test.ts tests/renderer/chatPanel.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

Expected: 所有测试通过。

- [ ] **Step 8: 提交**

```powershell
git add src/main/voice src/shared/chat.ts src/main/config.ts src/main/index.ts src/renderer/src/chatPanel.ts tests/voice tests/renderer/chatPanel.test.ts
git commit -m "fix: serialize speech recognition and recording lifecycle"
```

---

### Task 9: 强化 TTS 进程探测、I/O 超时和退出流程

**Files:**
- Modify: `src/main/voice/electronVoiceProcessLauncher.ts`
- Modify: `src/main/voice/gptSoVITSProvider.ts`
- Modify: `src/main/voice/ttsManager.ts`
- Modify: `src/main/index.ts`
- Modify: `tests/voice/gptSoVITSProvider.test.ts`
- Modify: `tests/voice/ttsManager.test.ts`

**Interfaces:**
- `GptSoVITSProcess` uses existing `hasExited()` and `errorOutput()`
- Adds `GPTSoVITSProviderOptions.probeTimeoutMs`, `requestTimeoutMs`, `controlTimeoutMs`

- [ ] **Step 1: 写子进程提前退出测试**

```ts
it('fails immediately when the managed process exits during startup', async () => {
  const provider = new FakeProvider()
  provider.probeResults = [false]
  const launcher = new FakeLauncher()
  launcher.onLaunch = (process) => {
    process.exited = true
    process.stderr = 'python path missing'
  }
  const { manager } = createManager(
    provider,
    launcher,
    { ...voiceConfig, startupTimeoutMs: 60000 }
  )

  await manager.setEnabled(true, 'req')

  expect(manager.stateMessage().state.message).toContain('python path missing')
  expect(launcher.processes[0]?.killed).toBe(true)
})
```

同时扩展 TTS 测试替身，使其能观察进程退出：

```ts
class FakeLauncher implements VoiceProcessLauncher {
  processes: FakeProcess[] = []
  onLaunch: ((process: FakeProcess) => void) | null = null

  launch(): GptSoVITSProcess {
    const process = new FakeProcess()
    this.processes.push(process)
    this.onLaunch?.(process)
    return process
  }
}

class FakeProcess {
  killed = false
  exited = false
  stderr = ''

  kill(): void {
    this.killed = true
  }

  hasExited(): boolean {
    return this.exited
  }

  errorOutput(): string {
    return this.stderr
  }
}
```

- [ ] **Step 2: 写 Provider 超时测试**

```ts
it('aborts a hung synthesize request', async () => {
  vi.stubGlobal('fetch', vi.fn((_url, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
  })))
  const provider = new GPTSoVITSProvider({
    endpoint: 'http://127.0.0.1:9880',
    requestTimeoutMs: 10
  })
  await expect(provider.synthesize(profile, 'hello')).rejects.toThrow()
})
```

- [ ] **Step 3: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/voice/ttsManager.test.ts tests/voice/gptSoVITSProvider.test.ts`

Expected: 新测试失败。

- [ ] **Step 4: 补齐 TTS 启动器退出状态**

参照 `electronSttProcessLauncher.ts`：

```ts
let exited = false
let stderr = ''
child.once('exit', () => { exited = true })
child.once('error', (error) => {
  exited = true
  stderr = error.message
})
child.stderr?.on('data', (chunk: Buffer) => {
  stderr = `${stderr}${chunk.toString()}`.slice(-4000)
})
```

将 `stdio` 改为 `['ignore', 'ignore', 'pipe']`，返回 `hasExited()` 和 `errorOutput()`。

- [ ] **Step 5: 启动轮询检查进程退出和 dispose 状态**

```ts
while (!this.disposed && Date.now() < deadline) {
  await this.sleep(this.pollIntervalMs)
  if (this.process.hasExited?.()) {
    const details = this.process.errorOutput?.().trim()
    throw new Error(`GPT-SoVITS 启动失败${details ? `：${details}` : ''}`)
  }
  if (await this.provider.probeReady()) return
}
if (this.disposed) throw new Error('GPT-SoVITS 启动已取消')
```

- [ ] **Step 6: 为 Provider 请求增加超时**

```ts
private requestSignal(timeoutMs: number): AbortSignal {
  return AbortSignal.timeout(timeoutMs)
}
```

`probeReady()`、`loadVoice()`、`synthesize()` 和 `requestExit()` 都传入对应 signal。默认值：

```ts
probeTimeoutMs: 5000
requestTimeoutMs: 120000
controlTimeoutMs: 5000
```

- [ ] **Step 7: 运行测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/voice/ttsManager.test.ts tests/voice/gptSoVITSProvider.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

Expected: 所有测试通过。

- [ ] **Step 8: 提交**

```powershell
git add src/main/voice src/main/index.ts tests/voice
git commit -m "fix: bound TTS process and request lifecycle"
```

---

### Task 10: 修复生产资源路径并增加 fatal UI

**Files:**
- Modify: `src/shared/characterIcons.ts`
- Modify: `src/renderer/src/main.ts`
- Create: `src/renderer/src/fatalError.ts`
- Modify: `src/renderer/src/panel.css`
- Test: `tests/shared/characterIcons.test.ts`
- Test: `tests/renderer/fatalError.test.ts`

**Interfaces:**
- Produces: `showFatalError(error: unknown): void`
- Changes: all icon URLs become document-relative

- [ ] **Step 1: 写生产路径测试**

```ts
import { describe, expect, it } from 'vitest'
import { iconForCharacter } from '../../src/shared/characterIcons'

describe('character icons', () => {
  it('uses file-relative urls that work in production', () => {
    expect(iconForCharacter('若叶睦')).toBe('./icons/mutsumi.png')
    expect(iconForCharacter('千早爱音')).toBe('./icons/anon.png')
    expect(iconForCharacter('丰川祥子')).toBe('./icons/sakiko.png')
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/shared/characterIcons.test.ts`

Expected: FAIL because current paths start with `/icons/`.

- [ ] **Step 3: 改为相对路径**

```ts
const CHARACTER_ICON: Record<string, string> = {
  若叶睦: './icons/mutsumi.png',
  千早爱音: './icons/anon.png',
  丰川祥子: './icons/sakiko.png'
}
```

- [ ] **Step 4: 写 fatal UI 测试**

```ts
// @vitest-environment jsdom
it('renders a readable fatal message', () => {
  document.body.innerHTML = ''
  showFatalError(new Error('manifest failed'))
  expect(document.body.textContent).toContain('应用启动失败')
  expect(document.body.textContent).toContain('manifest failed')
})
```

- [ ] **Step 5: 实现 fatal UI**

```ts
export function showFatalError(error: unknown): void {
  document.body.innerHTML = ''
  const panel = document.createElement('section')
  panel.className = 'fatal-error'
  const title = document.createElement('h1')
  title.textContent = '应用启动失败'
  const detail = document.createElement('pre')
  detail.textContent = error instanceof Error ? error.message : String(error)
  panel.append(title, detail)
  document.body.appendChild(panel)
}
```

`main().catch(showFatalError)`。

- [ ] **Step 6: 验证生产资源**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/shared/characterIcons.test.ts tests/renderer/fatalError.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\electron-vite.cmd build
```

Expected: 构建成功；`out/renderer/assets/*.js` 中不再出现 `"/icons/`，只出现 `"./icons/`。

- [ ] **Step 7: 提交**

```powershell
git add src/shared/characterIcons.ts src/renderer/src/fatalError.ts src/renderer/src/main.ts src/renderer/src/panel.css tests/shared/characterIcons.test.ts tests/renderer/fatalError.test.ts
git commit -m "fix: restore production assets and startup error UI"
```

---

### Task 11: 限制导航与媒体权限，并增加单实例锁

**Files:**
- Create: `src/main/security/trustedRenderer.ts`
- Modify: `src/main/index.ts`
- Test: `tests/main/trustedRenderer.test.ts`

**Interfaces:**
- Produces:
  `isTrustedRendererUrl(candidateUrl: string, rendererEntryUrl: string, devUrl?: string): boolean`
- `rendererEntryUrl` 必须是 `pathToFileURL(join(__dirname, '../renderer/index.html')).href`
- `src/main/index.ts` 新增 `import { pathToFileURL } from 'node:url'`
- Adds single-instance lock and navigation guards

- [ ] **Step 1: 写可信 URL 测试**

```ts
import { describe, expect, it } from 'vitest'
import { isTrustedRendererUrl } from '../../src/main/security/trustedRenderer'

describe('isTrustedRendererUrl', () => {
  const rendererEntryUrl = 'file:///D:/AGENT/live/out/renderer/index.html'

  it('accepts only the exact renderer file and matching dev entry', () => {
    expect(isTrustedRendererUrl(rendererEntryUrl, rendererEntryUrl)).toBe(true)
    expect(isTrustedRendererUrl(
      'http://localhost:5173/index.html',
      rendererEntryUrl,
      'http://localhost:5173'
    )).toBe(true)
  })

  it('rejects sibling files, remote pages and unexpected dev paths', () => {
    expect(isTrustedRendererUrl(
      'file:///D:/AGENT/live/out/renderer/other.html',
      rendererEntryUrl
    )).toBe(false)
    expect(isTrustedRendererUrl('file:///D:/icons/mutsumi.png', rendererEntryUrl)).toBe(false)
    expect(isTrustedRendererUrl('https://example.com', rendererEntryUrl)).toBe(false)
    expect(isTrustedRendererUrl(
      'https://example.com',
      rendererEntryUrl,
      'http://localhost:5173'
    )).toBe(false)
    expect(isTrustedRendererUrl(
      'http://localhost:5173/admin',
      rendererEntryUrl,
      'http://localhost:5173'
    )).toBe(false)
  })
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/main/trustedRenderer.test.ts`

Expected: FAIL because the module does not exist.

- [ ] **Step 3: 实现可信 URL 判断**

```ts
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

export function isTrustedRendererUrl(
  candidateUrl: string,
  rendererEntryUrl: string,
  devUrl?: string
): boolean {
  try {
    const candidate = new URL(candidateUrl)
    const entry = new URL(rendererEntryUrl)
    if (candidate.protocol === 'file:' && entry.protocol === 'file:') {
      const candidatePath = resolve(fileURLToPath(candidate))
      const entryPath = resolve(fileURLToPath(entry))
      return process.platform === 'win32'
        ? candidatePath.toLowerCase() === entryPath.toLowerCase()
        : candidatePath === entryPath
    }
    if (!devUrl) return false
    const allowed = new URL(devUrl)
    const allowedPath = allowed.pathname.replace(/\/+$/, '') || '/'
    const candidatePath = candidate.pathname.replace(/\/+$/, '') || '/'
    return candidate.origin === allowed.origin
      && (
        candidatePath === allowedPath
        || (allowedPath === '/' && candidatePath === '/index.html')
      )
  } catch {
    return false
  }
}
```

主进程调用时必须同时验证 `webContents === outputWindow?.webContents`；仅比较 URL
不足以证明请求来自唯一输出窗口。

- [ ] **Step 4: 限制媒体权限**

```ts
const rendererEntryUrl = pathToFileURL(
  join(__dirname, '../renderer/index.html')
).href
const isTrustedOutput = (contents: Electron.WebContents): boolean =>
  outputWindow?.webContents === contents
  && isTrustedRendererUrl(
    contents.getURL(),
    rendererEntryUrl,
    process.env['ELECTRON_RENDERER_URL']
  )

session.defaultSession.setPermissionRequestHandler(
  (contents, permission, callback, details) => {
    callback(
      permission === 'media'
      && details.isMainFrame
      && isTrustedOutput(contents)
      && isTrustedRendererUrl(
        details.requestingUrl,
        rendererEntryUrl,
        process.env['ELECTRON_RENDERER_URL']
      )
    )
  }
)
```

同时设置 `setPermissionCheckHandler()`，也只对 `media` 权限、主框架且
`webContents === outputWindow?.webContents` 时返回 `true`。文件 URL 必须精确匹配生产
`index.html`，不能接受任意 `file:` URL。

- [ ] **Step 5: 禁止陌生导航和新窗口**

```ts
const rendererEntryUrl = pathToFileURL(
  join(__dirname, '../renderer/index.html')
).href
const guardNavigation = (event: Electron.Event, url: string): void => {
  if (!isTrustedRendererUrl(
    url,
    rendererEntryUrl,
    process.env['ELECTRON_RENDERER_URL']
  )) {
    event.preventDefault()
  }
}

win.webContents.on('will-navigate', guardNavigation)
win.webContents.on('will-redirect', guardNavigation)
win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
```

- [ ] **Step 6: 增加单实例锁**

```ts
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

app.on('second-instance', () => {
  if (!outputWindow) return
  if (outputWindow.isMinimized()) outputWindow.restore()
  outputWindow.show()
  outputWindow.focus()
})
```

把 `app.whenReady()`、IPC 注册、快捷键注册和语音服务启动放在 `gotLock === true` 的分支内。
被拒绝的第二实例只能退出，不能继续注册 IPC、快捷键或启动语音服务。

- [ ] **Step 7: 运行测试**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/main/trustedRenderer.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
```

Expected: 所有测试通过。

- [ ] **Step 8: 提交**

```powershell
git add src/main/security src/main/index.ts tests/main/trustedRenderer.test.ts
git commit -m "fix: restrict renderer privileges and enforce single instance"
```

---

### Task 12: 修复 SSE 尾部解析

**Files:**
- Modify: `src/main/chat/llmProvider.ts`
- Modify: `tests/chat/llmProvider.test.ts`

**Interfaces:**
- No public API change

- [ ] **Step 1: 写无尾换行和跨字节 chunk 测试**

```ts
it('parses a final data event without a trailing newline', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(streamResponse([
    'data: {"choices":[{"delta":{"content":"你"}}]}'
  ])))
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'https://relay.example.com',
    apiKey: 'secret',
    model: 'deepseek-v4-flash',
    sessionId: 'ses_test-session',
    temperature: 0.8,
    timeoutMs: 5000
  })
  const chunks: string[] = []
  for await (const chunk of provider.chat(messages)) chunks.push(chunk)
  expect(chunks).toEqual(['你'])
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/chat/llmProvider.test.ts`

Expected: 新测试失败。

- [ ] **Step 3: 抽取单行解析并在流结束后处理余量**

```ts
const parseLine = (line: string): string | null => {
  const trimmed = line.trim()
  if (!trimmed.startsWith('data:')) return null
  const data = trimmed.slice(5).trim()
  if (!data || data === '[DONE]') return null
  try {
    const parsed = JSON.parse(data) as {
      choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>
    }
    return parsed.choices?.[0]?.delta?.content
      ?? parsed.choices?.[0]?.message?.content
      ?? null
  } catch {
    throw new Error('LLM 返回了无法解析的 SSE 数据')
  }
}
```

在循环结束后：

```ts
buffer += decoder.decode()
for (const line of buffer.split('\n')) {
  const content = parseLine(line)
  if (content) yield content
}
```

- [ ] **Step 4: 运行测试并提交**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/chat/llmProvider.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
git add src/main/chat/llmProvider.ts tests/chat/llmProvider.test.ts
git commit -m "fix: flush trailing SSE events"
```

---

### Task 13: 修复 AudioPlayer 排队 Promise 生命周期

**Files:**
- Modify: `src/main/voice/audioPlayer.ts`
- Modify: `tests/voice/audioPlayer.test.ts`

**Interfaces:**
- `stopAll()` rejects every queued and current item

- [ ] **Step 1: 写队列拒绝测试**

```ts
it('rejects every queued item when stopAll is called', async () => {
  const sink = new ControlledSink()
  const player = new AudioPlayer(sink)
  const first = player.enqueue('req-1', new Uint8Array([1]))
  const second = player.enqueue('req-2', new Uint8Array([2]))

  player.stopAll()

  await expect(first).rejects.toThrow('语音播放已停止')
  await expect(second).rejects.toThrow('语音播放已停止')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `.\node_modules\.bin\vitest.cmd run tests/voice/audioPlayer.test.ts`

Expected: 第二个 Promise 永不 settle，测试超时。

- [ ] **Step 3: 实现完整的 stopAll**

```ts
stopAll(): void {
  const queued = this.queue
  this.queue = []
  for (const item of queued) {
    item.reject(new Error('语音播放已停止'))
  }
  if (this.current) {
    const current = this.current
    this.current = null
    this.sink.stop(current.requestId, current.playbackId)
    current.reject(new Error('语音播放已停止'))
  }
}
```

- [ ] **Step 4: 运行测试并提交**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run tests/voice/audioPlayer.test.ts
.\node_modules\.bin\tsc.cmd --noEmit
git add src/main/voice/audioPlayer.ts tests/voice/audioPlayer.test.ts
git commit -m "fix: settle audio queue promises on stop"
```

---

### Task 14: 删除已确认死代码并收敛模型映射

**Files:**
- Modify: `src/main/voice/ttsManager.ts`
- Modify: `src/shared/voice.ts`
- Modify: `src/shared/characterProfiles.ts`
- Modify: `src/shared/modelCategories.ts`
- Modify: `src/main/index.ts`
- Modify: `src/preload/api.ts`
- Modify: `src/renderer/src/global.d.ts`
- Modify: `src/renderer/src/live2d.ts`
- Delete: `src/renderer/public/icons/ave-mujica.jpg`
- Delete: `src/renderer/public/icons/mygo-logo.png`
- Modify: `tests/voice/ttsManager.test.ts`
- Modify: `tests/voice/modelVoiceMapping.test.ts`
- Test: `tests/shared/modelCharacterMapping.test.ts`

**Interfaces:**
- Produces: `characterFamilyForModel(modelId): 'mutsumi' | 'anon' | 'sakiko'`
- Removes: `TTSManager.setModel()`
- Removes: `voiceIdForModel()` if no production reference remains
- Removes: `window.api.getSttState` and its IPC handler
- Removes: `currentEmotion` module state
- Removes: unused `Live2DRenderer.setParams()`
- Keeps: `Live2DRenderer.destroy()`

- [ ] **Step 1: 再次确认无引用**

Run:

```powershell
rg -n "setModel\(|voiceIdForModel|getSttState|currentEmotion|setParams\(" src tests
rg -n "ave-mujica|mygo-logo" src
```

Expected:

- `setModel` 只出现在实现和单测。
- `voiceIdForModel` 只被死路径和单测引用。
- `getSttState` 只在 preload/global/main 声明中出现。
- 两张图片零引用。

- [ ] **Step 2: 写模型家族映射测试**

```ts
import { describe, expect, it } from 'vitest'
import { characterFamilyForModel } from '../../src/shared/characterProfiles'

describe('characterFamilyForModel', () => {
  it('maps model prefixes to character families', () => {
    expect(characterFamilyForModel('037_casual-2023')).toBe('anon')
    expect(characterFamilyForModel('341_casual-2023')).toBe('sakiko')
    expect(characterFamilyForModel('casual')).toBe('mutsumi')
  })
})
```

- [ ] **Step 3: 实现共享映射并替换重复前缀判断**

```ts
export type CharacterFamily = 'mutsumi' | 'anon' | 'sakiko'

export function characterFamilyForModel(modelId: string): CharacterFamily {
  if (modelId.startsWith('037_')) return 'anon'
  if (modelId.startsWith('341_')) return 'sakiko'
  return 'mutsumi'
}
```

`characterForModel()` 将 `sakiko` 映射为 `sakiko-white`；`getCharacter()` 将家族映射为显示名。

- [ ] **Step 4: 删除确认无用途的代码**

删除：

- `TTSManager.setModel()` 和对应测试。
- `voiceIdForModel()` 和对应测试。
- `getSttState` preload/global/主进程 handler。
- `currentEmotion` 变量，改为 `handleChatEvent()` 内局部 `const emotion`。
- `Live2DRenderer.setParams()`。
- 两张未引用图片。

保留：

- `Live2DRenderer.destroy()`。
- `VOICE_OPTIONS` 和 `VOICE_IDS`。
- 必要的旧配置迁移映射。

- [ ] **Step 5: 运行完整检查**

Run:

```powershell
.\node_modules\.bin\vitest.cmd run
.\node_modules\.bin\tsc.cmd --noEmit
.\node_modules\.bin\tsc.cmd --noEmit --noUnusedLocals --noUnusedParameters
```

Expected: 所有测试通过；未使用检查不再有生产代码错误。

- [ ] **Step 6: 提交**

```powershell
git add src tests
git commit -m "refactor: remove confirmed dead paths and unify model mapping"
```

---

### Task 15: 更新文档和工程检查

**Files:**
- Modify: `README.md`
- Modify: `package.json`
- Modify: `docs/superpowers/specs/2026-09-02-chat-pet-phase2-voice-design.md`
- Modify: `docs/superpowers/specs/2026-09-09-chat-pet-phase3-stt-design.md`
- Modify: `src/renderer/src/panel.css`

**Interfaces:**
- No runtime API change

- [ ] **Step 1: 修正 README 与实际功能**

明确：

- 控制面板可编辑的是 LLM 地址、模型、Temperature、超时和历史数。
- TTS/STT 服务地址、GPT-SoVITS 路径、Whisper 模型和超时当前通过 `config.json` 修改。
- `npm run build` 产生可执行资源目录，但不是安装包。
- 当前没有自动更新和正式 Windows 安装器。

- [ ] **Step 2: 标记旧设计文档**

在旧控制台和旧音色联动文档顶部增加：

```md
> 状态：已被 2026-09-30 模型右键控制面板设计和 2026-09-10 角色人格设计取代，仅保留为历史记录。
```

- [ ] **Step 3: 增加工程脚本**

```json
{
  "scripts": {
    "dev": "electron-vite dev",
    "build": "electron-vite build",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "check": "npm run typecheck && npm run test && npm run build"
  }
}
```

- [ ] **Step 4: 清理 CSS 重复规则**

合并 `src/renderer/src/panel.css:49-60` 的两个 `.panel-header` 规则块；删除已无对应元素的 textarea 样式。

- [ ] **Step 5: 运行完整验证**

Run:

```powershell
npm run check
```

Expected:

- TypeScript 通过。
- 所有 Vitest 通过。
- electron-vite 构建通过。
- 仅允许已有 classic script 警告。

- [ ] **Step 6: 提交**

```powershell
git add README.md package.json docs/superpowers/specs src/renderer/src/panel.css
git commit -m "docs: align project guidance with current architecture"
```

---

## 推荐实施顺序

### Phase 1：立即消除数据丢失

任务：1、2。

检查点：

- 非若叶睦角色重启后历史保留。
- 在聊天输入框输入 `1-4` 不切换模型。
- 现有 121 个测试继续通过。

### Phase 2：持久化、配置和会话事务

任务：3、4、5。

检查点：

- 并发记忆写入不丢消息。
- 损坏记忆和配置会备份并可见恢复。
- 非法数值无法保存。
- 会话切换失败后旧聊天仍可用。
- 设置更新保留上下文。

### Phase 3：聊天请求和语音生命周期

任务：6、7、8、9。

检查点：

- 聊天事件严格按 requestId 隔离。
- 忙碌消息不落盘。
- 语音开关不被模型切换覆盖。
- STT 不并发、不无限等待。
- 麦克风释放竞态消失。
- TTS 进程失败快速反馈，退出有上限。

### Phase 4：生产与安全

任务：10、11。

检查点：

- 生产构建图标有效。
- 启动失败有可见错误。
- 非可信页面不能使用媒体权限或 preload IPC。
- 第二实例不会启动第二套服务。

### Phase 5：低风险清理

任务：12、13、14、15。

检查点：

- SSE 与音频边界测试通过。
- 死代码和重复映射减少。
- README、脚本和设计文档与当前实现一致。
- `npm run check` 全通过。

## 暂不实施的高风险项

- 将 `main/index.ts` 全面拆成多个服务和 IPC 模块。
- 将 `OutfitId` 改为封闭联合类型并改造所有 IPC。
- 给模型快速切换引入完整取消框架。
- 对记忆文件使用 append-only 数据库或 SQLite。
- 自动恢复 renderer 崩溃并循环 reload。
- 引入 Electron CSP 全量策略；当前先完成导航锁定和权限隔离。
- Git LFS、Windows 安装器、自动更新和 CI 发布流水线。

这些项目需要独立设计和更完整的集成测试，不与本轮正确性修复混合实施。

## 验证总标准

每阶段结束必须运行：

```powershell
npm run typecheck
npm run test
npm run build
```

涉及持久化的阶段还需手工验证：

1. 生成一段聊天历史并重启不同角色。
2. 同时触发语音开关和模型切换后重启。
3. 人为破坏测试目录中的 `memory.json` 和 `config.json`。
4. 检查备份文件存在、应用可启动且错误可见。
5. 确认没有明文 API Key 写入任何文件或日志。

涉及语音的阶段还需手工验证：

1. GPT-SoVITS 路径错误时快速显示错误。
2. 快速连续切换语音开关。
3. 快速按住并释放麦克风。
4. 两段录音紧邻触发。
5. 关闭应用时受管子进程退出。

涉及生产资源的阶段还需手工验证：

1. 使用 `electron-vite build` 后从 `out/` 启动。
2. 检查角色头像、聊天头像、模型清单和音频播放。
3. 确认透明窗口、鼠标穿透和右键面板正常。
