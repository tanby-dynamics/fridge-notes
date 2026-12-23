// The search box: what's typed in it, searched once typing pauses.
import { useCallback, useEffect, useRef, useState } from 'react'
import type { NotesListRows } from './use-notes-list'

/** How long typing in the search box has to pause before it searches. */
const SEARCH_DEBOUNCE_MS = 150

export function useSearch({ follow, refresh }: Pick<NotesListRows, 'follow' | 'refresh'>) {
  const [query, setQuery] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const changeQuery = useCallback(
    (q: string) => {
      setQuery(q)
      // The list follows at once, so rows still coming for an earlier search are dropped.
      follow(q)
      clearTimeout(timer.current)
      timer.current = setTimeout(refresh, SEARCH_DEBOUNCE_MS)
    },
    [follow, refresh],
  )
  useEffect(() => () => clearTimeout(timer.current), [])

  return { query, changeQuery }
}
