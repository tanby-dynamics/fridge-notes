// The non-blocking "changed elsewhere, reload?" banner. Presentational only: the
// caller decides when it shows (useChangedElsewhere) and what Reload does.

export function ChangedElsewhereBanner({ onReload, reloading = false }: { onReload: () => void; reloading?: boolean }) {
  return (
    <div
      role="status"
      className="flex items-center gap-3 border-b border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-100"
    >
      <span className="min-w-0 flex-1">This note was changed elsewhere. Reload?</span>
      <button
        type="button"
        onClick={onReload}
        disabled={reloading}
        className="shrink-0 rounded-md bg-amber-600 px-3 py-1 font-medium text-white hover:bg-amber-700 disabled:opacity-60"
      >
        Reload
      </button>
    </div>
  )
}
