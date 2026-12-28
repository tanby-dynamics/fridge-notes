// Changed elsewhere: notices when someone else saved the Note after this tab
// loaded it, by comparing revisions. There's no real-time sync and no locking:
// the last write still wins, and this only tells the person their copy is stale.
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
      const overlapped = savesInFlight > 0
      const begun = savesBegun
      const revision = await serverRevision()
      if (overlapped || savesBegun !== begun || savesInFlight > 0) return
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
