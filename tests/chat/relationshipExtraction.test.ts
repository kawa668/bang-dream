import { describe, expect, it } from 'vitest'
import {
  extractRelationshipCandidate,
  mergeRelationshipCandidate
} from '../../src/main/chat/relationshipExtraction'
import { createEmptyRelationshipMemory } from '../../src/shared/relationshipMemory'

describe('relationship extraction', () => {
  it('extracts explicit names, preferences and requested notes only', () => {
    expect(extractRelationshipCandidate('以后叫我小羽。我喜欢吉他，请记住我们第一次排练。'))
      .toEqual({
        preferredName: '小羽',
        likes: ['吉他'],
        dislikes: [],
        notes: ['我们第一次排练']
      })
    expect(extractRelationshipCandidate('今天随便聊聊')).toEqual({
      likes: [], dislikes: [], notes: []
    })
  })

  it('rejects sensitive content and caps retained values', () => {
    expect(extractRelationshipCandidate('请记住我的密码是 secret')).toEqual({
      likes: [], dislikes: [], notes: []
    })
    const memory = createEmptyRelationshipMemory()
    const merged = mergeRelationshipCandidate(memory, {
      likes: ['吉他', '吉他'], dislikes: [], notes: []
    }, 'req-1', 100)
    expect(merged.likes).toEqual(['吉他'])
    expect(merged.completedTurns).toBe(1)
    expect(merged.lastCompletedRequestId).toBe('req-1')
    expect(merged.updatedAt).toBe(100)
  })

  it('keeps only the newest bounded entries and rejects overlong values', () => {
    const memory = {
      ...createEmptyRelationshipMemory(),
      likes: Array.from({ length: 12 }, (_, index) => `旧喜好-${index}`),
      dislikes: Array.from({ length: 12 }, (_, index) => `旧忌讳-${index}`),
      notes: Array.from({ length: 6 }, (_, index) => `旧记录-${index}`)
    }
    const merged = mergeRelationshipCandidate(memory, {
      likes: ['新喜好'], dislikes: ['新忌讳'], notes: ['新记录']
    }, 'req-cap', 200)
    expect(merged.likes).toHaveLength(12)
    expect(merged.likes[0]).toBe('旧喜好-1')
    expect(merged.likes.at(-1)).toBe('新喜好')
    expect(merged.dislikes[0]).toBe('旧忌讳-1')
    expect(merged.notes[0]).toBe('旧记录-1')
    expect(extractRelationshipCandidate(`请记住${'x'.repeat(121)}`).notes).toEqual([])
  })

  it('rejects sensitive direct candidate values at the merge boundary', () => {
    const memory = {
      ...createEmptyRelationshipMemory(),
      preferredName: '小羽',
      likes: ['吉他'],
      dislikes: ['吵闹'],
      notes: ['旧记录']
    }
    const merged = mergeRelationshipCandidate(memory, {
      preferredName: '我的密码',
      likes: ['api key', 'token'],
      dislikes: ['身份证'],
      notes: ['健康']
    }, 'req-sensitive', 300)

    expect(merged.preferredName).toBe('小羽')
    expect(merged.likes).toEqual(['吉他'])
    expect(merged.dislikes).toEqual(['吵闹'])
    expect(merged.notes).toEqual(['旧记录'])
  })

  it('rejects overlong direct candidate values at the merge boundary', () => {
    const memory = {
      ...createEmptyRelationshipMemory(),
      preferredName: '小羽',
      likes: ['吉他'],
      dislikes: ['吵闹'],
      notes: ['旧记录']
    }
    const overlong = 'x'.repeat(121)
    const merged = mergeRelationshipCandidate(memory, {
      preferredName: overlong,
      likes: [overlong],
      dislikes: [overlong],
      notes: [overlong]
    }, 'req-overlong', 400)

    expect(merged.preferredName).toBe('小羽')
    expect(merged.likes).toEqual(['吉他'])
    expect(merged.dislikes).toEqual(['吵闹'])
    expect(merged.notes).toEqual(['旧记录'])
  })
})
