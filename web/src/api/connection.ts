// Whether the server can be reached. A request that can't get through (a
// network error, or a 502/503/504 from a proxy in front of a server that's
// stopped) marks it down; from then on /healthz is polled until it answers,
// and it's up again. Reads wait for that and retry; writes fail as before and
// their callers retry once it's up (autosave keeps the change meanwhile).

/** How often /healthz is polled while the server is down. */
export const POLL_MS = 2000

/** The statuses that mean the request never reached a working server. */
const UNREACHABLE = new Set([502, 503, 504])

export interface Connection {
  /** False while the server can't be reached. */
  readonly up: boolean
  subscribe(listener: () => void): () => void
  /** Resolves once the server is up (at once if it is). */
  whenUp(): Promise<void>
  /**
   * fetch, noting whether it got through. A GET that can't is retried once
   * the server is back; any other request rejects or returns its response,
   * as fetch does.
   */
  fetch(input: string, init?: RequestInit): Promise<Response>
  /** Notes the status of a request made some other way (0 for a network error). */
  report(status: number): void
  dispose(): void
}

export function createConnection({
  fetch: rawFetch = (input: string, init?: RequestInit) => globalThis.fetch(input, init),
  pollMs = POLL_MS,
}: { fetch?: (input: string, init?: RequestInit) => Promise<Response>; pollMs?: number } = {}): Connection {
  let up = true
  let timer: ReturnType<typeof setTimeout> | undefined
  let waiters: (() => void)[] = []
  const listeners = new Set<() => void>()

  const set = (next: boolean) => {
    if (up === next) return
    up = next
    for (const listener of listeners) listener()
    if (up) {
      const woken = waiters
      waiters = []
      for (const wake of woken) wake()
    } else {
      poll()
    }
  }

  const poll = () => {
    clearTimeout(timer)
    timer = setTimeout(async () => {
      try {
        const res = await rawFetch('/healthz', { cache: 'no-store' })
        if (res.ok) return set(true)
      } catch {
        // Still down.
      }
      if (!up) poll()
    }, pollMs)
  }

  const whenUp = () => (up ? Promise.resolve() : new Promise<void>((resolve) => waiters.push(resolve)))

  const report = (status: number) => {
    if (status === 0 || UNREACHABLE.has(status)) set(false)
    else set(true)
  }

  const connectionFetch = async (input: string, init?: RequestInit): Promise<Response> => {
    const retries = (init?.method ?? 'GET').toUpperCase() === 'GET'
    for (;;) {
      if (retries) await whenUp()
      let res: Response
      try {
        res = await rawFetch(input, init)
      } catch (err) {
        // Called off by its caller, not the server's doing.
        if (err instanceof DOMException && err.name === 'AbortError') throw err
        report(0)
        if (retries) continue
        throw err
      }
      report(res.status)
      if (retries && UNREACHABLE.has(res.status)) continue
      return res
    }
  }

  return {
    get up() {
      return up
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    whenUp,
    fetch: connectionFetch,
    report,
    dispose() {
      clearTimeout(timer)
      listeners.clear()
    },
  }
}

/** The app's connection to its server. */
export const connection = createConnection()
