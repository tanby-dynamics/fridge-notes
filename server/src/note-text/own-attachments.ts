// Which of a Note's Attachment tokens count (ADR 0003), when the Note is read
// with plain SQL: its complete Attachments' ids come back comma-separated.
import { ownAttachments } from '@fridge-notes/shared'

/** A correlated subquery for a row of `notes`: its complete Attachments' ids, comma-separated, or NULL. */
export const OWN_ATTACHMENT_IDS = `(SELECT group_concat(a.id) FROM attachments a WHERE a.note_id = notes.id AND a.status = 'complete')`

/** The isOwnAttachment test, from the value of OWN_ATTACHMENT_IDS. */
export const ownAttachmentIds = (ids: string | null): ((id: number) => boolean) =>
  ownAttachments((ids ? ids.split(',') : []).map((id) => ({ id: Number(id) })))
