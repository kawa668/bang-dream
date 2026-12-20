import { describe, expect, it } from 'vitest'
import {
  buildRendererContentSecurityPolicy,
  extractRendererContentSecurityPolicy
} from '../../src/main/security/contentSecurityPolicy'

function directives(policy: string): Map<string, string> {
  return new Map(policy.split('; ').map((directive) => {
    const separator = directive.indexOf(' ')
    return separator === -1
      ? [directive, '']
      : [directive.slice(0, separator), directive.slice(separator + 1)]
  }))
}

describe('renderer content security policy', () => {
  it('uses a strict production policy without inline code or network escape', () => {
    const policy = buildRendererContentSecurityPolicy()
    const parsed = directives(policy)

    expect(parsed.get('default-src')).toBe("'none'")
    expect(parsed.get('script-src')).toBe("'self'")
    expect(parsed.get('script-src-attr')).toBe("'none'")
    expect(parsed.get('style-src')).toBe("'self'")
    expect(parsed.get('style-src-attr')).toBe("'none'")
    expect(parsed.get('img-src')).toBe("'self' data: blob:")
    expect(parsed.get('media-src')).toBe("'self' blob:")
    expect(parsed.get('connect-src')).toBe("'self'")
    expect(parsed.get('worker-src')).toBe("'none'")
    expect(parsed.get('object-src')).toBe("'none'")
    expect(parsed.get('frame-src')).toBe("'none'")
    expect(parsed.get('base-uri')).toBe("'none'")
    expect(parsed.get('form-action')).toBe("'none'")
    expect(policy).not.toContain('unsafe-inline')
    expect(policy).not.toContain('unsafe-eval')
    expect(policy).not.toContain('ws:')
  })

  it('relaxes only inline styles and local HMR connections in development', () => {
    const production = directives(buildRendererContentSecurityPolicy())
    const development = directives(buildRendererContentSecurityPolicy(true))

    expect(development.get('style-src')).toBe("'self' 'unsafe-inline'")
    expect(development.get('connect-src')).toBe("'self' ws: wss:")
    expect(development.get('script-src')).toBe(production.get('script-src'))
    expect(development.get('object-src')).toBe(production.get('object-src'))
    expect(development.get('base-uri')).toBe(production.get('base-uri'))
    expect(buildRendererContentSecurityPolicy(true)).not.toContain('unsafe-eval')
  })

  it('extracts only Content-Security-Policy meta tags', () => {
    const expected = buildRendererContentSecurityPolicy()
    const encoded = expected.replaceAll("'", '&#39;')
    const html = [
      '<head>',
      '<meta name="description" content="ignored">',
      `<META http-equiv="Content-Security-Policy" content="${encoded}">`,
      '</head>'
    ].join('')

    expect(extractRendererContentSecurityPolicy(html)).toBe(expected)
    expect(extractRendererContentSecurityPolicy('<meta charset="utf-8">')).toBeNull()
  })
})
