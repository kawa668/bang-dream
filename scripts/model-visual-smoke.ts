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
const MIN_ALPHA_PIXELS = 20_000
const MIN_OPAQUE_PIXELS = 10_000
const MIN_COLOR_PIXELS = 1_500
const MIN_BOUNDS_WIDTH = 120
const MIN_BOUNDS_HEIGHT = 320
const MAX_BOUNDS_WIDTH = 1_800
const MAX_BOUNDS_HEIGHT = 1_000

interface ManifestModel {
  id: string
  displayName: string
  modelJsonUrl: string
  expectedMotions: number
  expectedExpressions: number
}

interface RuntimeModelState {
  activeModel: string | null
  panelModel: string
  status: string
  actionButtonCount: number
  modelCount: number
  bounds: {
    x: number
    y: number
    width: number
    height: number
  } | null
  scale: number[] | null
  motionDefinitionCount: number | null
  expressionCount: number | null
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
  expressions: number | null
  modelWidth: number
  modelHeight: number
  alphaPixels: number
  opaquePixels: number
  colorPixels: number
  brightPixels: number
  pixelBounds: string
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
  let bounds = null
  let scale = null
  let motionDefinitionCount = null
  let expressionCount = null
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
      motionDefinitionCount = Object.keys(definitions).length
    }
    const expressions = model.internalModel?.settings?.expressions
      ?? model.internalModel?.json?.expressions
    if (Array.isArray(expressions)) expressionCount = expressions.length
  }
  return {
    activeModel: document.querySelector('[data-model-id].active')
      ?.getAttribute('data-model-id') ?? null,
    panelModel: document.querySelector('#panel-model')?.textContent?.trim() ?? '',
    status: document.querySelector('#panel-global-status')?.textContent?.trim() ?? '',
    actionButtonCount: document.querySelectorAll('#panel-action-groups .action-buttons button').length,
    modelCount,
    bounds,
    scale,
    motionDefinitionCount,
    expressionCount,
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
    const expectedMotions = Object.keys(modelJson.motions).length
    const expectedExpressions = modelJson.expressions.length
    if (expectedMotions <= 0 || expectedExpressions <= 0) {
      throw new Error(`${model.id}: expected non-empty motions and expressions`)
    }
    models.push({
      ...model,
      expectedMotions,
      expectedExpressions
    })
  }
  return models
}

async function waitForModel(
  page: CdpClient,
  modelId: string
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
        lastState.activeModel === modelId
        && lastState.panelModel === modelId
        && lastState.status.startsWith(`当前服装：${modelId}，`)
        && lastState.actionButtonCount > 0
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

async function captureScreenshotMetrics(page: CdpClient): Promise<ScreenshotMetrics> {
  const screenshot = await page.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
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
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      alphaPixels,
      opaquePixels,
      colorPixels,
      brightPixels,
      transparentPixels,
      bounds
    }
  })()`)
}

function assertVisibleMetrics(modelId: string, metrics: ScreenshotMetrics): void {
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

    for (const model of manifest) {
      await clickModelButton(page, model.id)
      const state = await waitForModel(page, model.id)
      await delay(FRAME_SETTLE_MS)
      const metrics = await captureScreenshotMetrics(page)
      assertVisibleMetrics(model.id, metrics)
      const action = await exerciseFirstAction(page, model.id)
      if (!state.bounds) throw new Error(`${model.id}: missing runtime bounds`)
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
        state.expressionCount === null
        || state.expressionCount !== model.expectedExpressions
      ) {
        throw new Error(
          `${model.id}: runtime expression metadata ${state.expressionCount} `
          + `did not match model.json ${model.expectedExpressions}`
        )
      }
      if (!metrics.bounds) throw new Error(`${model.id}: missing pixel bounds`)
      results.push({
        id: model.id,
        action,
        actionButtons: state.actionButtonCount,
        motionDefinitions: state.motionDefinitionCount,
        expressions: state.expressionCount,
        modelWidth: Math.round(state.bounds.width),
        modelHeight: Math.round(state.bounds.height),
        alphaPixels: metrics.alphaPixels,
        opaquePixels: metrics.opaquePixels,
        colorPixels: metrics.colorPixels,
        brightPixels: metrics.brightPixels,
        pixelBounds: `${metrics.bounds.width}x${metrics.bounds.height}`
      })
    }
  } finally {
    await instance.close()
    await removeTempUserData(userDataDir)
  }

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
  const minimumAlpha = Math.min(...results.map((result) => result.alphaPixels))
  const minimumOpaque = Math.min(...results.map((result) => result.opaquePixels))
  const minimumColor = Math.min(...results.map((result) => result.colorPixels))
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
