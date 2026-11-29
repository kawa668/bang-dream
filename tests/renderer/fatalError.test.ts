// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { showFatalError } from '../../src/renderer/src/fatalError'

describe('showFatalError', () => {
  it('renders a readable fatal message', () => {
    document.body.innerHTML = ''

    showFatalError(new Error('manifest failed'))

    expect(document.body.textContent).toContain('应用启动失败')
    expect(document.body.textContent).toContain('manifest failed')
  })
})
