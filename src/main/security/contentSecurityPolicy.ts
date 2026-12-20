const PRODUCTION_DIRECTIVES = [
  "default-src 'none'",
  "script-src 'self'",
  "script-src-attr 'none'",
  "style-src 'self'",
  "style-src-attr 'none'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
] as const

const DEVELOPMENT_OVERRIDES: Readonly<Record<string, string>> = {
  'style-src': "'self' 'unsafe-inline'",
  'connect-src': "'self' ws: wss:"
}

export function buildRendererContentSecurityPolicy(
  development = false
): string {
  return PRODUCTION_DIRECTIVES.map((directive) => {
    if (!development) return directive
    const separator = directive.indexOf(' ')
    const name = directive.slice(0, separator)
    return DEVELOPMENT_OVERRIDES[name]
      ? `${name} ${DEVELOPMENT_OVERRIDES[name]}`
      : directive
  }).join('; ')
}

export function extractRendererContentSecurityPolicy(
  html: string
): string | null {
  const metaTags = html.match(/<meta\b[^>]*>/gi) ?? []
  for (const tag of metaTags) {
    const httpEquiv = /\bhttp-equiv\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)
    const name = (httpEquiv?.[1] ?? httpEquiv?.[2] ?? '').toLowerCase()
    if (name !== 'content-security-policy') continue
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag)
    const value = content?.[1] ?? content?.[2]
    return value === undefined ? null : decodeHtmlAttribute(value)
  }
  return null
}

function decodeHtmlAttribute(value: string): string {
  return value
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(
      /&#x([0-9a-f]+);/gi,
      (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 16))
    )
    .replace(/&quot;/gi, '"')
    .replace(/&(?:apos|#39);/gi, "'")
    .replace(/&amp;/gi, '&')
}
