// Autosave: saves the latest value about a second after the last change, one
// save at a time, and flushes on demand (page hide now, Export PDF later).

export const AUTOSAVE_DELAY_MS = 1000

export interface Autosaver<T> {
  /** Records a change; saves it once changes stop for the delay. */
  change(value: T): void
  /** Saves any pending change now. Resolves when it's saved. */
  flush(): Promise<void>
  /** True while a change is waiting to be saved. */
  readonly pending: boolean
  /** Drops any pending change unsaved. Resolves once a save already under way has finished. */
  discard(): Promise<void>
  dispose(): void
}

export function createAutosaver<T>(
  save: (value: T) => Promise<unknown>,
  { delayMs = AUTOSAVE_DELAY_MS, onError = (err: unknown) => console.error('autosave failed', err) } = {},
): Autosaver<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: { value: T } | undefined
  let inFlight: Promise<void> = Promise.resolve()

  const run = (): Promise<void> => {
    clearTimeout(timer)
    timer = undefined
    inFlight = inFlight.then(async () => {
      if (!pending) return
      const { value } = pending
      pending = undefined
      try {
        await save(value)
      } catch (err) {
        // Keep the change so the next edit or flush tries again.
        pending ??= { value }
        onError(err)
      }
    })
    return inFlight
  }

  return {
    change(value) {
      pending = { value }
      clearTimeout(timer)
      timer = setTimeout(run, delayMs)
    },
    flush: run,
    get pending() {
      return pending !== undefined
    },
    discard() {
      clearTimeout(timer)
      timer = undefined
      pending = undefined
      return inFlight
    },
    dispose() {
      clearTimeout(timer)
    },
  }
}
