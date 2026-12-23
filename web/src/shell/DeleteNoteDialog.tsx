// "Delete this note?": the confirmation behind ⋯ → Delete note. Only Cancel
// (or Escape) closes it without deleting; a tap on the backdrop doesn't.
import { useEffect, useId, useState } from 'react'

export interface DeleteNoteDialogProps {
  /** The Note's label: its Title, or its creation-date label. */
  label: string
  onCancel: () => void
  /** Deletes the Note. A rejection is shown in the dialog, which stays open. */
  onDelete: () => Promise<void>
}

export function DeleteNoteDialog({ label, onCancel, onDelete }: DeleteNoteDialogProps) {
  const headingId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onCancel])

  const confirm = () => {
    setBusy(true)
    setError(null)
    onDelete().catch((err: unknown) => {
      setError(`Couldn’t delete the note: ${String(err)}`)
      setBusy(false)
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl"
      >
        <h2 id={headingId} className="mb-1 text-lg font-semibold">
          Delete this note?
        </h2>
        <p className="mb-4 text-sm text-stone-600 [overflow-wrap:anywhere]">
          “{label}” and its Attachments will be gone for everyone. This can’t be undone.
        </p>
        {error && (
          <p role="alert" className="mb-4 text-sm text-red-700">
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
      </div>
    </div>
  )
}
