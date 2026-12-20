import type { CharacterId } from '../../shared/characterTypes'
import type { RelationshipMemoryStorage } from './relationshipMemoryStore'
import {
  extractRelationshipCandidate,
  type RelationshipCandidate
} from './relationshipExtraction'

interface PendingTurn {
  characterId: CharacterId
  generation: number
  requestId: string
  candidate: RelationshipCandidate
  epoch: number
}

export class RelationshipTurnTracker {
  private readonly pending = new Map<string, PendingTurn>()
  private tail: Promise<void> = Promise.resolve()
  private epoch = 0

  constructor(
    private readonly store: RelationshipMemoryStorage,
    private readonly options: {
      isCurrent: (characterId: CharacterId, generation: number) => boolean
      onError: (error: unknown) => void
    }
  ) {}

  begin(input: {
    characterId: CharacterId
    generation: number
    requestId: string
    userText: string
  }): boolean {
    if (this.pending.has(input.requestId)) return false
    this.pending.set(input.requestId, {
      characterId: input.characterId,
      generation: input.generation,
      requestId: input.requestId,
      candidate: extractRelationshipCandidate(input.userText),
      epoch: this.epoch
    })
    return true
  }

  complete(requestId: string): void {
    const turn = this.pending.get(requestId)
    if (!turn) return
    this.pending.delete(requestId)

    const canCommit = (): boolean => (
      turn.epoch === this.epoch
      && this.options.isCurrent(turn.characterId, turn.generation)
    )
    if (!canCommit()) return

    const commit = (): Promise<void> => this.store.commit({
      characterId: turn.characterId,
      requestId: turn.requestId,
      candidate: turn.candidate,
      canCommit
    }).then(() => undefined).catch((error: unknown) => {
      try {
        this.options.onError(error)
      } catch {
        // Reporting must not reject the serialized commit tail.
      }
    })
    this.tail = this.tail.then(commit)
  }

  fail(requestId: string): void {
    this.pending.delete(requestId)
  }

  invalidate(): void {
    this.epoch += 1
    this.pending.clear()
  }

  async waitForIdle(): Promise<void> {
    let tail = this.tail
    for (;;) {
      await tail
      if (this.tail === tail) return
      tail = this.tail
    }
  }
}
