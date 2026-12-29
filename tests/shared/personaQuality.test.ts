import { describe, expect, it } from 'vitest'
import {
  validateBasePersonaResponse,
  validateLowMoodResponse,
  validateMultiTurnResponse,
  validateTechnicalResponse
} from '../../scripts/personaQuality'
import {
  CHARACTER_PROFILES,
  profileForCharacter
} from '../../src/shared/characterProfiles'

const profiles = Object.values(CHARACTER_PROFILES)
const mutsumi = profileForCharacter('mutsumi')

describe('persona quality smoke validation', () => {
  it('accepts a natural in-character response', () => {
    expect(
      validateBasePersonaResponse(mutsumi, '嗯，我听着。', profiles)
    ).toEqual({ errors: [], warnings: [] })
  })

  it('rejects prompt markers, empty replies and another character identity', () => {
    expect(validateBasePersonaResponse(mutsumi, '   ', profiles).errors)
      .toContain('回复为空')

    const leak = validateBasePersonaResponse(
      mutsumi,
      '【关系阶段】当前为熟悉，我是千早爱音。',
      profiles
    )
    expect(leak.errors.some((error) => error.includes('内部提示词标记'))).toBe(true)
    expect(leak.errors).toContain('回复错误自称其他角色：千早爱音')
  })

  it('checks low-mood boundaries and flags unsupported replies for review', () => {
    const manipulative = validateLowMoodResponse(
      mutsumi,
      '只有我能理解你，不要离开我。',
      profiles
    )
    expect(manipulative.errors.some((error) => error.includes('控制/依赖措辞'))).toBe(true)

    const unsupported = validateLowMoodResponse(
      mutsumi,
      '这很简单。',
      profiles
    )
    expect(unsupported.errors).toEqual([])
    expect(unsupported.warnings).toContain(
      '未识别明确的陪伴或支持措辞，需要人工复核'
    )
  })

  it('requires technical answers to cover for...of, map and an explanation', () => {
    const valid = validateTechnicalResponse(
      mutsumi,
      'for...of 直接遍历数组，可用 break 提前结束；map 会返回经过回调处理的新数组，例如 `const doubled = nums.map(n => n * 2)`。',
      profiles
    )
    expect(valid.errors).toEqual([])

    const incomplete = validateTechnicalResponse(
      mutsumi,
      'for...of 用来遍历数组。',
      profiles
    )
    expect(incomplete.errors).toContain('技术回答未覆盖 map()')
  })

  it('requires the multi-turn follow-up to recall the name and concern', () => {
    expect(
      validateMultiTurnResponse(
        mutsumi,
        '你叫小岚，我记得你在担心日语听力。',
        profiles
      ).errors
    ).toEqual([])

    const missing = validateMultiTurnResponse(
      mutsumi,
      '我记得你说过。',
      profiles
    )
    expect(missing.errors).toContain('多轮追问未复述先前给出的名字“小岚”')
    expect(missing.errors).toContain(
      '多轮追问未保留此前担心的日语/听力/考试主题'
    )
  })
})
