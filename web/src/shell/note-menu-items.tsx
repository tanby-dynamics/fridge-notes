// The ⋯ menu's items for the Current note. This is the one place to add them:
// append an item to the list below, and widen NoteMenuContext if it needs more.
import type { ReactNode } from 'react'
import { archiveNote, deleteNote, type Note } from '../api/notes'
import { noteLabel, type NoteText } from '@fridge-notes/shared'
import {
  ArchiveIcon,
  AttachmentsIcon,
  DeleteIcon,
  ExportPdfIcon,
  PreviousVersionsIcon,
  UnarchiveIcon,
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
  /** Saves any pending autosave now. Export PDF needs it too. */
  flush: () => Promise<void>
  /**
   * Reverts it to a Version's Title and text (ADR 0006): saves pending typing,
   * then saves the Version as an ordinary save, and the editor shows it.
   */
  revert: (version: NoteText) => Promise<void>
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
}

/**
 * The Note's items, in the order shown after New note: Attachments and links,
 * Previous versions, Export PDF, Archive (Unarchive on an Archived note),
 * Delete note (danger).
 */
export function noteMenuItems(context: NoteMenuContext): NoteMenuItem[] {
  return [
    attachmentsItem(context),
    previousVersionsItem(context),
    exportPdfItem(context),
    context.archived ? unarchiveItem(context) : archiveItem(context),
    deleteNoteItem(context),
  ]
}

function attachmentsItem({ note, label, flush, openDialog }: NoteMenuContext): NoteMenuItem {
  return {
    key: 'attachments',
    label: 'Attachments and links',
    icon: AttachmentsIcon,
    onSelect: () =>
      openDialog((close) => <AttachmentsSheet noteId={note.id} label={label} flush={flush} onClose={close} />),
  }
}

// On every Note, Archived notes included, and never disabled: with none kept
// yet, the sheet says so.
function previousVersionsItem({ note, label, flush, revert, openDialog, showMessage }: NoteMenuContext): NoteMenuItem {
  return {
    key: 'previous-versions',
    label: 'Previous versions',
    icon: PreviousVersionsIcon,
    onSelect: () =>
      openDialog((close) => (
        <PreviousVersionsSheet
          noteId={note.id}
          label={label}
          flush={flush}
          revert={revert}
          onReverted={(keptAt) => {
            close()
            showMessage(<>Reverted to the version from {keptTimeLabel(keptAt)}.</>)
          }}
          onClose={close}
        />
      )),
  }
}

function exportPdfItem({ note, flush }: NoteMenuContext): NoteMenuItem {
  return { key: 'export-pdf', label: 'Export PDF', icon: ExportPdfIcon, onSelect: () => exportPdf(note.id, flush) }
}

// At once, with no dialog: nothing is lost.
function archiveItem({ note, label, flush, showNote, showMessage, showError }: NoteMenuContext): NoteMenuItem {
  return {
    key: 'archive',
    label: 'Archive',
    icon: ArchiveIcon,
    onSelect: async () => {
      let now: Note
      try {
        // A save still waiting lands on the Note before it's put away.
        await flush()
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

function deleteNoteItem({ note, label, flush, showNote, openDialog, showMessage }: NoteMenuContext): NoteMenuItem {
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
            await flush()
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
