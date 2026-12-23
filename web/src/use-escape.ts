import { useEffect, useRef } from 'react'

/** Calls `onEscape` when Escape is pressed, while `enabled`: how the app's sheets, dialogs and menus close. */
export function useEscape(onEscape: () => void, enabled = true): void {
  const latest = useRef(onEscape)
  useEffect(() => {
    latest.current = onEscape
  })
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') latest.current()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [enabled])
}
