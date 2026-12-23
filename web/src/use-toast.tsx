// A short message at the top of the screen, such as "Deleted …". Each new one
// replaces the last and restarts the timer.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

/** How long a message stays up. */
const MESSAGE_MS = 4000

/** `toast` is the message to render (null when there's none); `showMessage` puts one up. */
export function useToast(): { toast: ReactNode; showMessage: (message: ReactNode) => void } {
  const [message, setMessage] = useState<ReactNode>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const showMessage = useCallback((m: ReactNode) => {
    setMessage(m)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setMessage(null), MESSAGE_MS)
  }, [])
  useEffect(() => () => clearTimeout(timer.current), [])

  const toast = message && (
    <div className="pointer-events-none fixed inset-x-3 top-3 z-[90]">
      <p
        role="status"
        className="mx-auto max-w-md rounded-xl bg-stone-900 px-4 py-3 text-sm text-white shadow-2xl dark:bg-stone-700 [overflow-wrap:anywhere]"
      >
        {message}
      </p>
    </div>
  )
  return { toast, showMessage }
}
