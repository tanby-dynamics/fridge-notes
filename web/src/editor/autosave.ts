// Autosave: saves the latest value about a second after the last change, one
// save at a time, and flushes on demand (page hide now, Export PDF later).

export const AUTOSAVE_DELAY_MS = 1000

export interface SaveOptions {
  keepalive?: boolean
}

export interface Autosaver<T> {
  /** Records a change; saves it once changes stop for the delay. */
  change(value: T): void
  /**
   * Saves any pending change now. Resolves when it's saved. keepalive is for
   * the last-chance save as the page goes away: the request outlives the page.
   */
  flush(options?: SaveOptions): Promise<void>
  /** True while a change is waiting to be saved. */
  readonly pending: boolean
  /** Runs `task` in turn with the saves: after any save under way, and before any save started later. */
  queue<R>(task: () => Promise<R>): Promise<R>
  dispose(): void
}

export interface AutosaverOptions<T> {
  delayMs?: number
  onError?: (err: unknown) => void
  /**
   * What to save next time, after a save of `failed` failed: `failed` itself
   * by default. A save that changed what's in the editor before it failed
   * (such as by merging) can name what's there now instead.
   */
  retry?: (failed: T) => T
}

export function createAutosaver<T>(
  save: (value: T, options: SaveOptions) => Promise<unknown>,
  {
    delayMs = AUTOSAVE_DELAY_MS,
    onError = (err: unknown) => console.error('autosave failed', err),
    retry = (failed) => failed,
  }: AutosaverOptions<T> = {},
): Autosaver<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: { value: T } | undefined
  let inFlight: Promise<void> = Promise.resolve()

  const run = (options: SaveOptions = {}): Promise<void> => {
    clearTimeout(timer)
    timer = undefined
    inFlight = inFlight.then(async () => {
      if (!pending) return
      const { value } = pending
      pending = undefined
      try {
        await save(value, options)
      } catch (err) {
        // Keep the change so the next edit or flush tries again.
        pending ??= { value: retry(value) }
        onError(err)
      }
    })
    return inFlight
  }

  return {
    change(value) {
      pending = { value }
      clearTimeout(timer)
      timer = setTimeout(() => void run(), delayMs)
    },
    flush: run,
    get pending() {
      return pending !== undefined
    },
    queue(task) {
      const done = inFlight.then(task)
      inFlight = done.then(
        () => undefined,
        () => undefined,
      )
      return done
    },
    dispose() {
      clearTimeout(timer)
    },
  }
}
