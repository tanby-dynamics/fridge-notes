// Changed elsewhere: whenever the tab regains focus or comes back into view,
// fetches the server's copy of the Note on screen, so changes made on another
// Device can be merged in (note-saver.ts catchUp) and other news about it, such
// as being archived elsewhere, lands at the same moment. There's no polling and
// no real-time sync (ADR 0005).
import { useEffect, useRef } from 'react'
import { getNote, type Note } from '../api/notes'

/**
 * Fetches the Note `id` from the server at each focus check. `onCheck` is
 * called as each check begins; what it returns gets the server's copy.
 * `undefined` is a Note the server hasn't made yet: there's nothing to check.
 */
export function useFocusCheck(id: number | undefined, onCheck: () => (serverCopy: Note) => void): void {
  const checkBegun = useRef(onCheck)
  checkBegun.current = onCheck

  useEffect(() => {
    if (id === undefined) return
    const check = () => {
      const checked = checkBegun.current()
      getNote(id).then(checked, (err: unknown) => {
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
  }, [id])
}
