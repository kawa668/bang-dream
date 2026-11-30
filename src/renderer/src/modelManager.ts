import type { ModelDescriptor, OutfitId } from '../../shared/types'
import type { Live2DRenderer } from './live2d'
import { fetchModelManifest } from './models'

export class ModelManager {
  private descriptors = new Map<OutfitId, ModelDescriptor>()
  private current: OutfitId | null = null
  private switchSequence = 0

  constructor(private readonly renderer: Live2DRenderer) {}

  async init(preferredId: OutfitId | null = null): Promise<void> {
    const models = await fetchModelManifest()
    for (const model of models) this.descriptors.set(model.id, model)
    if (this.current !== null) return
    const initial = preferredId && this.descriptors.has(preferredId)
      ? preferredId
      : 'casual'
    await this.switchModel(initial)
  }

  async switchModel(id: OutfitId): Promise<boolean> {
    const descriptor = this.descriptors.get(id)
    if (!descriptor) throw new Error(`Unknown model: ${id}`)
    const sequence = ++this.switchSequence
    const applied = await this.renderer.load(
      descriptor.modelJsonUrl,
      () => sequence === this.switchSequence
    )
    if (applied) this.current = id
    return applied
  }

  getCurrent(): OutfitId | null {
    return this.current
  }
}
