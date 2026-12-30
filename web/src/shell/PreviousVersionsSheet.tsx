// The Previous versions sheet, opened from the ⋯ menu: the Note's Versions
// (ADR 0006), newest first, each labelled with when it was kept. Every Device
// sees the same ones. Tapping one opens it in the sheet, compared with the
// Note's current text (#70), with Revert to this version (#71), and Back
// returns to the list. It slides up on a phone and is centred from `sm` up.
// Tapping the backdrop, Done or Escape closes it, and so does a Revert.
import type { Version, VersionSummary } from '@fridge-notes/shared'
import { useEffect, useState } from 'react'
import { getNote, getVersion, getVersions, type Note } from '../api/notes'
import type { NoteActions, RevertOutcome } from '../editor/note-session'
import { keptTimeLabel } from '../note-label'
import { useEscape } from '../use-escape'
import { Sheet } from './Sheet'
import { VersionComparison } from './VersionComparison'

export interface PreviousVersionsSheetProps {
  noteId: number
  /** The Note's label as shown now. */
  label: string
  /**
   * The note session's actions: `flush` saves pending typing first, so a
   * Version that save keeps is listed too, and `revert` makes a Version the
   * Note's Title and text through the editor's saves.
   */
  actions: NoteActions
  /**
   * After a Revert is in the editor, saved or to be saved with the next try,
   * or found the Note deleted elsewhere: the sheet closes.
   */
  onReverted: (keptAt: string, outcome: RevertOutcome) => void
  onClose: () => void
}

export function PreviousVersionsSheet({ noteId, label, actions, onReverted, onClose }: PreviousVersionsSheetProps) {
  const [versions, setVersions] = useState<VersionSummary[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [opened, setOpened] = useState<VersionSummary | null>(null)

  useEffect(() => {
    let live = true
    actions
      .flush()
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
  }, [noteId, actions])

  useEscape(onClose)

  return (
    <Sheet label={`Previous versions of “${label}”`} onBackdropTap={onClose}>
      <div className="mb-3 flex items-center gap-2">
        {opened && (
          <button type="button" className="rounded-lg px-2 py-1 text-stone-500 dark:text-stone-400" onClick={() => setOpened(null)}>
            Back
          </button>
        )}
        <h2 className="heading min-w-0 flex-1 truncate">
          {opened ? keptTimeLabel(opened.keptAt) : <>Previous versions of “{label}”</>}
        </h2>
        <button type="button" className="rounded-lg px-2 py-1 text-stone-500 dark:text-stone-400" onClick={onClose}>
          Done
        </button>
      </div>
      {opened ? (
        <OpenedVersion
          key={opened.id}
          noteId={noteId}
          versionId={opened.id}
          actions={actions}
          onReverted={(outcome) => onReverted(opened.keptAt, outcome)}
        />
      ) : failed ? (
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
            <li key={version.id}>
              <button type="button" className="block w-full py-2.5 text-left" onClick={() => setOpened(version)}>
                <time dateTime={version.keptAt}>{keptTimeLabel(version.keptAt)}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}

/**
 * A Version read-only, compared with the Note as the server has it now. The
 * sheet saved any pending typing when it opened, so that's this Device's text.
 */
function OpenedVersion({
  noteId,
  versionId,
  actions,
  onReverted,
}: {
  noteId: number
  versionId: number
  actions: NoteActions
  onReverted: (outcome: RevertOutcome) => void
}) {
  const [shown, setShown] = useState<{ version: Version; current: Note } | null>(null)
  const [failed, setFailed] = useState(false)
  const [reverting, setReverting] = useState(false)
  const [revertFailed, setRevertFailed] = useState(false)

  const onRevert = async (version: Version) => {
    setReverting(true)
    setRevertFailed(false)
    let outcome: RevertOutcome
    try {
      outcome = await actions.revert({ title: version.title, body: version.body })
    } catch (err) {
      // Nothing changed: the typing waiting couldn't be sent first.
      console.error('reverting to a previous version failed', err)
      setRevertFailed(true)
      setReverting(false)
      return
    }
    onReverted(outcome)
  }

  useEffect(() => {
    let live = true
    Promise.all([getVersion(noteId, versionId), getNote(noteId)]).then(
      ([version, current]) => live && setShown({ version, current }),
      (err: unknown) => {
        console.error('loading a previous version failed', err)
        if (live) setFailed(true)
      },
    )
    return () => {
      live = false
    }
  }, [noteId, versionId])

  if (failed)
    return (
      <p role="alert" className="py-2 text-sm text-red-700 dark:text-red-400">
        Couldn’t load this version. Check the connection and try again.
      </p>
    )
  if (!shown) return <p className="py-2 text-sm text-stone-400 dark:text-stone-500">Loading…</p>
  return (
    <>
      {revertFailed && (
        <p role="alert" className="mb-2 text-sm text-red-700 dark:text-red-400">
          Couldn’t revert to this version. Check the connection and try again.
        </p>
      )}
      <VersionComparison
        version={shown.version}
        current={shown.current}
        attachments={shown.current.attachments}
        onRevert={() => void onRevert(shown.version)}
        reverting={reverting}
      />
    </>
  )
}
