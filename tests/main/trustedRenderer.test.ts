import { describe, expect, it } from 'vitest'
import { isTrustedRendererUrl } from '../../src/main/security/trustedRenderer'

describe('isTrustedRendererUrl', () => {
  const rendererEntryUrl = 'file:///D:/AGENT/live/out/renderer/index.html'

  it('accepts only the exact renderer file and matching dev entry', () => {
    expect(isTrustedRendererUrl(rendererEntryUrl, rendererEntryUrl)).toBe(true)
    expect(isTrustedRendererUrl(
      'http://localhost:5173/index.html',
      rendererEntryUrl,
      'http://localhost:5173'
    )).toBe(true)
  })

  it('rejects sibling files, remote pages and unexpected dev paths', () => {
    expect(isTrustedRendererUrl(
      'file:///D:/AGENT/live/out/renderer/other.html',
      rendererEntryUrl
    )).toBe(false)
    expect(isTrustedRendererUrl('file:///D:/icons/mutsumi.png', rendererEntryUrl)).toBe(false)
    expect(isTrustedRendererUrl('https://example.com', rendererEntryUrl)).toBe(false)
    expect(isTrustedRendererUrl(
      'https://example.com',
      rendererEntryUrl,
      'http://localhost:5173'
    )).toBe(false)
    expect(isTrustedRendererUrl(
      'http://localhost:5173/admin',
      rendererEntryUrl,
      'http://localhost:5173'
    )).toBe(false)
  })
})
