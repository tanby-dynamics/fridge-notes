// The notice above an Archived note's Title. Presentational only: the caller
// decides when it shows and what Unarchive does.

export function ArchivedNotice({ onUnarchive }: { onUnarchive: () => void }) {
  return (
    <p
      role="status"
      className="mb-4 rounded-lg border border-stone-200 bg-stone-100 px-3 py-2 text-sm text-stone-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200"
    >
      This note has been archived.{' '}
      <button
        type="button"
        onClick={onUnarchive}
        className="font-medium underline underline-offset-2 hover:text-stone-950 dark:hover:text-white"
      >
        Unarchive
      </button>
      .
    </p>
  )
}
