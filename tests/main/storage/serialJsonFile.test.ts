import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SerialTaskQueue, writeJsonAtomic } from '../../../src/main/storage/serialJsonFile'

const tempDirs: string[] = []

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) =>
    rm(dir, { recursive: true, force: true })
  ))
})

describe('SerialTaskQueue', () => {
  it('runs tasks in invocation order', async () => {
    const queue = new SerialTaskQueue()
    const order: number[] = []

    await Promise.all([
      queue.run(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10))
        order.push(1)
      }),
      queue.run(async () => {
        order.push(2)
      })
    ])

    expect(order).toEqual([1, 2])
  })

  it('continues after a rejected task', async () => {
    const queue = new SerialTaskQueue()

    await expect(queue.run(async () => {
      throw new Error('failed write')
    })).rejects.toThrow('failed write')
    await expect(queue.run(async () => 'next')).resolves.toBe('next')
  })
})

describe('writeJsonAtomic', () => {
  it('writes JSON and leaves no temp file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'atomic-json-'))
    tempDirs.push(dir)
    const file = join(dir, 'data.json')
    await writeFile(file, '{"old":true}')

    await writeJsonAtomic(file, { next: true })

    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ next: true })
    expect((await readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([])
  })
})
