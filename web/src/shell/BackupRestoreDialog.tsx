// The Backup/Restore dialog (#53), opened from the app menu. Its Backup section
// downloads every Note and Attachment as one zip; its Restore section uploads
// one back (#55) in the chosen mode. Keep both adds every backed-up Note
// alongside those already here; Replace everything (#58) first asks to confirm
// deleting every Note here.
// It slides up on a phone and is centred from `sm` up; tapping the backdrop,
// Close or Escape closes it, except while a Restore runs.
import { RESTORE_MODES, type RestoreMode, type RestoreSummary } from '@fridge-notes/shared'
import { useEffect, useId, useState } from 'react'
import { backupUrl, restoreBackup } from '../api/backup'
import { listNotes } from '../api/notes'
import { useEscape } from '../use-escape'
import { ReplaceEverythingDialog } from './ReplaceEverythingDialog'

/** How the dialog offers each Restore mode. */
const MODES: Record<RestoreMode, { label: string; description: string }> = {
  'keep-both': {
    label: 'Keep both',
    description: 'Adds every note in the backup alongside the notes here, keeping both copies of any that match.',
  },
  'replace-everything': {
    label: 'Replace everything',
    description: 'Deletes every note here, archived notes included, and puts the backup’s notes in their place.',
  },
}

export interface BackupRestoreDialogProps {
  onClose: () => void
  /** A Restore applied in `mode`: the notes list (and perhaps the Current note) is out of date. */
  onRestored: (mode: RestoreMode) => void
}

type RestoreState =
  | { step: 'idle' }
  /** Replace everything is asking to delete `count` Notes first. */
  | { step: 'confirming'; count: number }
  /** `progress` is the upload's, 0 to 1; once it's all sent the server is still restoring. */
  | { step: 'running'; progress: number }
  | { step: 'done'; summary: RestoreSummary }
  | { step: 'failed'; message: string }

export function BackupRestoreDialog({ onClose, onRestored }: BackupRestoreDialogProps) {
  const headingId = useId()
  const backupId = useId()
  const restoreId = useId()
  const fileId = useId()
  const modeId = useId()
  const [file, setFile] = useState<File | null>(null)
  const [mode, setMode] = useState<RestoreMode>('keep-both')
  const [restore, setRestore] = useState<RestoreState>({ step: 'idle' })
  const running = restore.step === 'running'
  const confirming = restore.step === 'confirming'
  // Mounted below the screen, then slid into place on the next frame.
  const [shown, setShown] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  // While confirming, Escape belongs to the confirmation, which it cancels.
  useEscape(onClose, !running && !confirming)
  const close = () => {
    if (!running && !confirming) onClose()
  }

  const failed = (err: unknown) => setRestore({ step: 'failed', message: err instanceof Error ? err.message : String(err) })
  const run = () => {
    if (!file) return
    setRestore({ step: 'running', progress: 0 })
    restoreBackup(file, mode, (progress) => setRestore({ step: 'running', progress })).then((summary) => {
      setRestore({ step: 'done', summary })
      onRestored(mode)
    }, failed)
  }
  // Replace everything says how many Notes it will delete, counted now, Archived notes included.
  const start = () => {
    if (mode !== 'replace-everything') return run()
    listNotes({ includeArchived: true }).then((all) => setRestore({ step: 'confirming', count: all.length }), failed)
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
          <fieldset className="mb-3" disabled={running}>
            <legend className="mb-1 text-sm font-medium">Mode</legend>
            {RESTORE_MODES.map((m) => (
              <div key={m} className="flex items-start gap-2 py-1">
                <input
                  id={`${modeId}-${m}`}
                  type="radio"
                  name={modeId}
                  value={m}
                  checked={mode === m}
                  onChange={() => {
                    setMode(m)
                    setRestore({ step: 'idle' })
                  }}
                  aria-describedby={`${modeId}-${m}-description`}
                  className="mt-1 accent-sky-600 dark:accent-sky-500"
                />
                <div>
                  <label htmlFor={`${modeId}-${m}`} className="block text-sm font-medium">
                    {MODES[m].label}
                  </label>
                  <p id={`${modeId}-${m}-description`} className="text-sm text-stone-600 dark:text-stone-400">
                    {MODES[m].description}
                  </p>
                </div>
              </div>
            ))}
          </fieldset>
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
      {restore.step === 'confirming' && (
        <ReplaceEverythingDialog count={restore.count} onCancel={() => setRestore({ step: 'idle' })} onConfirm={run} />
      )}
    </div>
  )
}
