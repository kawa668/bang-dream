import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { validateModelReferences } from '../../scripts/modelReferenceValidation'

const roots: string[] = []

async function createFixture(): Promise<{ publicRoot: string; modelDir: string }> {
  const publicRoot = await mkdtemp(join(tmpdir(), 'live2d-model-references-'))
  roots.push(publicRoot)
  const modelDir = join(publicRoot, 'models', 'test')
  await mkdir(modelDir, { recursive: true })
  return { publicRoot, modelDir }
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, JSON.stringify(value, null, 2), 'utf8')
}

async function writeManifest(
  publicRoot: string,
  descriptors: unknown[]
): Promise<void> {
  await writeJson(join(publicRoot, 'models', 'manifest.json'), descriptors)
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

describe('validateModelReferences', () => {
  it('accepts a manifest whose model, texture, physics, motion and expression files exist', async () => {
    const { publicRoot, modelDir } = await createFixture()
    await Promise.all([
      writeFile(join(modelDir, 'model.moc'), ''),
      writeFile(join(modelDir, 'texture_00.png'), ''),
      writeFile(join(modelDir, 'physics.json'), '{}'),
      writeFile(join(modelDir, 'idle.mtn'), ''),
      writeFile(join(modelDir, 'smile.exp.json'), '{}')
    ])
    await writeJson(join(modelDir, 'model.json'), {
      model: 'model.moc',
      textures: ['texture_00.png'],
      physics: 'physics.json',
      motions: {
        idle: [{ file: 'idle.mtn' }],
        happy: [{ file: 'idle.mtn' }]
      },
      expressions: [{ file: 'smile.exp.json' }]
    })
    await writeManifest(publicRoot, [{
      id: 'test',
      displayName: 'Test model',
      modelJsonUrl: 'models/test/model.json'
    }])

    const report = await validateModelReferences(publicRoot)

    expect(report).toEqual({
      modelCount: 1,
      referenceCount: 6,
      issues: []
    })
  })

  it('reports duplicate IDs, invalid descriptors and missing model JSON files', async () => {
    const { publicRoot } = await createFixture()
    await writeManifest(publicRoot, [
      {
        id: 'duplicate',
        displayName: 'First',
        modelJsonUrl: 'models/missing/model.json'
      },
      {
        id: 'duplicate',
        displayName: '',
        modelJsonUrl: '../outside/model.json'
      },
      'not an object'
    ])

    const report = await validateModelReferences(publicRoot)

    expect(report.issues).toEqual(expect.arrayContaining([
      'models/manifest.json[0].modelJsonUrl: file not found "models/missing/model.json"',
      'models/manifest.json[1].id: duplicate model id "duplicate"',
      'models/manifest.json[1].displayName: must be a non-empty string',
      'models/manifest.json[1].modelJsonUrl: must be a normalized relative path using forward slashes',
      'models/manifest.json[2]: descriptor must be an object'
    ]))
  })

  it('rejects traversal, absolute paths, malformed entries and missing referenced files', async () => {
    const { publicRoot, modelDir } = await createFixture()
    await mkdir(join(modelDir, 'folder.mtn'))
    await writeJson(join(modelDir, 'model.json'), {
      model: '../escape.moc',
      textures: [],
      physics: 'C:/absolute.json',
      motions: {
        idle: [{ file: 'missing.mtn' }, { file: 'folder.mtn' }],
        broken: [{ nope: 'file.mtn' }]
      },
      expressions: [{ file: 'missing.exp.json' }]
    })
    await writeManifest(publicRoot, [{
      id: 'test',
      displayName: 'Test model',
      modelJsonUrl: 'models/test/model.json'
    }])

    const report = await validateModelReferences(publicRoot)

    expect(report.issues).toEqual(expect.arrayContaining([
      'models/test/model.json textures: must contain at least one texture',
      'models/test/model.json model: must be a normalized relative path using forward slashes',
      'models/test/model.json physics: must be a normalized relative path using forward slashes',
      'models/test/model.json motions.idle[0].file: file not found "missing.mtn"',
      'models/test/model.json motions.idle[1].file: not a regular file "folder.mtn"',
      'models/test/model.json motions.broken[0]: must contain a file',
      'models/test/model.json expressions[0].file: file not found "missing.exp.json"'
    ]))
  })

  it('reports unreadable manifests, invalid JSON and non-array roots', async () => {
    const missingRoot = await mkdtemp(join(tmpdir(), 'live2d-model-references-'))
    roots.push(missingRoot)
    expect((await validateModelReferences(missingRoot)).issues).toEqual([
      'models/manifest.json: cannot read manifest (ENOENT)'
    ])

    const { publicRoot } = await createFixture()
    await writeFile(join(publicRoot, 'models', 'manifest.json'), '{bad', 'utf8')
    expect((await validateModelReferences(publicRoot)).issues[0]).toContain('invalid JSON')

    await writeJson(join(publicRoot, 'models', 'manifest.json'), {})
    expect((await validateModelReferences(publicRoot)).issues).toEqual([
      'models/manifest.json: root must be an array'
    ])
  })
})
