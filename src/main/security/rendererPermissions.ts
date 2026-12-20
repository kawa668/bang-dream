function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function audioPermissionRequestUrl(details: unknown): string | null {
  if (!isRecord(details) || details.isMainFrame !== true) return null
  const requestingUrl = details.requestingUrl
  const mediaTypes = details.mediaTypes
  if (!Array.isArray(mediaTypes) || mediaTypes.length !== 1) return null
  if (mediaTypes[0] !== 'audio') return null
  if (typeof requestingUrl !== 'string' || requestingUrl.length === 0) return null
  return requestingUrl
}

export function audioPermissionCheckUrl(details: unknown): string | null {
  if (!isRecord(details) || details.isMainFrame !== true) return null
  const requestingUrl = details.requestingUrl
  if (details.mediaType !== 'audio') return null
  if (typeof requestingUrl !== 'string' || requestingUrl.length === 0) return null
  return requestingUrl
}
