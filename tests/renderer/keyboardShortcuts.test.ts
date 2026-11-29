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
