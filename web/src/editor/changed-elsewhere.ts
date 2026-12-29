// Changed elsewhere: notices when someone else saved the Note after this tab
// last got it from the server, by comparing revisions. There's no real-time
// sync and no locking. A save of this tab's started from an out-of-date
// revision is refused and merged (note-saver.ts), and the merge tells this
// watch the revision it caught up with; this only tells the person when the
// server holds a save they haven't seen.
//
// The server's contract: every save returns a revision exactly one past the one
// it replaced. So a save that comes back more than one past the revision this tab
// last saw means another save landed in between.
//
// Each focus check fetches the server's copy of the Note, so the same check
// also passes on news that isn't a save, such as being archived elsewhere.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { getNote, type Note } from '../api/notes'

export interface RevisionWatch {
  /** Runs one of this tab's saves and compares the revision it returns. */
  save<N extends { revision: number }>(run: () => Promise<N>): Promise<N>
  /**
   * Compares the server's current revision with the last one this tab saw.
   * `serverRevision` always runs, but a result that overlaps one of this
   * tab's own saves is ignored.
   */
  check(serverRevision: () => Promise<number>): Promise<void>
  /** This tab has merged in the server's copy at `revision`: it has seen it, and isn't stale. */
  caughtUp(revision: number): void
  /** True once the server is known to hold someone else's save. */
  readonly stale: boolean
  subscribe(listener: () => void): () => void
}

export function createRevisionWatch(loadedRevision: number): RevisionWatch {
  let seen = loadedRevision
  let stale = false
  let savesBegun = 0
  let savesInFlight = 0
  const listeners = new Set<() => void>()

  const markStale = () => {
    if (stale) return
    stale = true
    for (const listener of listeners) listener()
  }

  return {
    async save(run) {
      savesBegun++
      savesInFlight++
      try {
        const saved = await run()
        // A merge that found nothing to save comes back with the revision it caught up with.
        if (saved.revision > seen + 1) markStale()
        seen = Math.max(seen, saved.revision)
        return saved
      } finally {
        savesInFlight--
      }
    },
    async check(serverRevision) {
      const overlapped = savesInFlight > 0
      const begun = savesBegun
      const revision = await serverRevision()
      if (overlapped || savesBegun !== begun || savesInFlight > 0) return
      if (revision !== seen) markStale()
    },
    caughtUp(revision) {
      seen = Math.max(seen, revision)
      // The editor shows the server's copy now: there's nothing left to reload.
      if (!stale) return
      stale = false
      for (const listener of listeners) listener()
    },
    get stale() {
      return stale
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/**
 * Watches a loaded Note for saves made elsewhere: on each of this tab's saves
 * (through the returned `watch.save`) and whenever the tab regains focus.
 * `null` is a Note the server hasn't made yet: there's nothing to watch.
 * `onCheck` is called as each focus check begins, even while a save is on its
 * way; what it returns gets the server's copy, so other news about the Note
 * (such as being archived elsewhere) lands at the same moment.
 */
export function useChangedElsewhere(
  note: Pick<Note, 'id' | 'revision'> | null,
  onCheck?: () => (serverCopy: Note) => void,
): {
  stale: boolean
  watch: RevisionWatch
} {
  const id = note?.id
  const revision = note?.revision ?? 0
  const watch = useMemo(() => createRevisionWatch(revision), [id, revision])
  const stale = useSyncExternalStore(watch.subscribe, () => watch.stale)
  const checkBegun = useRef(onCheck)
  checkBegun.current = onCheck

  useEffect(() => {
    if (id === undefined) return
    const check = () => {
      const checked = checkBegun.current?.()
      const serverRevision = () =>
        getNote(id).then((n) => {
          checked?.(n)
          return n.revision
        })
      watch.check(serverRevision).catch((err: unknown) => {
        console.error('changed-elsewhere check failed', err)
      })
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [watch, id])

  return { stale, watch }
}
