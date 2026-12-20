import { readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { checkRendererBundlePrivacy } from './rendererBundlePrivacy'
import {
  buildRendererContentSecurityPolicy,
  extractRendererContentSecurityPolicy
} from '../src/main/security/contentSecurityPolicy'

async function main(): Promise<void> {
  const rendererRoot = resolve(process.argv[2] ?? 'out/renderer')
  const report = await checkRendererBundlePrivacy(rendererRoot)
  if (report.leaks.length > 0) {
    console.error(
      `Renderer bundle privacy check failed with ${report.leaks.length} leak(s):`
    )
    for (const leak of report.leaks) {
      console.error(
        `- ${relative(rendererRoot, leak.file)}: `
        + `${leak.profileId}.${leak.field} (${leak.length} chars)`
      )
    }
    process.exitCode = 1
    return
  }
  console.log(
    `Renderer bundle privacy check passed: ${report.fileCount} files, `
    + `${report.markerCount} private persona strings absent`
  )

  const indexHtml = await readFile(join(rendererRoot, 'index.html'), 'utf8')
  const policy = extractRendererContentSecurityPolicy(indexHtml)
  if (policy !== buildRendererContentSecurityPolicy()) {
    console.error('Renderer CSP check failed: production policy is missing or mismatched')
    process.exitCode = 1
    return
  }
  console.log('Renderer CSP check passed: strict production policy present')
}

void main()
