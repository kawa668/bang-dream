export interface StartupFailureHandlers {
  report(error: unknown): void
  showFailure(error: unknown): void
  exit(): void
}

export async function runStartupTask(
  task: () => Promise<void>,
  handlers: StartupFailureHandlers
): Promise<void> {
  try {
    await task()
  } catch (error) {
    try {
      handlers.report(error)
    } catch {
      // Reporting must not prevent the process from exiting.
    }
    try {
      handlers.showFailure(error)
    } catch {
      // A headless or unavailable dialog must not hold the instance lock.
    }
    try {
      handlers.exit()
    } catch {
      // The task is already terminal; do not create another unhandled rejection.
    }
  }
}
