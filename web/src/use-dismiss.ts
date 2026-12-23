import { useEffect, useRef, type RefObject } from 'react'
import { useEscape } from './use-escape'

/** Calls `onDismiss` on a tap outside `ref`, or on Escape, while `enabled`: how the app's menus close. */
export function useDismiss(ref: RefObject<HTMLElement | null>, onDismiss: () => void, enabled: boolean): void {
  const latest = useRef(onDismiss)
  useEffect(() => {
    latest.current = onDismiss
  })
  useEffect(() => {
    if (!enabled) return
    const onPointer = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) latest.current()
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [ref, enabled])
  useEscape(onDismiss, enabled)
}
