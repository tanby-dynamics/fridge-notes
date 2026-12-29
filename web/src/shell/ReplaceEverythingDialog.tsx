// "Replace everything?" (#58): the confirmation behind a Replace everything
// Restore. It says how many Notes will be deleted, Archived notes included, and
// offers to download a Backup first. Only Cancel (or Escape) closes it without
// restoring; a tap on the backdrop doesn't, as with "Delete this note?".
import { backupUrl } from '../api/backup'
import { useEscape } from '../use-escape'
import { ConfirmDialog } from './ConfirmDialog'

export interface ReplaceEverythingDialogProps {
  /** How many Notes are here now, Archived notes included: all of them will be deleted. */
  count: number
  onCancel: () => void
  /** Starts the Restore; the dialog closes. */
  onConfirm: () => void
}

export function ReplaceEverythingDialog({ count, onCancel, onConfirm }: ReplaceEverythingDialogProps) {
  useEscape(onCancel)

  return (
    // Opened over the Backup/Restore dialog, whose backdrop tap would close it.
    <ConfirmDialog heading="Replace everything?" containTaps>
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
    </ConfirmDialog>
  )
}
