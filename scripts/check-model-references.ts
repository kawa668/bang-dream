import { resolve } from 'node:path'
import { validateModelReferences } from './modelReferenceValidation'

async function main(): Promise<void> {
  const publicRoot = resolve(process.argv[2] ?? 'src/renderer/public')
  const report = await validateModelReferences(publicRoot)
  if (report.issues.length > 0) {
    console.error(`Model reference check failed with ${report.issues.length} issue(s):`)
    for (const issue of report.issues) console.error(`- ${issue}`)
    process.exitCode = 1
    return
  }
  console.log(
    `Model reference check passed: ${report.modelCount} models, `
    + `${report.referenceCount} file references verified`
  )
}

void main()
