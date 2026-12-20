export function waitForDelay(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      cleanup()
      resolve(true)
    }, Math.max(0, ms))
    const onAbort = (): void => {
      cleanup()
      resolve(false)
    }
    const cleanup = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function waitForAtMost(
  task: Promise<unknown> | undefined,
  timeoutMs: number
): Promise<void> {
  if (!task) return
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      task.then(() => undefined, () => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, Math.max(0, timeoutMs))
      })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export function killQuietly(process: { kill(): void } | null | undefined): void {
  try {
    process?.kill()
  } catch {
    // The process may already be gone; cleanup must not mask the original error.
  }
}
