// An opened Version (#70, ADR 0006), read-only, compared with the Note's
// current Title and text in one column (the line comparison, note-text/compare):
// what a Revert would bring back is highlighted, what it would remove stays
// where it was, struck through and faded, and the rest is shown normally. Lines
// are drawn as the editor draws them, Images and Files included; a token whose
// Attachment no longer exists stays plain text, as everywhere else. Its Revert
// to this version (#71) is disabled when the Version is the same as now.
import type { Attachment, NoteText } from '@fridge-notes/shared'
import { Fragment, type ReactNode } from 'react'
import { KINDS } from '../attachment-kinds'
import { FilePillLabel, filePillClass } from '../editor/FilePill'
import { NoteImage } from '../editor/NoteImage'
import { blockDrawer } from '../note-text/blocks'
import { compareNotes, type LineIn } from '../note-text/compare'
import { lineToBlocks } from '../note-text/convert'

export interface VersionComparisonProps {
  version: NoteText
  /** The Note's Title and text as they are now. */
  current: NoteText
  /** The Note's current Attachments: only their tokens show as Images and Files. */
  attachments: readonly Attachment[]
  /** Revert to this version: makes it the Note's Title and text. */
  onRevert: () => void
  /** True while a Revert is under way, so it can't be started twice. */
  reverting?: boolean
}

/** How a line a Revert changes is marked: one it brings back is highlighted, one it removes is struck through. */
const MARKED: Record<'broughtBack' | 'removed', (key: number, children: ReactNode) => ReactNode> = {
  broughtBack: (key, children) => (
    <ins key={key} className="block rounded bg-amber-100 no-underline dark:bg-amber-900/50">
      {children}
    </ins>
  ),
  removed: (key, children) => (
    <del key={key} className="block text-stone-400 line-through opacity-60 dark:text-stone-500">
      {children}
    </del>
  ),
}

/**
 * What a Revert does to a line, compared from the current text (the first)
 * to the Version (the second): one only in the Version comes back, and one
 * only in the current text goes.
 */
const REVERT_WOULD: Record<Exclude<LineIn, 'both'>, keyof typeof MARKED> = { second: 'broughtBack', first: 'removed' }

export function VersionComparison({ version, current, attachments, onRevert, reverting = false }: VersionComparisonProps) {
  const byId = new Map(attachments.map((a) => [a.id, a]))
  // Compared from the current text to the Version: what goes, then what replaces it.
  const lines = compareNotes(current, version)

  const block = blockDrawer({
    attachment: (kind, id, key) => {
      const found = byId.get(id)
      return kind === 'image' ? (
        <NoteImage
          key={key}
          attachmentId={id}
          name={found?.filename ?? KINDS.image.name}
          width={found?.width ?? undefined}
          height={found?.height ?? undefined}
          loading="lazy"
          className="my-3 rounded-lg object-contain"
          style={{ maxHeight: '60svh' }}
        />
      ) : (
        <span key={key} className={filePillClass()}>
          <FilePillLabel name={found?.filename ?? KINDS.file.name} size={found?.size} />
        </span>
      )
    },
    linksInNewTab: true,
    disabledCheckboxes: true,
  })

  // One check for both: a Version that's the same as now has nothing for a Revert to change.
  const same = lines.every((l) => l.in === 'both')
  return (
    <>
      <button
        type="button"
        className="mb-3 rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white disabled:opacity-50 dark:bg-sky-500 dark:text-stone-950"
        disabled={same || reverting}
        onClick={onRevert}
      >
        Revert to this version
      </button>
      <p className="mb-2 text-sm text-stone-500 dark:text-stone-400">
        {same ? (
          'Same as now'
        ) : (
          <>
            <span className="rounded bg-amber-100 px-1 dark:bg-amber-900/50">Highlighted</span> lines come back with a
            Revert. <span className="line-through opacity-60">Struck through</span> ones go.
          </>
        )}
      </p>
      <article className="note-text break-words">
        {lines.map((l, key) => {
          const drawn =
            l.part === 'title' ? <h1 className="note-title">{l.line}</h1> : lineToBlocks(l.line, attachments).map(block)
          // Unchanged lines aren't wrapped, so neighbouring list items still sit together.
          return l.in === 'both' ? <Fragment key={key}>{drawn}</Fragment> : MARKED[REVERT_WOULD[l.in]](key, drawn)
        })}
      </article>
    </>
  )
}
