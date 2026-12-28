// "Delete this note?": the confirmation behind ⋯ → Delete note. Only Cancel
// (or Escape) closes it without deleting; a tap on the backdrop doesn't.
import { useState } from 'react'
import { useEscape } from '../use-escape'
import { ConfirmDialog } from './ConfirmDialog'

export interface DeleteNoteDialogProps {
  /** The Note's label: its Title, or its creation-date label. */
  label: string
  onCancel: () => void
  /** Deletes the Note. A rejection is shown in the dialog, which stays open. */
  onDelete: () => Promise<void>
}

export function DeleteNoteDialog({ label, onCancel, onDelete }: DeleteNoteDialogProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEscape(onCancel, !busy)

  const confirm = () => {
    setBusy(true)
    setError(null)
    onDelete().catch((err: unknown) => {
      setError(`Couldn’t delete the note: ${String(err)}`)
      setBusy(false)
    })
  }

  return (
    <ConfirmDialog heading="Delete this note?">
      <p className="mb-4 text-sm text-stone-600 [overflow-wrap:anywhere] dark:text-stone-400">
        “{label}” and its Attachments will be gone for everyone. This can’t be undone.
      </p>
      {error && (
        <p role="alert" className="mb-4 text-sm text-red-700 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="rounded-lg px-4 py-2" onClick={onCancel} disabled={busy} autoFocus>
          Cancel
        </button>
        <button
          type="button"
          className="rounded-lg bg-red-600 px-4 py-2 font-semibold text-white disabled:opacity-60"
          onClick={confirm}
          disabled={busy}
        >
          Delete
        </button>
      </div>
    </ConfirmDialog>
  )
}
