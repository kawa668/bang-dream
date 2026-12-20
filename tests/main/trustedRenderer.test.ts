import { describe, expect, it } from 'vitest'
import {
  isTrustedRendererUrl,
  resolveDevRendererUrl
} from '../../src/main/security/trustedRenderer'
import {
  audioPermissionCheckUrl,
  audioPermissionRequestUrl
} from '../../src/main/security/rendererPermissions'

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

  it('uses the development URL only in unpackaged runs', () => {
    expect(resolveDevRendererUrl(false, ' http://localhost:5173 '))
      .toBe('http://localhost:5173')
    expect(resolveDevRendererUrl(false, '')).toBeUndefined()
    expect(resolveDevRendererUrl(true, 'http://localhost:5173'))
      .toBeUndefined()
  })
})

describe('renderer media permission boundaries', () => {
  const trustedUrl = 'file:///D:/AGENT/live/out/renderer/index.html'

  it('accepts only a trusted main-frame audio request', () => {
    expect(audioPermissionRequestUrl({
      isMainFrame: true,
      requestingUrl: trustedUrl,
      mediaTypes: ['audio']
    })).toBe(trustedUrl)
  })

  it.each([
    { isMainFrame: false, requestingUrl: trustedUrl, mediaTypes: ['audio'] },
    { isMainFrame: true, requestingUrl: trustedUrl, mediaTypes: ['video'] },
    { isMainFrame: true, requestingUrl: trustedUrl, mediaTypes: ['audio', 'video'] },
    { isMainFrame: true, requestingUrl: trustedUrl, mediaTypes: [] },
    { isMainFrame: true, requestingUrl: trustedUrl, mediaTypes: undefined },
    { isMainFrame: true, requestingUrl: trustedUrl, mediaTypes: 'audio' },
    { isMainFrame: true, requestingUrl: '', mediaTypes: ['audio'] },
    { isMainFrame: true, mediaTypes: ['audio'] },
    null,
    []
  ])('rejects a non-audio or malformed permission request: %j', (details) => {
    expect(audioPermissionRequestUrl(details)).toBeNull()
  })

  it('accepts only a trusted main-frame audio permission check', () => {
    expect(audioPermissionCheckUrl({
      isMainFrame: true,
      requestingUrl: trustedUrl,
      mediaType: 'audio'
    })).toBe(trustedUrl)
  })

  it.each([
    { isMainFrame: false, requestingUrl: trustedUrl, mediaType: 'audio' },
    { isMainFrame: true, requestingUrl: trustedUrl, mediaType: 'video' },
    { isMainFrame: true, requestingUrl: trustedUrl, mediaType: 'unknown' },
    { isMainFrame: true, requestingUrl: trustedUrl },
    { isMainFrame: true, mediaType: 'audio' },
    { isMainFrame: true, requestingUrl: '', mediaType: 'audio' },
    null,
    []
  ])('rejects a non-audio or malformed permission check: %j', (details) => {
    expect(audioPermissionCheckUrl(details)).toBeNull()
  })
})
