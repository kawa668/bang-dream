import { describe, expect, it, vi } from 'vitest'
import { runStartupTask } from '../../src/main/startupFailure'

describe('runStartupTask', () => {
  it('leaves successful startup running without invoking failure handlers', async () => {
    const handlers = {
      report: vi.fn(),
      showFailure: vi.fn(),
      exit: vi.fn()
    }
    const task = vi.fn(async () => {})

    await runStartupTask(task, handlers)

    expect(task).toHaveBeenCalledOnce()
    expect(handlers.report).not.toHaveBeenCalled()
    expect(handlers.showFailure).not.toHaveBeenCalled()
    expect(handlers.exit).not.toHaveBeenCalled()
  })

  it('reports a startup rejection, shows it, and exits', async () => {
    const error = new Error('config load failed')
    const calls: string[] = []

    await runStartupTask(async () => {
      throw error
    }, {
      report: (reported) => {
        expect(reported).toBe(error)
        calls.push('report')
      },
      showFailure: (shown) => {
        expect(shown).toBe(error)
        calls.push('show')
      },
      exit: () => {
        calls.push('exit')
      }
    })

    expect(calls).toEqual(['report', 'show', 'exit'])
  })

  it('still exits when reporting and the dialog both throw', async () => {
    const exit = vi.fn()

    await expect(runStartupTask(async () => {
      throw new Error('startup failed')
    }, {
      report: () => {
        throw new Error('log failed')
      },
      showFailure: () => {
        throw new Error('dialog failed')
      },
      exit
    })).resolves.toBeUndefined()

    expect(exit).toHaveBeenCalledOnce()
  })
})
