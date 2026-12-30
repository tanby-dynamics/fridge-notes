// The Previous versions sheet, opened from the ⋯ menu: the Note's Versions
// (ADR 0006), newest first, each labelled with when it was kept. Every Device
// sees the same ones. It slides up on a phone and is centred from `sm` up.
// Tapping the backdrop, Done or Escape closes it.
import type { VersionSummary } from '@fridge-notes/shared'
import { useEffect, useState } from 'react'
import { getVersions } from '../api/notes'
import { keptTimeLabel } from '../note-label'
import { useEscape } from '../use-escape'
import { Sheet } from './Sheet'

export interface PreviousVersionsSheetProps {
  noteId: number
  /** The Note's label as shown now. */
  label: string
  /** Saves pending typing first, so a Version that save keeps is listed too. */
  flush: () => Promise<void>
  onClose: () => void
}

export function PreviousVersionsSheet({ noteId, label, flush, onClose }: PreviousVersionsSheetProps) {
  const [versions, setVersions] = useState<VersionSummary[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let live = true
    flush()
      .then(() => getVersions(noteId))
      .then(
        (fresh) => live && setVersions(fresh),
        (err: unknown) => {
          console.error('loading previous versions failed', err)
          if (live) setFailed(true)
        },
      )
    return () => {
      live = false
    }
  }, [noteId, flush])

  useEscape(onClose)

  return (
    <Sheet label={`Previous versions of “${label}”`} onBackdropTap={onClose}>
      <div className="mb-3 flex items-center gap-2">
        <h2 className="heading min-w-0 flex-1 truncate">Previous versions of “{label}”</h2>
        <button type="button" className="rounded-lg px-2 py-1 text-stone-500 dark:text-stone-400" onClick={onClose}>
          Done
        </button>
      </div>
      {failed ? (
        <p role="alert" className="py-2 text-sm text-red-700 dark:text-red-400">
          Couldn’t load the previous versions. Check the connection and try again.
        </p>
      ) : !versions ? (
        <p className="py-2 text-sm text-stone-400 dark:text-stone-500">Loading…</p>
      ) : versions.length === 0 ? (
        <p className="py-2 text-sm text-stone-400 dark:text-stone-500">
          No previous versions yet. They’re kept now and then while you edit.
        </p>
      ) : (
        <ul className="divide-y divide-stone-100 dark:divide-stone-800">
          {versions.map((version) => (
            <li key={version.id} className="py-2.5">
              <time dateTime={version.keptAt}>{keptTimeLabel(version.keptAt)}</time>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}
