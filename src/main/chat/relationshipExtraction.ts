import type { CharacterRelationshipMemory } from '../../shared/relationshipMemory'

export interface RelationshipCandidate {
  preferredName?: string
  likes: string[]
  dislikes: string[]
  notes: string[]
}

const SENSITIVE = /api[_ -]?key|token|password|密码|密钥|身份证|银行卡|护照|病历|诊断|健康/iu

function clean(value: string): string | undefined {
  const result = value.trim().replace(/[。！？!?，,\s]+$/u, '')
  if (!isRetainedMemoryValue(result)) return undefined
  return result
}

export function isRetainedMemoryValue(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 120
    && !SENSITIVE.test(value)
}

function matches(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)]
    .map((match) => clean(match[1]))
    .filter((value): value is string => Boolean(value))
}

export function extractRelationshipCandidate(text: string): RelationshipCandidate {
  const preferredName = matches(
    text,
    /(?:以后)?(?:请)?叫我[：: ]*([^，。！？\n]{1,120})(?=[，。！？\n]|$)/gu
  )[0]
  return {
    ...(preferredName ? { preferredName } : {}),
    likes: matches(
      text,
      /我(?:真的|很|最)?喜欢[：: ]*([^，。！？\n]{1,120})(?=[，。！？\n]|$)/gu
    ),
    dislikes: matches(
      text,
      /我(?:真的|很|最)?不喜欢[：: ]*([^，。！？\n]{1,120})(?=[，。！？\n]|$)/gu
    ),
    notes: matches(text, /请记住[：: ]*([^\n]{1,120})(?=\n|$)/gu)
  }
}

function mergeList(current: string[], incoming: string[], limit: number): string[] {
  return [...new Set([...current, ...incoming])].slice(-limit)
}

function retainedValues(values: string[]): string[] {
  return values.filter(isRetainedMemoryValue)
}

export function mergeRelationshipCandidate(
  memory: CharacterRelationshipMemory,
  candidate: RelationshipCandidate,
  requestId: string,
  now: number
): CharacterRelationshipMemory {
  const preferredName = isRetainedMemoryValue(candidate.preferredName)
    ? candidate.preferredName
    : memory.preferredName
  return {
    completedTurns: memory.completedTurns + 1,
    lastCompletedRequestId: requestId,
    ...(preferredName ? { preferredName } : {}),
    likes: mergeList(memory.likes, retainedValues(candidate.likes), 12),
    dislikes: mergeList(memory.dislikes, retainedValues(candidate.dislikes), 12),
    notes: mergeList(memory.notes, retainedValues(candidate.notes), 6),
    updatedAt: now
  }
}
