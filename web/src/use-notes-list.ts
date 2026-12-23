// The notes list's rows: every Note, or the results of the search it follows.
import type { NoteSummary, SearchResult } from '@fridge-notes/shared'
import { useCallback, useRef, useState } from 'react'
import { listNotes, searchNotes } from './api/notes'

/** A row of the notes list: a search result while there's a search. */
export type ListedNote = NoteSummary | SearchResult

export interface NotesListRows {
  /** Newest created first. */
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
}

export function useNotesList(): NotesListRows {
  // The rows shown and the search they answer ('' for every Note).
  const [listed, setListed] = useState<{ query: string; notes: ListedNote[] }>({ query: '', notes: [] })
  const followed = useRef('')

  const refresh = useCallback(() => {
    const q = followed.current.trim()
    const rows: Promise<ListedNote[]> = q ? searchNotes(q) : listNotes()
    rows.then(
      (notes) => {
        if (followed.current.trim() === q) setListed({ query: q, notes })
      },
      (err: unknown) => console.error('loading the notes list failed', err),
    )
  }, [])

  const follow = useCallback((q: string) => {
    followed.current = q
  }, [])

  return { notes: listed.notes, noMatches: listed.query !== '' && listed.notes.length === 0, refresh, follow }
}
