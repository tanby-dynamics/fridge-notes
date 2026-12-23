// Covers the app while the server can't be reached, so nothing is typed that
// can't be saved; it goes once /healthz answers again.
import { useSyncExternalStore } from 'react'
import { connection } from '../api/connection'

export function useServerUp(): boolean {
  return useSyncExternalStore(connection.subscribe, () => connection.up)
}

export function ServerDownOverlay() {
  if (useServerUp()) return null
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-stone-900/40 p-4 backdrop-blur-sm dark:bg-black/50">
      <div
        role="alert"
        className="flex max-w-sm items-center gap-3 rounded-2xl bg-white px-5 py-4 text-stone-800 shadow-2xl dark:bg-stone-800 dark:text-stone-100"
      >
        <span
          aria-hidden="true"
          className="size-5 shrink-0 animate-spin rounded-full border-2 border-stone-300 border-t-stone-700 dark:border-stone-600 dark:border-t-stone-200"
        />
        <p className="text-sm">
          <span className="font-medium">Can’t reach the server.</span> Reconnecting… Anything unsaved will be saved once
          it’s back.
        </p>
      </div>
    </div>
  )
}
