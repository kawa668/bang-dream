import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  REPO_ROOT,
  createTempUserData,
  delay,
  evaluate,
  isInteractiveRendererState,
  launchProductionElectron,
  removeTempUserData,
  type CdpClient,
  type RendererState
} from './electronHarness'

const MODEL_SWITCH_TIMEOUT_MS = 15_000
const ACTION_TIMEOUT_MS = 5_000
const FRAME_SETTLE_MS = 180
const ITEM_FRAME_SETTLE_MS = 100
const FULL_MODE = process.argv.includes('--full')
const ITEM_SCREENSHOT_PADDING = 48
const ITEM_SCREENSHOT_SCALE = 0.5
const MIN_ALPHA_PIXELS = 20_000
const MIN_OPAQUE_PIXELS = 10_000
const MIN_COLOR_PIXELS = 1_500
const MIN_BOUNDS_WIDTH = 120
const MIN_BOUNDS_HEIGHT = 320
const MAX_BOUNDS_WIDTH = 1_800
const MAX_BOUNDS_HEIGHT = 1_000
const MIN_ITEM_ALPHA_PIXELS = 5_000
const MIN_ITEM_OPAQUE_PIXELS = 4_000
const MIN_ITEM_COLOR_PIXELS = 1_500
const MIN_ITEM_BRIGHT_PIXELS = 4_000
const MIN_ITEM_BOUNDS_WIDTH = 60
const MIN_ITEM_BOUNDS_HEIGHT = 150
const MOTION_PRIORITY_FORCE = 3

interface MotionGroupSpec {
  group: string
  count: number
}

interface ManifestModel {
  id: string
  displayName: string
  modelJsonUrl: string
  expectedMotions: number
  expectedMotionSpecs: number
  expectedMotionSpecsByGroup: MotionGroupSpec[]
  expectedExpressions: number
  expectedActionButtons: number
  expectedMotionKeys: string[]
}

interface RuntimeModelState {
  activeModel: string | null
  panelModel: string
  status: string
  actionButtonCount: number
  actionNames: string[]
  modelCount: number
  bounds: {
    x: number
    y: number
    width: number
    height: number
  } | null
  scale: number[] | null
  motionDefinitionCount: number | null
  motionSpecCount: number | null
  motionGroups: MotionGroupSpec[] | null
  expressionCount: number | null
  activeMotionGroup: string | null
  activeMotionIndex: number | null
  motionPlaying: boolean
  modelSwitchObserved: boolean
  viewportWidth: number
  viewportHeight: number
  webglLost: boolean
  fatalText: string | null
}

interface ScreenshotMetrics {
  width: number
  height: number
  alphaPixels: number
  opaquePixels: number
  colorPixels: number
  brightPixels: number
  transparentPixels: number
  webglLost: boolean
  fatalText: string | null
  bounds: {
    left: number
    top: number
    right: number
    bottom: number
    width: number
    height: number
  } | null
}

interface ModelResult {
  id: string
  action: string
  actionButtons: number
  motionDefinitions: number | null
  motionSpecs: number | null
  expressions: number | null
  appliedMotions: number
  appliedExpressions: number
  visualFrames: number
  minFrameAlpha: number | null
  minFrameOpaque: number | null
  minFrameColor: number | null
  modelWidth: number
  modelHeight: number
  alphaPixels: number
  opaquePixels: number
  colorPixels: number
  brightPixels: number
  pixelBounds: string
}

interface ScreenshotClip {
  x: number
  y: number
  width: number
  height: number
  scale: number
}

interface RuntimeMotionKey {
  group: string
  index: number
}

interface MotionApplyResult {
  started: boolean
  currentGroup: string | null
  currentIndex: number | null
  playing: boolean
  loaded: boolean
  error: string | null
}

interface ExpressionApplyResult {
  applied: boolean
  currentIndex: number
  loaded: boolean
  error: string | null
}

interface FullExerciseResult {
  appliedMotions: number
  appliedExpressions: number
  visualFrames: number
  minFrameAlpha: number
  minFrameOpaque: number
  minFrameColor: number
}

const READ_RUNTIME_MODEL_STATE = String.raw`(() => {
  const canvas = document.querySelector('#live2d-canvas')
  const gl = canvas?.getContext('webgl2') || canvas?.getContext('webgl')
  let modelCount = 0
  let model = null
  if (window.PIXI?.Ticker?.shared?._head) {
    let node = window.PIXI.Ticker.shared._head
    while (node) {
      if (node.context?.constructor?.name === 'Live2DModel') {
        modelCount += 1
        model = node.context
      }
      node = node.next
    }
  }
  let modelSwitchObserved = false
  if (
    model
    && window.__modelVisualSmokeSwitchPending === true
    && model !== window.__modelVisualSmokeModelBeforeSwitch
  ) {
    window.__modelVisualSmokeSwitchObserved = true
    window.__modelVisualSmokeSwitchPending = false
  }
  if (window.__modelVisualSmokeSwitchPending === true) {
    modelSwitchObserved = false
  } else {
    modelSwitchObserved = Boolean(window.__modelVisualSmokeSwitchObserved)
  }
  let bounds = null
  let scale = null
  let motionDefinitionCount = null
  let motionSpecCount = null
  let motionGroups = null
  let expressionCount = null
  let activeMotionGroup = null
  let activeMotionIndex = null
  let motionPlaying = false
  Object.defineProperty(window, '__modelVisualSmokeModel', {
    value: model,
    writable: true,
    configurable: true
  })
  if (model) {
    const rect = model.getBounds()
    bounds = {
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height
    }
    scale = [model.scale.x, model.scale.y]
    const definitions = model.internalModel?.motionManager?.definitions
      ?? model.internalModel?.motionManager?.motionGroups
    if (definitions && typeof definitions === 'object') {
      const entries = Object.entries(definitions)
      motionDefinitionCount = entries.length
      if (entries.every(([, groups]) => Array.isArray(groups))) {
        motionGroups = entries
          .map(([group, groups]) => ({ group, count: groups.length }))
          .sort((left, right) => (
            left.group < right.group ? -1 : left.group > right.group ? 1 : 0
          ))
        motionSpecCount = motionGroups.reduce((total, item) => total + item.count, 0)
      }
    }
    const expressions = model.internalModel?.motionManager?.expressionManager?.definitions
      ?? model.internalModel?.settings?.expressions
      ?? model.internalModel?.json?.expressions
    if (Array.isArray(expressions)) expressionCount = expressions.length
    const motionManager = model.internalModel?.motionManager
    const motionState = motionManager?.state
    if (typeof motionState?.currentGroup === 'string') {
      activeMotionGroup = motionState.currentGroup
    }
    if (Number.isInteger(motionState?.currentIndex)) {
      activeMotionIndex = motionState.currentIndex
    }
    motionPlaying = Boolean(motionManager?.playing)
  }
  return {
    activeModel: document.querySelector('[data-model-id].active')
      ?.getAttribute('data-model-id') ?? null,
    panelModel: document.querySelector('#panel-model')?.textContent?.trim() ?? '',
    status: document.querySelector('#panel-global-status')?.textContent?.trim() ?? '',
    actionButtonCount: document.querySelectorAll('#panel-action-groups .action-buttons button').length,
    actionNames: [...document.querySelectorAll('#panel-action-groups .action-buttons button')]
      .map((button) => button.textContent?.trim() ?? '')
      .sort(),
    modelCount,
    bounds,
    scale,
    motionDefinitionCount,
    motionSpecCount,
    motionGroups,
    expressionCount,
    activeMotionGroup,
    activeMotionIndex,
    motionPlaying,
    modelSwitchObserved,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    webglLost: gl ? gl.isContextLost() : true,
    fatalText: document.querySelector('.fatal-error')?.textContent?.trim() || null
  }
})()`

async function readManifest(): Promise<ManifestModel[]> {
  const manifestPath = join(
    REPO_ROOT,
    'src',
    'renderer',
    'public',
    'models',
    'manifest.json'
  )
  const raw = JSON.parse(await readFile(manifestPath, 'utf8')) as unknown
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error('Model manifest must be a non-empty array')
  }
  const parsed = raw.map((entry, index) => {
    if (
      typeof entry !== 'object'
      || entry === null
      || typeof (entry as Record<string, unknown>).id !== 'string'
      || typeof (entry as Record<string, unknown>).displayName !== 'string'
      || typeof (entry as Record<string, unknown>).modelJsonUrl !== 'string'
    ) {
      throw new Error(`Invalid model manifest entry at index ${index}`)
    }
    const model = entry as Record<string, unknown>
    return {
      id: model.id as string,
      displayName: model.displayName as string,
      modelJsonUrl: model.modelJsonUrl as string
    }
  })
  const models: ManifestModel[] = []
  for (const model of parsed) {
    const modelJsonPath = join(
      REPO_ROOT,
      'src',
      'renderer',
      'public',
      model.modelJsonUrl
    )
    const modelJson = JSON.parse(await readFile(modelJsonPath, 'utf8')) as {
      motions?: unknown
      expressions?: unknown
    }
    if (
      typeof modelJson.motions !== 'object'
      || modelJson.motions === null
      || Array.isArray(modelJson.motions)
    ) {
      throw new Error(`${model.id}: model.json motions must be a record`)
    }
    if (!Array.isArray(modelJson.expressions)) {
      throw new Error(`${model.id}: model.json expressions must be an array`)
    }
    const motionEntries = Object.entries(modelJson.motions)
    const expectedMotionSpecsByGroup: MotionGroupSpec[] = []
    let expectedMotionSpecs = 0
    for (const [group, entries] of motionEntries) {
      if (!Array.isArray(entries)) {
        throw new Error(`${model.id}: motion group ${group} must be an array`)
      }
      expectedMotionSpecsByGroup.push({ group, count: entries.length })
      expectedMotionSpecs += entries.length
    }
    expectedMotionSpecsByGroup.sort((left, right) => (
      left.group < right.group ? -1 : left.group > right.group ? 1 : 0
    ))
    const expectedMotionKeys = motionEntries.map(([group]) => group).sort()
    const expectedActionButtons = expectedMotionKeys
      .filter((group) => group !== 'idle' && group !== 'tap_body')
      .length
    const expectedMotions = expectedMotionKeys.length
    const expectedExpressions = modelJson.expressions.length
    if (expectedMotions <= 0 || expectedExpressions <= 0) {
      throw new Error(`${model.id}: expected non-empty motions and expressions`)
    }
    models.push({
      ...model,
      expectedMotions,
      expectedMotionSpecs,
      expectedMotionSpecsByGroup,
      expectedExpressions,
      expectedActionButtons,
      expectedMotionKeys
    })
  }
  return models
}

async function waitForModel(
  page: CdpClient,
  modelId: string,
  expectedActionNames: string[]
): Promise<RuntimeModelState> {
  const deadline = Date.now() + MODEL_SWITCH_TIMEOUT_MS
  let lastState: RuntimeModelState | null = null
  let lastError = ''
  while (Date.now() < deadline) {
    try {
      lastState = await evaluate<RuntimeModelState>(page, READ_RUNTIME_MODEL_STATE)
      if (lastState.fatalText) {
        throw new Error(`Renderer fatal error: ${lastState.fatalText}`)
      }
      if (
        lastState.modelSwitchObserved
        && lastState.activeModel === modelId
        && lastState.panelModel === modelId
        && JSON.stringify(lastState.actionNames)
          === JSON.stringify(expectedActionNames)
        && lastState.modelCount === 1
        && lastState.bounds !== null
        && lastState.bounds.width > 0
        && lastState.bounds.height > 0
        && !lastState.webglLost
      ) {
        return lastState
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Renderer fatal')) {
        throw error
      }
      lastError = error instanceof Error ? error.message : String(error)
    }
    await delay(100)
  }
  throw new Error(
    `Timed out switching to ${modelId}; last=${JSON.stringify(lastState)}`
    + (lastError ? `; error=${lastError}` : '')
  )
}

async function prepareRuntimeModelSwitch(page: CdpClient): Promise<void> {
  await evaluate<boolean>(page, `(() => {
    window.__modelVisualSmokeModelBeforeSwitch = window.__modelVisualSmokeModel ?? null
    window.__modelVisualSmokeSwitchObserved = false
    window.__modelVisualSmokeSwitchPending = true
    return true
  })()`)
}

async function clickModelButton(page: CdpClient, modelId: string): Promise<void> {
  const clicked = await evaluate<boolean>(page, `(() => {
    const button = [...document.querySelectorAll('[data-model-id]')]
      .find((candidate) => candidate.getAttribute('data-model-id') === ${JSON.stringify(modelId)})
    if (!button) return false
    button.click()
    return true
  })()`)
  if (!clicked) throw new Error(`Model button not found: ${modelId}`)
}

function buildItemScreenshotClip(
  state: RuntimeModelState,
  modelId: string
): ScreenshotClip {
  if (!state.bounds) throw new Error(`${modelId}: missing runtime bounds`)
  if (!Number.isFinite(state.viewportWidth) || !Number.isFinite(state.viewportHeight)) {
    throw new Error(`${modelId}: invalid runtime viewport`)
  }
  const left = Math.max(
    0,
    Math.floor(state.bounds.x - ITEM_SCREENSHOT_PADDING)
  )
  const top = Math.max(
    0,
    Math.floor(state.bounds.y - ITEM_SCREENSHOT_PADDING)
  )
  const right = Math.min(
    state.viewportWidth,
    Math.ceil(state.bounds.x + state.bounds.width + ITEM_SCREENSHOT_PADDING)
  )
  const bottom = Math.min(
    state.viewportHeight,
    Math.ceil(state.bounds.y + state.bounds.height + ITEM_SCREENSHOT_PADDING)
  )
  const width = right - left
  const height = bottom - top
  if (width <= 0 || height <= 0) {
    throw new Error(`${modelId}: runtime bounds do not intersect the viewport`)
  }
  return {
    x: left,
    y: top,
    width,
    height,
    scale: ITEM_SCREENSHOT_SCALE
  }
}

async function captureScreenshotMetrics(
  page: CdpClient,
  clip?: ScreenshotClip
): Promise<ScreenshotMetrics> {
  const screenshot = await page.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false,
    ...(clip ? { clip } : {})
  }) as { data?: string }
  if (!screenshot.data) throw new Error('CDP did not return screenshot data')
  const dataUrl = `data:image/png;base64,${screenshot.data}`
  return evaluate<ScreenshotMetrics>(page, `(async () => {
    const image = new Image()
    image.src = ${JSON.stringify(dataUrl)}
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('2D canvas unavailable for screenshot analysis')
    context.drawImage(image, 0, 0)
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
    const pixels = imageData.data
    let alphaPixels = 0
    let opaquePixels = 0
    let colorPixels = 0
    let brightPixels = 0
    let transparentPixels = 0
    let left = canvas.width
    let top = canvas.height
    let right = -1
    let bottom = -1
    for (let index = 0; index < pixels.length; index += 4) {
      const alpha = pixels[index + 3]
      if (alpha < 16) {
        transparentPixels += 1
        continue
      }
      alphaPixels += 1
      const pixelIndex = index / 4
      const x = pixelIndex % canvas.width
      const y = Math.floor(pixelIndex / canvas.width)
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      if (y > bottom) bottom = y
      if (alpha < 128) continue
      opaquePixels += 1
      const red = pixels[index]
      const green = pixels[index + 1]
      const blue = pixels[index + 2]
      const maximum = Math.max(red, green, blue)
      const minimum = Math.min(red, green, blue)
      if (maximum - minimum >= 16) colorPixels += 1
      if (maximum >= 48) brightPixels += 1
    }
    canvas.width = 1
    canvas.height = 1
    const bounds = right >= left && bottom >= top
      ? {
          left,
          top,
          right,
          bottom,
          width: right - left + 1,
          height: bottom - top + 1
        }
      : null
    const liveCanvas = document.querySelector('#live2d-canvas')
    const gl = liveCanvas?.getContext('webgl2') || liveCanvas?.getContext('webgl')
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      alphaPixels,
      opaquePixels,
      colorPixels,
      brightPixels,
      transparentPixels,
      webglLost: gl ? gl.isContextLost() : true,
      fatalText: document.querySelector('.fatal-error')?.textContent?.trim() || null,
      bounds
    }
  })()`)
}

function assertVisibleMetrics(modelId: string, metrics: ScreenshotMetrics): void {
  if (metrics.webglLost) throw new Error(`${modelId}: WebGL context was lost`)
  if (metrics.fatalText) {
    throw new Error(`${modelId}: renderer fatal error: ${metrics.fatalText}`)
  }
  if (!metrics.bounds) {
    throw new Error(`${modelId}: screenshot contains no visible pixels`)
  }
  if (
    metrics.alphaPixels < MIN_ALPHA_PIXELS
    || metrics.opaquePixels < MIN_OPAQUE_PIXELS
    || metrics.colorPixels < MIN_COLOR_PIXELS
    || metrics.brightPixels < MIN_ALPHA_PIXELS
  ) {
    throw new Error(
      `${modelId}: screenshot metrics below visibility threshold: ${JSON.stringify(metrics)}`
    )
  }
  if (
    metrics.bounds.width < MIN_BOUNDS_WIDTH
    || metrics.bounds.height < MIN_BOUNDS_HEIGHT
    || metrics.bounds.width > MAX_BOUNDS_WIDTH
    || metrics.bounds.height > MAX_BOUNDS_HEIGHT
  ) {
    throw new Error(
      `${modelId}: unexpected rendered bounds ${JSON.stringify(metrics.bounds)}`
    )
  }
}

function assertItemFrameMetrics(
  itemLabel: string,
  metrics: ScreenshotMetrics
): void {
  if (metrics.webglLost) throw new Error(`${itemLabel}: WebGL context was lost`)
  if (metrics.fatalText) {
    throw new Error(`${itemLabel}: renderer fatal error: ${metrics.fatalText}`)
  }
  if (!metrics.bounds) {
    throw new Error(`${itemLabel}: frame contains no visible pixels`)
  }
  if (
    metrics.alphaPixels < MIN_ITEM_ALPHA_PIXELS
    || metrics.opaquePixels < MIN_ITEM_OPAQUE_PIXELS
    || metrics.colorPixels < MIN_ITEM_COLOR_PIXELS
    || metrics.brightPixels < MIN_ITEM_BRIGHT_PIXELS
  ) {
    throw new Error(
      `${itemLabel}: frame metrics below visibility threshold: ${JSON.stringify(metrics)}`
    )
  }
  if (
    metrics.bounds.width < MIN_ITEM_BOUNDS_WIDTH
    || metrics.bounds.height < MIN_ITEM_BOUNDS_HEIGHT
  ) {
    throw new Error(
      `${itemLabel}: unexpected rendered bounds ${JSON.stringify(metrics.bounds)}`
    )
  }
}

async function exerciseFirstAction(
  page: CdpClient,
  modelId: string
): Promise<string> {
  const action = await evaluate<string | null>(page, `(() => {
    const first = document.querySelector('#panel-action-groups .action-buttons button')
    const label = first?.textContent?.trim() ?? ''
    if (!first || !label) return null
    first.click()
    return label
  })()`)
  if (!action) throw new Error(`${modelId}: no action button available`)
  const deadline = Date.now() + ACTION_TIMEOUT_MS
  let lastStatus = ''
  while (Date.now() < deadline) {
    lastStatus = await evaluate<string>(
      page,
      `document.querySelector('#panel-global-status')?.textContent?.trim() ?? ''`
    )
    if (lastStatus === `动作：${action}`) return action
    await delay(50)
  }
  throw new Error(
    `${modelId}: action ${action} was not accepted; status=${JSON.stringify(lastStatus)}`
  )
}

function assertManifestMetadata(
  model: ManifestModel,
  state: RuntimeModelState
): void {
  if (
    state.motionDefinitionCount === null
    || state.motionDefinitionCount !== model.expectedMotions
  ) {
    throw new Error(
      `${model.id}: runtime motion definitions ${state.motionDefinitionCount} `
      + `did not match model.json ${model.expectedMotions}`
    )
  }
  if (
    state.motionSpecCount === null
    || state.motionSpecCount !== model.expectedMotionSpecs
  ) {
    throw new Error(
      `${model.id}: runtime motion specs ${state.motionSpecCount} `
      + `did not match model.json ${model.expectedMotionSpecs}`
    )
  }
  if (
    state.motionGroups === null
    || JSON.stringify(state.motionGroups)
      !== JSON.stringify(model.expectedMotionSpecsByGroup)
  ) {
    throw new Error(
      `${model.id}: runtime motion groups did not match model.json: `
      + `runtime=${JSON.stringify(state.motionGroups)}, `
      + `expected=${JSON.stringify(model.expectedMotionSpecsByGroup)}`
    )
  }
  if (
    state.expressionCount === null
    || state.expressionCount !== model.expectedExpressions
  ) {
    throw new Error(
      `${model.id}: runtime expressions ${state.expressionCount} `
      + `did not match model.json ${model.expectedExpressions}`
    )
  }
  if (state.actionButtonCount !== model.expectedActionButtons) {
    throw new Error(
      `${model.id}: action button count ${state.actionButtonCount} `
      + `did not match model.json ${model.expectedActionButtons}`
    )
  }
}

async function applyRuntimeMotion(
  page: CdpClient,
  motion: RuntimeMotionKey
): Promise<MotionApplyResult> {
  return evaluate<MotionApplyResult>(page, `(async () => {
    const group = ${JSON.stringify(motion.group)}
    const index = ${motion.index}
    const model = window.__modelVisualSmokeModel
    const manager = model?.internalModel?.motionManager
    if (!model || !manager) {
      return {
        started: false,
        currentGroup: null,
        currentIndex: null,
        playing: false,
        loaded: false,
        error: 'runtime Live2DModel or motionManager unavailable'
      }
    }
    try {
      if (typeof manager.stopAllMotions === 'function') manager.stopAllMotions()
      const started = await model.motion(group, index, ${MOTION_PRIORITY_FORCE})
      const state = manager.state ?? {}
      const currentGroup = typeof state.currentGroup === 'string'
        ? state.currentGroup
        : null
      const currentIndex = Number.isInteger(state.currentIndex)
        ? state.currentIndex
        : null
      const groupEntries = manager.motionGroups
        && Object.prototype.hasOwnProperty.call(manager.motionGroups, group)
        ? manager.motionGroups[group]
        : null
      return {
        started: Boolean(started),
        currentGroup,
        currentIndex,
        playing: Boolean(manager.playing),
        loaded: Array.isArray(groupEntries) && groupEntries[index] != null,
        error: null
      }
    } catch (error) {
      return {
        started: false,
        currentGroup: null,
        currentIndex: null,
        playing: false,
        loaded: false,
        error: String(error?.message ?? error)
      }
    }
  })()`)
}

function assertRuntimeMotionApplied(
  label: string,
  motion: RuntimeMotionKey,
  result: MotionApplyResult
): void {
  if (result.error) throw new Error(`${label}: motion error: ${result.error}`)
  if (
    !result.started
    || !result.loaded
    || !result.playing
    || result.currentGroup !== motion.group
    || result.currentIndex !== motion.index
  ) {
    throw new Error(`${label}: motion did not start cleanly: ${JSON.stringify(result)}`)
  }
}

async function applyRuntimeExpression(
  page: CdpClient,
  index: number
): Promise<ExpressionApplyResult> {
  return evaluate<ExpressionApplyResult>(page, `(async () => {
    const index = ${index}
    const model = window.__modelVisualSmokeModel
    const manager = model?.internalModel?.motionManager?.expressionManager
    if (!model || !manager) {
      return {
        applied: false,
        currentIndex: -1,
        loaded: false,
        error: 'runtime expressionManager unavailable'
      }
    }
    try {
      const applied = await model.expression(index)
      const expressions = Array.isArray(manager.expressions)
        ? manager.expressions
        : []
      return {
        applied: Boolean(applied),
        currentIndex: expressions.indexOf(manager.currentExpression),
        loaded: expressions[index] != null,
        error: null
      }
    } catch (error) {
      return {
        applied: false,
        currentIndex: -1,
        loaded: false,
        error: String(error?.message ?? error)
      }
    }
  })()`)
}

function assertRuntimeExpressionApplied(
  label: string,
  index: number,
  result: ExpressionApplyResult
): void {
  if (result.error) throw new Error(`${label}: expression error: ${result.error}`)
  if (
    !result.applied
    || !result.loaded
    || result.currentIndex !== index
  ) {
    throw new Error(
      `${label}: expression did not apply cleanly: ${JSON.stringify(result)}`
    )
  }
}

async function exerciseFullModel(
  page: CdpClient,
  model: ManifestModel,
  state: RuntimeModelState
): Promise<FullExerciseResult> {
  const clip = buildItemScreenshotClip(state, model.id)
  let appliedMotions = 0
  let appliedExpressions = 0
  let visualFrames = 0
  let minFrameAlpha = Number.POSITIVE_INFINITY
  let minFrameOpaque = Number.POSITIVE_INFINITY
  let minFrameColor = Number.POSITIVE_INFINITY

  const inspectFrame = async (label: string): Promise<void> => {
    await delay(ITEM_FRAME_SETTLE_MS)
    const metrics = await captureScreenshotMetrics(page, clip)
    assertItemFrameMetrics(label, metrics)
    visualFrames += 1
    minFrameAlpha = Math.min(minFrameAlpha, metrics.alphaPixels)
    minFrameOpaque = Math.min(minFrameOpaque, metrics.opaquePixels)
    minFrameColor = Math.min(minFrameColor, metrics.colorPixels)
  }

  for (const groupSpec of model.expectedMotionSpecsByGroup) {
    for (let index = 0; index < groupSpec.count; index += 1) {
      const motion = { group: groupSpec.group, index }
      const label = `${model.id} motion ${groupSpec.group}[${index}]`
      const result = await applyRuntimeMotion(page, motion)
      assertRuntimeMotionApplied(label, motion, result)
      await inspectFrame(label)
      appliedMotions += 1
    }
  }

  for (let index = 0; index < model.expectedExpressions; index += 1) {
    const label = `${model.id} expression[${index}]`
    const result = await applyRuntimeExpression(page, index)
    assertRuntimeExpressionApplied(label, index, result)
    await inspectFrame(label)
    appliedExpressions += 1
  }

  return {
    appliedMotions,
    appliedExpressions,
    visualFrames,
    minFrameAlpha,
    minFrameOpaque,
    minFrameColor
  }
}

async function run(): Promise<string> {
  const manifest = await readManifest()
  const userDataDir = await createTempUserData('live2d-model-visual-smoke-')
  const instance = await launchProductionElectron({ userDataDir })
  const results: ModelResult[] = []
  try {
    const page = await instance.connectRenderer()
    const initialState = await instance.waitForRendererState(
      page,
      isInteractiveRendererState
    )
    if (initialState.modelButtonCount !== manifest.length) {
      throw new Error(
        `Expected ${manifest.length} model buttons, received ${initialState.modelButtonCount}`
      )
    }
    await evaluate<RuntimeModelState>(page, READ_RUNTIME_MODEL_STATE)

    for (const model of manifest) {
      await prepareRuntimeModelSwitch(page)
      await clickModelButton(page, model.id)
      const expectedActionNames = model.expectedMotionKeys
        .filter((group) => group !== 'idle' && group !== 'tap_body')
        .sort()
      const state = await waitForModel(page, model.id, expectedActionNames)
      assertManifestMetadata(model, state)
      await delay(FRAME_SETTLE_MS)
      const metrics = await captureScreenshotMetrics(page)
      assertVisibleMetrics(model.id, metrics)
      const action = await exerciseFirstAction(page, model.id)
      if (!state.bounds) throw new Error(`${model.id}: missing runtime bounds`)
      if (!metrics.bounds) throw new Error(`${model.id}: missing pixel bounds`)
      const full = FULL_MODE
        ? await exerciseFullModel(page, model, state)
        : null
      results.push({
        id: model.id,
        action,
        actionButtons: state.actionButtonCount,
        motionDefinitions: state.motionDefinitionCount,
        motionSpecs: state.motionSpecCount,
        expressions: state.expressionCount,
        appliedMotions: full?.appliedMotions ?? 1,
        appliedExpressions: full?.appliedExpressions ?? 0,
        visualFrames: full?.visualFrames ?? 1,
        minFrameAlpha: full?.minFrameAlpha ?? metrics.alphaPixels,
        minFrameOpaque: full?.minFrameOpaque ?? metrics.opaquePixels,
        minFrameColor: full?.minFrameColor ?? metrics.colorPixels,
        modelWidth: Math.round(state.bounds.width),
        modelHeight: Math.round(state.bounds.height),
        alphaPixels: metrics.alphaPixels,
        opaquePixels: metrics.opaquePixels,
        colorPixels: metrics.colorPixels,
        brightPixels: metrics.brightPixels,
        pixelBounds: `${metrics.bounds.width}x${metrics.bounds.height}`
      })
      if (FULL_MODE && full) {
        console.log(
          `${model.id}: full exercise complete; motions=${full.appliedMotions}/`
          + `${model.expectedMotionSpecs}, expressions=${full.appliedExpressions}/`
          + `${model.expectedExpressions}, frames=${full.visualFrames}, `
          + `minFrame=${full.minFrameAlpha}/${full.minFrameOpaque}/${full.minFrameColor}`
        )
      }
    }
  } finally {
    await instance.close()
    await removeTempUserData(userDataDir)
  }

  if (!FULL_MODE) {
    for (const result of results) {
      console.log(
        `${result.id}: pixels=${result.alphaPixels}, opaque=${result.opaquePixels}, `
        + `color=${result.colorPixels}, bright=${result.brightPixels}, `
        + `bbox=${result.pixelBounds}, model=${result.modelWidth}x${result.modelHeight}, `
        + `actions=${result.actionButtons}, motions=${result.motionDefinitions}, `
        + `expressions=${result.expressions}, `
        + `action=${result.action}`
      )
    }
  }
  const minimumAlpha = Math.min(...results.map((result) => result.alphaPixels))
  const minimumOpaque = Math.min(...results.map((result) => result.opaquePixels))
  const minimumColor = Math.min(...results.map((result) => result.colorPixels))
  if (FULL_MODE) {
    const minimumFrameAlpha = Math.min(
      ...results.map((result) => result.minFrameAlpha ?? Number.POSITIVE_INFINITY)
    )
    const minimumFrameOpaque = Math.min(
      ...results.map((result) => result.minFrameOpaque ?? Number.POSITIVE_INFINITY)
    )
    const minimumFrameColor = Math.min(
      ...results.map((result) => result.minFrameColor ?? Number.POSITIVE_INFINITY)
    )
    const motionGroups = results.reduce(
      (total, result) => total + (result.motionDefinitions ?? 0),
      0
    )
    const motionSpecs = results.reduce(
      (total, result) => total + (result.motionSpecs ?? 0),
      0
    )
    const appliedMotions = results.reduce(
      (total, result) => total + result.appliedMotions,
      0
    )
    const expressions = results.reduce(
      (total, result) => total + (result.expressions ?? 0),
      0
    )
    const appliedExpressions = results.reduce(
      (total, result) => total + result.appliedExpressions,
      0
    )
    const visualFrames = results.reduce(
      (total, result) => total + result.visualFrames,
      0
    )
    return (
      `Full model visual smoke passed: models=${results.length}, `
      + `motionGroups=${motionGroups}, motions=${appliedMotions}/${motionSpecs}, `
      + `expressions=${appliedExpressions}/${expressions}, `
      + `visualFrames=${visualFrames}, minFrameAlpha=${minimumFrameAlpha}, `
      + `minFrameOpaque=${minimumFrameOpaque}, `
      + `minFrameColor=${minimumFrameColor}, allActions=true, tempCleaned=true`
    )
  }
  return (
    `Model visual smoke passed: models=${results.length}, `
    + `minAlpha=${minimumAlpha}, minOpaque=${minimumOpaque}, `
    + `minColor=${minimumColor}, allActions=true, tempCleaned=true`
  )
}

void run()
  .then((summary) => {
    console.log(summary)
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error))
    process.exitCode = 1
  })
