import type { ModelDescriptor, OutfitId } from '../../shared/types'
import type { CharacterId } from '../../shared/characterTypes'
import {
  DEFAULT_MODEL_FOR_CHARACTER,
  characterFamilyForCharacter,
  characterFamilyForModel,
  type CharacterFamily
} from '../../shared/characterFamilies'
import type { Live2DRenderer } from './live2d'
import { fetchModelManifest } from './models'

export type ModelSwitchOutcome<T> =
  | { status: 'committed'; value: T; isLatest: boolean }
  | {
    status: 'failed'
    error: unknown
    rollbackError?: unknown
    isLatest: boolean
  }
  | { status: 'superseded' }

export interface ModelInitOptions<T> {
  characterId?: CharacterId | null
  commit?: (id: OutfitId) => Promise<T>
}

export interface ModelInitResult<T = unknown> {
  model: OutfitId
  fallbackFrom: OutfitId | null
  commitResult?: T
}

function defaultCharacterForFamily(family: CharacterFamily): CharacterId {
  if (family === 'anon') return 'anon'
  if (family === 'sakiko') return 'sakiko-white'
  return 'mutsumi'
}

export function buildModelLoadOrder(
  models: readonly ModelDescriptor[],
  preferredId: OutfitId | null,
  characterId: CharacterId | null = null
): OutfitId[] {
  const descriptors = new Map(models.map((model) => [model.id, model]))
  const family = characterId
    ? characterFamilyForCharacter(characterId)
    : preferredId
      ? characterFamilyForModel(preferredId)
      : 'mutsumi'
  const order: OutfitId[] = []
  const add = (id: OutfitId | undefined): void => {
    if (!id || order.includes(id) || !descriptors.has(id)) return
    if (characterFamilyForModel(id) !== family) return
    order.push(id)
  }

  add(preferredId ?? undefined)
  add(DEFAULT_MODEL_FOR_CHARACTER[
    characterId ?? defaultCharacterForFamily(family)
  ])
  for (const model of models) add(model.id)
  return order
}

export class ModelManager {
  private descriptors = new Map<OutfitId, ModelDescriptor>()
  private current: OutfitId | null = null
  private rendered: OutfitId | null = null
  private switchSequence = 0
  private pendingSwitches = 0

  constructor(private readonly renderer: Live2DRenderer) {}

  async init<T = unknown>(
    preferredId: OutfitId | null = null,
    options: ModelInitOptions<T> = {}
  ): Promise<ModelInitResult<T>> {
    const models = await fetchModelManifest()
    for (const model of models) this.descriptors.set(model.id, model)
    if (this.current !== null) {
      return { model: this.current, fallbackFrom: null }
    }
    const candidates = buildModelLoadOrder(
      models,
      preferredId,
      options.characterId ?? null
    )
    if (candidates.length === 0) {
      throw new Error('当前角色没有可加载的模型')
    }

    const sequence = ++this.switchSequence
    let lastError: unknown = null
    for (const id of candidates) {
      const descriptor = this.descriptors.get(id)
      if (!descriptor) continue
      let applied: boolean
      try {
        applied = await this.renderer.load(
          descriptor.modelJsonUrl,
          () => sequence === this.switchSequence
        )
      } catch (error) {
        lastError = error
        continue
      }
      if (!applied) {
        if (sequence !== this.switchSequence && this.current) {
          return { model: this.current, fallbackFrom: null }
        }
        lastError = new Error(`模型未能加载：${id}`)
        continue
      }
      if (sequence !== this.switchSequence) {
        if (this.current) return { model: this.current, fallbackFrom: null }
        continue
      }

      this.rendered = id
      let commitResult: T | undefined
      if (id !== preferredId && options.commit) {
        try {
          commitResult = await options.commit(id)
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          throw new Error(`模型回退提交失败：${message}`, { cause: error })
        }
      }
      this.current = id
      return {
        model: id,
        fallbackFrom: preferredId !== null && preferredId !== id
          ? preferredId
          : null,
        ...(commitResult === undefined ? {} : { commitResult })
      }
    }
    throw lastError instanceof Error
      ? lastError
      : new Error('当前角色没有可加载的模型')
  }

  async switchModel<T>(
    id: OutfitId,
    commit: (id: OutfitId) => Promise<T>
  ): Promise<ModelSwitchOutcome<T>> {
    const descriptor = this.descriptors.get(id)
    if (!descriptor) throw new Error(`Unknown model: ${id}`)
    this.pendingSwitches += 1
    let outcome: ModelSwitchOutcome<T>
    try {
      outcome = await this.performSwitch(descriptor, id, commit)
    } catch (error) {
      outcome = { status: 'failed', error, isLatest: true }
    } finally {
      this.pendingSwitches -= 1
    }

    const rollbackError = this.pendingSwitches === 0
      ? await this.reconcileIfIdle()
      : null
    if (outcome.status === 'failed' && outcome.isLatest && rollbackError) {
      return { ...outcome, rollbackError }
    }
    return outcome
  }

  getCurrent(): OutfitId | null {
    return this.current
  }

  private async performSwitch<T>(
    descriptor: ModelDescriptor,
    id: OutfitId,
    commit: (id: OutfitId) => Promise<T>
  ): Promise<ModelSwitchOutcome<T>> {
    const sequence = ++this.switchSequence
    let applied: boolean
    try {
      applied = await this.renderer.load(
        descriptor.modelJsonUrl,
        () => sequence === this.switchSequence
      )
    } catch (error) {
      return { status: 'failed', error, isLatest: sequence === this.switchSequence }
    }
    if (!applied || sequence !== this.switchSequence) {
      return { status: 'superseded' }
    }
    this.rendered = id

    let value: T
    try {
      value = await commit(id)
    } catch (error) {
      return {
        status: 'failed',
        error,
        isLatest: sequence === this.switchSequence
      }
    }

    this.current = id
    return {
      status: 'committed',
      value,
      isLatest: sequence === this.switchSequence
    }
  }

  private async reconcileIfIdle(): Promise<unknown> {
    if (this.pendingSwitches !== 0) return null
    const fallback = this.current
    if (!fallback || this.rendered === fallback) return null
    const descriptor = this.descriptors.get(fallback)
    if (!descriptor) return new Error(`Unknown rollback model: ${fallback}`)

    const sequence = ++this.switchSequence
    try {
      const applied = await this.renderer.load(
        descriptor.modelJsonUrl,
        () => sequence === this.switchSequence
      )
      if (applied) this.rendered = fallback
      return null
    } catch (error) {
      return error
    }
  }
}
