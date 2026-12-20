import { lstat, readFile } from 'node:fs/promises'
import { isAbsolute, posix, relative, resolve, sep } from 'node:path'

export interface ModelReferenceReport {
  modelCount: number
  referenceCount: number
  issues: string[]
}

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function safeRelativePath(value: unknown): string | null {
  if (!isNonEmptyString(value) || value.includes('\0') || value.includes('\\')) return null
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value) || isAbsolute(value)) return null
  const normalized = posix.normalize(value)
  if (
    normalized === '.'
    || normalized === '..'
    || normalized.startsWith('../')
    || normalized.startsWith('/')
    || normalized !== value
  ) {
    return null
  }
  return normalized
}

function pathWithin(baseDir: string, relativePath: string): string | null {
  const target = resolve(baseDir, ...relativePath.split('/'))
  const fromBase = relative(baseDir, target)
  if (
    fromBase === ''
    || fromBase === '..'
    || fromBase.startsWith(`..${sep}`)
    || isAbsolute(fromBase)
  ) {
    return null
  }
  return target
}

async function assertRegularFile(path: string): Promise<'ok' | 'missing' | 'not-file'> {
  try {
    const stats = await lstat(path)
    return stats.isFile() ? 'ok' : 'not-file'
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'missing'
  }
}

function displayPath(publicRoot: string, path: string): string {
  return relative(publicRoot, path).replaceAll('\\', '/')
}

export async function validateModelReferences(publicRootInput: string): Promise<ModelReferenceReport> {
  const publicRoot = resolve(publicRootInput)
  const manifestPath = resolve(publicRoot, 'models', 'manifest.json')
  const issues: string[] = []
  let modelCount = 0
  let referenceCount = 0

  let manifestText: string
  try {
    manifestText = await readFile(manifestPath, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? 'unknown'
    return {
      modelCount,
      referenceCount,
      issues: [`models/manifest.json: cannot read manifest (${code})`]
    }
  }

  let manifestValue: unknown
  try {
    manifestValue = JSON.parse(manifestText)
  } catch (error) {
    return {
      modelCount,
      referenceCount,
      issues: [`models/manifest.json: invalid JSON (${error instanceof Error ? error.message : String(error)})`]
    }
  }

  if (!Array.isArray(manifestValue)) {
    return {
      modelCount,
      referenceCount,
      issues: ['models/manifest.json: root must be an array']
    }
  }

  modelCount = manifestValue.length
  const seenIds = new Set<string>()

  for (const [index, descriptorValue] of manifestValue.entries()) {
    const prefix = `models/manifest.json[${index}]`
    if (!isRecord(descriptorValue)) {
      issues.push(`${prefix}: descriptor must be an object`)
      continue
    }

    const id = descriptorValue.id
    if (isNonEmptyString(id)) {
      if (seenIds.has(id)) {
        issues.push(`${prefix}.id: duplicate model id "${id}"`)
      }
      seenIds.add(id)
    } else {
      issues.push(`${prefix}.id: must be a non-empty string`)
    }

    if (!isNonEmptyString(descriptorValue.displayName)) {
      issues.push(`${prefix}.displayName: must be a non-empty string`)
    }

    const modelJsonRelative = safeRelativePath(descriptorValue.modelJsonUrl)
    if (!modelJsonRelative) {
      issues.push(
        `${prefix}.modelJsonUrl: must be a normalized relative path using forward slashes`
      )
      continue
    }

    const modelJsonPath = pathWithin(publicRoot, modelJsonRelative)
    if (!modelJsonPath) {
      issues.push(`${prefix}.modelJsonUrl: path escapes renderer public root`)
      continue
    }

    const modelJsonStatus = await assertRegularFile(modelJsonPath)
    if (modelJsonStatus !== 'ok') {
      issues.push(`${prefix}.modelJsonUrl: file not found "${modelJsonRelative}"`)
      continue
    }

    let modelValue: unknown
    try {
      modelValue = JSON.parse(await readFile(modelJsonPath, 'utf8'))
    } catch (error) {
      issues.push(
        `${modelJsonRelative}: invalid JSON (${error instanceof Error ? error.message : String(error)})`
      )
      continue
    }

    if (!isRecord(modelValue)) {
      issues.push(`${modelJsonRelative}: root must be an object`)
      continue
    }

    const modelDir = resolve(modelJsonPath, '..')
    const checkedFiles = new Map<string, 'ok' | 'missing' | 'not-file'>()

    const recordReference = async (
      reference: unknown,
      field: string,
      required = true
    ): Promise<boolean> => {
      if (!required && reference === undefined) return true
      referenceCount += 1
      const file = safeRelativePath(reference)
      if (!file) {
        issues.push(
          `${modelJsonRelative} ${field}: must be a normalized relative path using forward slashes`
        )
        return false
      }

      const filePath = pathWithin(modelDir, file)
      if (!filePath) {
        issues.push(`${modelJsonRelative} ${field}: path escapes model directory`)
        return false
      }

      let status = checkedFiles.get(filePath)
      if (!status) {
        status = await assertRegularFile(filePath)
        checkedFiles.set(filePath, status)
      }
      if (status !== 'ok') {
        const kind = status === 'not-file' ? 'not a regular file' : 'file not found'
        issues.push(`${displayPath(publicRoot, modelJsonPath)} ${field}: ${kind} "${file}"`)
        return false
      }
      return true
    }

    await recordReference(modelValue.model, 'model')

    if (!Array.isArray(modelValue.textures)) {
      issues.push(`${modelJsonRelative} textures: must be an array`)
    } else if (modelValue.textures.length === 0) {
      issues.push(`${modelJsonRelative} textures: must contain at least one texture`)
    } else {
      for (const [textureIndex, texture] of modelValue.textures.entries()) {
        await recordReference(texture, `textures[${textureIndex}]`)
      }
    }

    if (modelValue.physics !== undefined) {
      await recordReference(modelValue.physics, 'physics')
    }

    if (modelValue.motions !== undefined) {
      if (!isRecord(modelValue.motions)) {
        issues.push(`${modelJsonRelative} motions: must be an object`)
      } else {
        for (const [group, entries] of Object.entries(modelValue.motions)) {
          if (!Array.isArray(entries)) {
            issues.push(`${modelJsonRelative} motions.${group}: must be an array`)
            continue
          }
          for (const [motionIndex, entry] of entries.entries()) {
            if (!isRecord(entry) || !('file' in entry)) {
              issues.push(
                `${modelJsonRelative} motions.${group}[${motionIndex}]: must contain a file`
              )
              continue
            }
            await recordReference(entry.file, `motions.${group}[${motionIndex}].file`)
          }
        }
      }
    }

    if (modelValue.expressions !== undefined) {
      if (!Array.isArray(modelValue.expressions)) {
        issues.push(`${modelJsonRelative} expressions: must be an array`)
      } else {
        for (const [expressionIndex, entry] of modelValue.expressions.entries()) {
          if (!isRecord(entry) || !('file' in entry)) {
            issues.push(
              `${modelJsonRelative} expressions[${expressionIndex}]: must contain a file`
            )
            continue
          }
          await recordReference(entry.file, `expressions[${expressionIndex}].file`)
        }
      }
    }
  }

  return { modelCount, referenceCount, issues }
}
