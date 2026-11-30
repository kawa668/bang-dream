import { describe, expect, it } from 'vitest'
import { RendererStatusQueue } from '../../src/main/rendererStatusQueue'

describe('RendererStatusQueue', () => {
  it('holds startup messages until the renderer is ready and flushes them in order', () => {
    const sent: string[] = []
    const queue = new RendererStatusQueue((message) => sent.push(message))

    queue.enqueue('配置文件损坏')
    queue.enqueue('聊天历史文件损坏')

    expect(sent).toEqual([])

    queue.markReady()

    expect(sent).toEqual(['配置文件损坏', '聊天历史文件损坏'])
  })

  it('sends later statuses immediately after the renderer is ready', () => {
    const sent: string[] = []
    const queue = new RendererStatusQueue((message) => sent.push(message))

    queue.markReady()
    queue.enqueue('随机动作模式')

    expect(sent).toEqual(['随机动作模式'])
  })

  it('does not resend the startup queue when readiness is reported again', () => {
    const sent: string[] = []
    const queue = new RendererStatusQueue((message) => sent.push(message))

    queue.enqueue('配置文件损坏')
    queue.markReady()
    queue.markReady()

    expect(sent).toEqual(['配置文件损坏'])
  })

  it('sends the renderer initial status before queued startup messages', () => {
    const sent: string[] = []
    const queue = new RendererStatusQueue((message) => sent.push(message))

    queue.enqueue('配置文件损坏')
    queue.markReady('随机动作模式')

    expect(sent).toEqual(['随机动作模式', '配置文件损坏'])
  })
})
