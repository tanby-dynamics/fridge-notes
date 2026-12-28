// The Backup/Restore dialog (#53), opened from the app menu. Its Backup section
// downloads every Note and Attachment as one zip. It slides up on a phone and
// is centred from `sm` up; tapping the backdrop, Close or Escape closes it.
import { useEffect, useId, useState } from 'react'
import { backupUrl } from '../api/backup'
import { useEscape } from '../use-escape'

export interface BackupRestoreDialogProps {
  onClose: () => void
}

export function BackupRestoreDialog({ onClose }: BackupRestoreDialogProps) {
  const headingId = useId()
  const backupId = useId()
  // Mounted below the screen, then slid into place on the next frame.
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  useEscape(onClose)

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center transition-colors duration-200 sm:items-center sm:p-6 ${shown ? 'bg-black/40' : 'bg-black/0'}`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className={`max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl dark:bg-stone-900 transition-[translate,opacity] duration-200 sm:rounded-2xl ${
          shown ? 'translate-y-0 sm:opacity-100' : 'translate-y-full sm:translate-y-0 sm:opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center gap-2">
          <h2 id={headingId} className="heading min-w-0 flex-1 truncate text-lg">
            Backup/Restore
          </h2>
          <button type="button" className="rounded-lg px-2 py-1 text-stone-500 dark:text-stone-400" onClick={onClose}>
            Close
          </button>
        </div>
        <section aria-labelledby={backupId} className="mb-2">
          <h3 id={backupId} className="heading mb-2 text-xs uppercase text-stone-500 dark:text-stone-400">
            Backup
          </h3>
          <p className="mb-3 text-sm text-stone-600 dark:text-stone-400">
            Every note, archived notes included, with its images and files, in one zip file.
          </p>
          <a
            href={backupUrl()}
            download
            className="inline-block rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white dark:bg-sky-500 dark:text-stone-950"
          >
            Download backup
          </a>
        </section>
      </div>
    </div>
  )
}
