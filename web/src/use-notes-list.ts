// The notes list's rows: every Note, or the results of the search it follows.
// They're reloaded on a short poll while the tab is in view, so Notes made,
// saved or deleted on other Devices show up without reloading the page. They
// leave Archived notes out unless "Show archived notes" is on.
import type { NoteSummary, SearchResult } from '@fridge-notes/shared'
import { useCallback, useEffect, useRef, useState } from 'react'
import { listNotes, searchNotes } from './api/notes'

/** How often the rows are reloaded while the tab is in view. */
export const LIST_POLL_MS = 5000

/** A row of the notes list: a search result while there's a search. */
export type ListedNote = NoteSummary | SearchResult

export interface NotesListRows {
  /** Pinned notes first, then the rest, each newest created first. */
  notes: ListedNote[]
  /** The rows answer a search that matched nothing. */
  noMatches: boolean
  /** Reloads the rows for the search it follows (every Note when there's none). */
  refresh: () => void
  /**
   * Follows a search ('' for none). From then on a response for any other is
   * dropped. It doesn't reload by itself: refresh does.
   */
  follow: (query: string) => void
  /** "Show archived notes": the rows take in Archived notes too. Off on every page load. */
  showArchived: boolean
  /** Flips "Show archived notes" and reloads the rows. */
  setShowArchived: (show: boolean) => void
}

export function useNotesList(): NotesListRows {
  // The rows shown and the search they answer ('' for every Note).
  const [listed, setListed] = useState<{ query: string; notes: ListedNote[] }>({ query: '', notes: [] })
  const followed = useRef('')
  const [showArchived, setShowArchivedState] = useState(false)
  const includeArchived = useRef(false)
  // Loads begun, and those not yet answered. Only the latest begun is shown, so
  // a slow poll can't put back rows older than a refresh that began after it.
  const begun = useRef(0)
  const inFlight = useRef(0)

  const refresh = useCallback(() => {
    const q = followed.current.trim()
    const load = ++begun.current
    inFlight.current++
    const options = { includeArchived: includeArchived.current }
    const rows: Promise<ListedNote[]> = q ? searchNotes(q, options) : listNotes(options)
    rows
      .then(
        (notes) => {
          if (load === begun.current && followed.current.trim() === q) setListed({ query: q, notes })
        },
        (err: unknown) => console.error('loading the notes list failed', err),
      )
      .finally(() => inFlight.current--)
  }, [])

  const follow = useCallback((q: string) => {
    followed.current = q
  }, [])

  // The reload begins after any load still out, so only its rows are shown.
  const setShowArchived = useCallback(
    (show: boolean) => {
      includeArchived.current = show
      setShowArchivedState(show)
      refresh()
    },
    [refresh],
  )

  useEffect(() => {
    // Not while a load is still out: reads wait for a server that's down, and
    // polls shouldn't pile up behind them.
    const poll = () => {
      if (document.visibilityState === 'visible' && inFlight.current === 0) refresh()
    }
    const timer = setInterval(poll, LIST_POLL_MS)
    // Back in view: at once, not on the next tick.
    document.addEventListener('visibilitychange', poll)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [refresh])

  return {
    notes: listed.notes,
    noMatches: listed.query !== '' && listed.notes.length === 0,
    refresh,
    follow,
    showArchived,
    setShowArchived,
  }
}
