// The client side of the Attachment API. Its shapes are shared/src/api.ts.
import { opensInBrowser, type Attachment, type AttachmentKind } from '@fridge-notes/shared'
import { DISK_FULL_MESSAGE, said, sendWithProgress, type Answer } from './send-with-progress'

/** Where an Attachment's original is served, byte for byte. */
export const attachmentUrl = (id: number) => `/api/attachments/${id}`

/**
 * How Open opens an Attachment, as a link's attributes: in a new tab when
 * the browser shows its type (the server serves exactly those inline),
 * otherwise as a download.
 */
export function openAttachmentProps(attachment: Pick<Attachment, 'id' | 'filename' | 'mimeType'>) {
  const href = attachmentUrl(attachment.id)
  return opensInBrowser(attachment.mimeType)
    ? { href, target: '_blank', rel: 'noopener' }
    : { href, download: attachment.filename }
}

/**
 * Where an Image is shown from: its display variant, or the original when it
 * has none (the server decides). Use attachmentUrl for the full-size original.
 */
export const imageUrl = (id: number) => `${attachmentUrl(id)}/display`

/** An upload that failed, with a message fit to show in its placeholder. */
export class UploadError extends Error {
  override name = 'UploadError'
}

/** Uploads one file as an Attachment of a Note, reporting progress from 0 to 1. */
export async function uploadAttachment(
  noteId: number,
  file: File,
  kind: AttachmentKind,
  onProgress: (fraction: number) => void,
): Promise<Attachment> {
  const form = new FormData()
  form.append('file', file, file.name)
  const answer = await sendWithProgress(`/api/notes/${noteId}/attachments?kind=${kind}`, form, onProgress)
  if (!answer) throw new UploadError('The upload failed: check the connection and try again')
  if (answer.status === 201) return answer.body as Attachment
  throw new UploadError(failureMessage(answer))
}

function failureMessage({ status, body }: Answer): string {
  if (status === 507) return DISK_FULL_MESSAGE
  if (status === 413) return said(body, 'message') ?? 'This file is over the upload cap'
  if (status === 404) return 'This note was deleted, so the upload stopped'
  if (status === 409) return 'This note was replaced by a restore, so the upload stopped'
  if (status === 410) return 'The upload took over an hour and was abandoned'
  return `The upload failed (${status})`
}
