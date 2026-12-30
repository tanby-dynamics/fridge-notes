// The ⋯ menu's items for the Current note. This is the one place to add them:
// append an item to the list below, and widen NoteMenuContext if it needs more.
import type { ReactNode } from 'react'
import { archiveNote, deleteNote, pinNote, unpinNote, type Note } from '../api/notes'
import { noteLabel } from '@fridge-notes/shared'
import type { NoteActions, RevertOutcome } from '../editor/note-session'
import {
  ArchiveIcon,
  AttachmentsIcon,
  DeleteIcon,
  ExportPdfIcon,
  PinIcon,
  PreviousVersionsIcon,
  UnarchiveIcon,
  UnpinIcon,
  type Icon,
} from '../icons'
import { keptTimeLabel } from '../note-label'
import { exportPdf } from '../pdf/export'
import { AttachmentsSheet } from './AttachmentsSheet'
import { DeleteNoteDialog } from './DeleteNoteDialog'
import { PreviousVersionsSheet } from './PreviousVersionsSheet'

export interface NoteMenuItem {
  /** Unique within the menu. */
  key: string
  label: string
  /** Drawn beside the label (icons.tsx). */
  icon: Icon
  onSelect: () => void
  /** Shown in red, for destructive actions such as Delete note. */
  danger?: boolean
}

/**
 * What an item can use. App builds it, and only once the server has made the
 * Note: a new Note that's still pending has no items (only TopBar's New note shows).
 */
export interface NoteMenuContext {
  /** The Current note, as it was loaded. */
  note: Note
  /** Its label as shown now, including a Title typed but not yet saved. */
  label: string
  /**
   * What the Note's session can do (editor/note-session.ts): `flush` saves
   * any pending autosave now, and `revert` makes a Version's Title and text
   * the Note's (ADR 0006) through the editor's saves.
   */
  actions: NoteActions
  /** Shows another Note as the Current note (for example after a delete). */
  showNote: (note: Note) => void
  /** Shows a modal; it stays until the render's `close` is called. */
  openDialog: (render: (close: () => void) => ReactNode) => void
  /** Shows a short message at the top of the screen for a few seconds. */
  showMessage: (message: ReactNode) => void
  /** Shows that an action failed, until the next one. */
  showError: (message: string) => void
  /** It's an Archived note, as this Device last heard. */
  archived: boolean
  /** Unarchives it and stays on it (the same as the notice's Unarchive). */
  unarchive: () => void
  /** It's a Pinned note, as this Device last heard. */
  pinned: boolean
  /** Tells the app it's now pinned, or not: the ⋯ menu and the notes list follow. */
  pinnedChanged: (pinned: boolean) => void
}

/**
 * The Note's items, in the order shown after New note: Attachments and links,
 * Previous versions, Export PDF, Pin to top (Unpin on a Pinned note, and left
 * out on an Archived note, which can't be pinned), Archive (Unarchive on an
 * Archived note), Delete note (danger).
 */
export function noteMenuItems(context: NoteMenuContext): NoteMenuItem[] {
  return [
    attachmentsItem(context),
    previousVersionsItem(context),
    exportPdfItem(context),
    ...(context.archived ? [] : [pinItem(context)]),
    context.archived ? unarchiveItem(context) : archiveItem(context),
    deleteNoteItem(context),
  ]
}

function attachmentsItem({ note, label, actions, openDialog }: NoteMenuContext): NoteMenuItem {
  return {
    key: 'attachments',
    label: 'Attachments and links',
    icon: AttachmentsIcon,
    onSelect: () =>
      openDialog((close) => <AttachmentsSheet noteId={note.id} label={label} flush={actions.flush} onClose={close} />),
  }
}

// On every Note, Archived notes included, and never disabled: with none kept
// yet, the sheet says so.
function previousVersionsItem({ note, label, actions, openDialog, showMessage }: NoteMenuContext): NoteMenuItem {
  return {
    key: 'previous-versions',
    label: 'Previous versions',
    icon: PreviousVersionsIcon,
    onSelect: () =>
      openDialog((close) => (
        <PreviousVersionsSheet
          noteId={note.id}
          label={label}
          actions={actions}
          onReverted={(keptAt, outcome) => {
            close()
            const message = REVERTED[outcome]
            if (message) showMessage(message(keptTimeLabel(keptAt)))
          }}
          onClose={close}
        />
      )),
  }
}

// What's said after a Revert. One not saved yet is in the editor and saved
// with the next try, as typing is, so it isn't a failure. One on a Note
// deleted elsewhere says nothing: the editor says the Note has gone.
const REVERTED: Record<RevertOutcome, ((kept: string) => ReactNode) | null> = {
  saved: (kept) => <>Reverted to the version from {kept}.</>,
  unsaved: (kept) => <>Reverted to the version from {kept}. It’ll be saved once the server can be reached.</>,
  deleted: null,
}

function exportPdfItem({ note, actions }: NoteMenuContext): NoteMenuItem {
  return { key: 'export-pdf', label: 'Export PDF', icon: ExportPdfIcon, onSelect: () => exportPdf(note.id, actions.flush) }
}

// Pin to top, or Unpin on a Pinned note: at once, with no dialog, and the
// Device stays on the Note.
function pinItem({ note, label, actions, showMessage, showError, pinned, pinnedChanged }: NoteMenuContext): NoteMenuItem {
  const pin = !pinned
  return {
    key: 'pin',
    label: pin ? 'Pin to top' : 'Unpin',
    icon: pin ? PinIcon : UnpinIcon,
    onSelect: async () => {
      try {
        // A save still waiting lands on the Note first.
        await actions.flush()
        await (pin ? pinNote : unpinNote)(note.id)
      } catch (err) {
        return showError(`Couldn’t ${pin ? 'pin' : 'unpin'} this note: ${String(err)}`)
      }
      pinnedChanged(pin)
      showMessage(
        <>
          {pin ? 'Pinned' : 'Unpinned'} <b>{label}</b>.
        </>,
      )
    },
  }
}

// At once, with no dialog: nothing is lost.
function archiveItem({ note, label, actions, showNote, showMessage, showError }: NoteMenuContext): NoteMenuItem {
  return {
    key: 'archive',
    label: 'Archive',
    icon: ArchiveIcon,
    onSelect: async () => {
      let now: Note
      try {
        // A save still waiting lands on the Note before it's put away.
        await actions.flush()
        now = await archiveNote(note.id)
      } catch (err) {
        return showError(`Couldn’t archive this note: ${String(err)}`)
      }
      showNote(now)
      showMessage(
        <>
          Archived <b>{label}</b>. Now showing <b>{noteLabel(now)}</b>.
        </>,
      )
    },
  }
}

function unarchiveItem({ unarchive }: NoteMenuContext): NoteMenuItem {
  return { key: 'unarchive', label: 'Unarchive', icon: UnarchiveIcon, onSelect: unarchive }
}

function deleteNoteItem({ note, label, actions, showNote, openDialog, showMessage }: NoteMenuContext): NoteMenuItem {
  return {
    key: 'delete',
    label: 'Delete note',
    icon: DeleteIcon,
    danger: true,
    onSelect: () =>
      openDialog((close) => (
        <DeleteNoteDialog
          label={label}
          onCancel={close}
          onDelete={async () => {
            // A save still waiting would otherwise land on the deleted Note.
            await actions.flush()
            const now = await deleteNote(note.id)
            close()
            showNote(now)
            showMessage(
              <>
                Deleted <b>{label}</b>. Now showing <b>{noteLabel(now)}</b>.
              </>,
            )
          }}
        />
      )),
  }
}
