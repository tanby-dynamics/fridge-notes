// The ⋯ menu's items for the Current note. This is the one place to add them:
// append an item to the list below, and widen NoteMenuContext if it needs more.
import type { ReactNode } from 'react'
import { deleteNote, type Note } from '../api/notes'
import { noteLabel } from '../note-label'
import { exportPdf } from '../pdf/export'
import { AttachmentsSheet } from './AttachmentsSheet'
import { DeleteNoteDialog } from './DeleteNoteDialog'

export interface NoteMenuItem {
  /** Unique within the menu. */
  key: string
  label: string
  onSelect: () => void
  /** Shown in red, for destructive actions such as Delete note. */
  danger?: boolean
}

/**
 * What an item can use. App builds it, and only once the server has made the
 * Note: a ✎ New Note that's still pending has no items.
 */
export interface NoteMenuContext {
  /** The Current note, as it was loaded. */
  note: Note
  /** Its label as shown now, including a Title typed but not yet saved. */
  label: string
  /** Saves any pending autosave now. Export PDF needs it too. */
  flush: () => Promise<void>
  /** Shows another Note as the Current note (for example after a delete). */
  showNote: (note: Note) => void
  /** Reloads the notes list. */
  refreshList: () => void
  /** Shows a modal; it stays until the render's `close` is called. */
  openDialog: (render: (close: () => void) => ReactNode) => void
  /** Shows a short message at the top of the screen for a few seconds. */
  showMessage: (message: ReactNode) => void
}

/**
 * The items, in the order shown. Planned, in this order:
 * 📎 Attachments and links, 📄 Export PDF, 🗑 Delete note (danger).
 */
export function noteMenuItems(context: NoteMenuContext): NoteMenuItem[] {
  return [attachmentsItem(context), exportPdfItem(context), deleteNoteItem(context)]
}

function attachmentsItem({ note, label, flush, openDialog }: NoteMenuContext): NoteMenuItem {
  return {
    key: 'attachments',
    label: '📎 Attachments and links',
    onSelect: () =>
      openDialog((close) => <AttachmentsSheet noteId={note.id} label={label} flush={flush} onClose={close} />),
  }
}

function exportPdfItem({ note, flush }: NoteMenuContext): NoteMenuItem {
  return { key: 'export-pdf', label: '📄 Export PDF', onSelect: () => exportPdf(note.id, flush) }
}

function deleteNoteItem({ note, label, flush, showNote, openDialog, showMessage }: NoteMenuContext): NoteMenuItem {
  return {
    key: 'delete',
    label: '🗑 Delete note',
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
