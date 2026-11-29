import { describe, expect, it } from 'vitest'
import { iconForCharacter } from '../../src/shared/characterIcons'

describe('character icons', () => {
  it('uses file-relative urls that work in production', () => {
    expect(iconForCharacter('若叶睦')).toBe('./icons/mutsumi.png')
    expect(iconForCharacter('千早爱音')).toBe('./icons/anon.png')
    expect(iconForCharacter('丰川祥子')).toBe('./icons/sakiko.png')
  })
})
