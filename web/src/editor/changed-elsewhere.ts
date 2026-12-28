// Changed elsewhere: notices when someone else saved the Note after this tab
// loaded it, by comparing revisions. There's no real-time sync and no locking:
// the last write still wins, and this only tells the person their copy is stale.
//
// The server's contract: every save returns a revision exactly one past the one
// it replaced. So a save that comes back more than one past the revision this tab
// last saw means another save landed in between.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { getNote, type Note } from '../api/notes'

export interface RevisionWatch {
  /** Runs one of this tab's saves and compares the revision it returns. */
  save<N extends { revision: number }>(run: () => Promise<N>): Promise<N>
  /**
   * Compares the server's current revision with the last one this tab saw.
   * A result that overlaps one of this tab's own saves is ignored.
   */
  check(serverRevision: () => Promise<number>): Promise<void>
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
        if (saved.revision !== seen + 1) markStale()
        seen = saved.revision
        return saved
      } finally {
        savesInFlight--
      }
    },
    async check(serverRevision) {
      if (savesInFlight > 0) return
      const begun = savesBegun
      const revision = await serverRevision()
      if (savesBegun !== begun || savesInFlight > 0) return
      if (revision !== seen) markStale()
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
 * `onChecked` gets the server's copy fetched for each focus check, so other
 * news about the Note (such as being archived elsewhere) lands at the same moment.
 */
export function useChangedElsewhere(
  note: Pick<Note, 'id' | 'revision'> | null,
  onChecked?: (serverCopy: Note) => void,
): {
  stale: boolean
  watch: RevisionWatch
} {
  const id = note?.id
  const revision = note?.revision ?? 0
  const watch = useMemo(() => createRevisionWatch(revision), [id, revision])
  const stale = useSyncExternalStore(watch.subscribe, () => watch.stale)
  const checked = useRef(onChecked)
  checked.current = onChecked

  useEffect(() => {
    if (id === undefined) return
    const check = () => {
      const serverRevision = () =>
        getNote(id).then((n) => {
          checked.current?.(n)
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
