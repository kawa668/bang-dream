import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export function resolveDevRendererUrl(
  isPackaged: boolean,
  envUrl: string | undefined
): string | undefined {
  if (isPackaged) return undefined
  const trimmed = envUrl?.trim()
  return trimmed || undefined
}

export function isTrustedRendererUrl(
  candidateUrl: string,
  rendererEntryUrl: string,
  devUrl?: string
): boolean {
  try {
    const candidate = new URL(candidateUrl)
    const entry = new URL(rendererEntryUrl)
    if (candidate.protocol === 'file:' && entry.protocol === 'file:') {
      const candidatePath = resolve(fileURLToPath(candidate))
      const entryPath = resolve(fileURLToPath(entry))
      return process.platform === 'win32'
        ? candidatePath.toLowerCase() === entryPath.toLowerCase()
        : candidatePath === entryPath
    }
    if (!devUrl) return false
    const allowed = new URL(devUrl)
    const allowedPath = allowed.pathname.replace(/\/+$/, '') || '/'
    const candidatePath = candidate.pathname.replace(/\/+$/, '') || '/'
    return candidate.origin === allowed.origin
      && (
        candidatePath === allowedPath
        || (allowedPath === '/' && candidatePath === '/index.html')
      )
  } catch {
    return false
  }
}
