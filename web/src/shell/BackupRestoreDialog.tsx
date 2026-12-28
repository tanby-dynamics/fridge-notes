// The Backup/Restore dialog (#53), opened from the app menu. Its Backup section
// downloads every Note and Attachment as one zip; its Restore section uploads
// one back (#55), adding every backed-up Note alongside those already here.
// It slides up on a phone and is centred from `sm` up; tapping the backdrop,
// Close or Escape closes it, except while a Restore runs.
import type { RestoreSummary } from '@fridge-notes/shared'
import { useEffect, useId, useState } from 'react'
import { backupUrl, restoreBackup } from '../api/backup'
import { useEscape } from '../use-escape'

export interface BackupRestoreDialogProps {
  onClose: () => void
  /** A Restore applied: the notes list (and perhaps the Current note) is out of date. */
  onRestored: () => void
}

type RestoreState =
  | { step: 'idle' }
  /** `progress` is the upload's, 0 to 1; once it's all sent the server is still restoring. */
  | { step: 'running'; progress: number }
  | { step: 'done'; summary: RestoreSummary }
  | { step: 'failed'; message: string }

export function BackupRestoreDialog({ onClose, onRestored }: BackupRestoreDialogProps) {
  const headingId = useId()
  const backupId = useId()
  const restoreId = useId()
  const fileId = useId()
  const [file, setFile] = useState<File | null>(null)
  const [restore, setRestore] = useState<RestoreState>({ step: 'idle' })
  const running = restore.step === 'running'
  // Mounted below the screen, then slid into place on the next frame.
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  useEscape(onClose, !running)
  const close = () => {
    if (!running) onClose()
  }

  const start = () => {
    if (!file) return
    setRestore({ step: 'running', progress: 0 })
    restoreBackup(file, 'keep-both', (progress) => setRestore({ step: 'running', progress })).then(
      (summary) => {
        setRestore({ step: 'done', summary })
        onRestored()
      },
      (err: unknown) => setRestore({ step: 'failed', message: err instanceof Error ? err.message : String(err) }),
    )
  }

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center transition-colors duration-200 sm:items-center sm:p-6 ${shown ? 'bg-black/40' : 'bg-black/0'}`}
      onClick={close}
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
          <button
            type="button"
            className="rounded-lg px-2 py-1 text-stone-500 disabled:opacity-50 dark:text-stone-400"
            onClick={close}
            disabled={running}
          >
            Close
          </button>
        </div>
        <section aria-labelledby={backupId} className="mb-6">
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
        <section aria-labelledby={restoreId} className="mb-2">
          <h3 id={restoreId} className="heading mb-2 text-xs uppercase text-stone-500 dark:text-stone-400">
            Restore
          </h3>
          <p className="mb-3 text-sm text-stone-600 dark:text-stone-400">
            Adds every note in a backup alongside the notes already here, keeping both copies of any that match.
          </p>
          <label htmlFor={fileId} className="mb-1 block text-sm font-medium">
            Backup file
          </label>
          <input
            id={fileId}
            type="file"
            accept=".zip,application/zip"
            disabled={running}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null)
              setRestore({ step: 'idle' })
            }}
            className="mb-3 block w-full text-sm text-stone-600 file:mr-3 file:rounded-lg file:border-0 file:bg-stone-100 file:px-3 file:py-2 file:text-stone-800 dark:text-stone-400 dark:file:bg-stone-800 dark:file:text-stone-100"
          />
          <button
            type="button"
            className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-50 dark:bg-sky-500 dark:text-stone-950"
            onClick={start}
            disabled={!file || running}
          >
            Restore
          </button>
          {restore.step === 'running' && (
            <div className="mt-3">
              <progress
                aria-label="Restore progress"
                className="h-2 w-full accent-sky-600 dark:accent-sky-500"
                max={1}
                // Indeterminate once it's all uploaded: the server is still restoring.
                value={restore.progress < 1 ? restore.progress : undefined}
              />
              <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
                {restore.progress < 1 ? `Uploading… ${Math.round(restore.progress * 100)}%` : 'Restoring…'}
              </p>
            </div>
          )}
          {restore.step === 'done' && (
            <p role="status" className="mt-3 text-sm text-stone-700 dark:text-stone-300">
              Restored: {restore.summary.added} added, {restore.summary.replaced} replaced, {restore.summary.skipped} skipped
            </p>
          )}
          {restore.step === 'failed' && (
            <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-400">
              Couldn’t restore: {restore.message}
            </p>
          )}
        </section>
      </div>
    </div>
  )
}
