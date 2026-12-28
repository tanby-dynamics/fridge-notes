// "Replace everything?" (#58): the confirmation behind a Replace everything
// Restore. It says how many Notes will be deleted, Archived notes included, and
// offers to download a Backup first. Only Cancel (or Escape) closes it without
// restoring; a tap on the backdrop doesn't, as with "Delete this note?".
import { useId } from 'react'
import { backupUrl } from '../api/backup'
import { useEscape } from '../use-escape'

export interface ReplaceEverythingDialogProps {
  /** How many Notes are here now, Archived notes included: all of them will be deleted. */
  count: number
  onCancel: () => void
  /** Starts the Restore; the dialog closes. */
  onConfirm: () => void
}

export function ReplaceEverythingDialog({ count, onCancel, onConfirm }: ReplaceEverythingDialogProps) {
  const headingId = useId()
  useEscape(onCancel)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6" onClick={(e) => e.stopPropagation()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl dark:bg-stone-900"
      >
        <h2 id={headingId} className="heading mb-1 text-lg">
          Replace everything?
        </h2>
        <p className="mb-4 text-sm text-stone-600 dark:text-stone-400">
          Every note here, archived notes included, and its images and files will be gone for everyone, and the
          backup’s notes put in their place. This can’t be undone.
        </p>
        <a
          href={backupUrl()}
          download
          className="mb-4 inline-block text-sm font-semibold text-sky-700 underline dark:text-sky-400"
        >
          Download a backup first
        </a>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="rounded-lg px-4 py-2" onClick={onCancel} autoFocus>
            Cancel
          </button>
          <button type="button" className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white dark:bg-red-500" onClick={onConfirm}>
            Delete {count} {count === 1 ? 'note' : 'notes'} and restore
          </button>
        </div>
      </div>
    </div>
  )
}
