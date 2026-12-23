// The client side of the Attachment API. Shapes mirror server/src/attachments/store.ts.
import { opensInBrowser, type AttachmentKind } from '@fridge-notes/shared'

export interface Attachment {
  id: number
  noteId: number
  kind: AttachmentKind
  filename: string
  /** As the browser sent it. */
  mimeType: string
  /** Bytes. */
  size: number
  /** ISO 8601, UTC. */
  createdAt: string
  /**
   * An Image's upright pixel size, as the server read it at upload; null when
   * it couldn't (a HEIC, a corrupt file) and always null for a File. The
   * display variant has the same aspect ratio, so these reserve its space.
   */
  width: number | null
  height: number | null
  /** Whether imageUrl serves a display variant (WebP, at most 1600 px wide) rather than the original. */
  hasVariant: boolean
}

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

/**
 * Uploads one file as an Attachment of a Note, reporting progress from 0 to 1.
 * XMLHttpRequest rather than fetch, because only it reports upload progress.
 */
export function uploadAttachment(
  noteId: number,
  file: File,
  kind: AttachmentKind,
  onProgress: (fraction: number) => void,
): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `/api/notes/${noteId}/attachments?kind=${kind}`)
    xhr.responseType = 'json'
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      if (xhr.status === 201) return resolve(xhr.response as Attachment)
      reject(new UploadError(failureMessage(xhr.status, xhr.response)))
    }
    xhr.onerror = () => reject(new UploadError('The upload failed: check the connection and try again'))
    const form = new FormData()
    form.append('file', file, file.name)
    xhr.send(form)
  })
}

function failureMessage(status: number, body: unknown): string {
  const said = (key: string) =>
    typeof body === 'object' && body !== null && key in body ? String((body as Record<string, unknown>)[key]) : null
  if (status === 507) return 'Not enough space on the server'
  if (status === 413) return said('message') ?? 'This file is over the upload cap'
  if (status === 404) return 'This note was deleted, so the upload stopped'
  if (status === 410) return 'The upload took over an hour and was abandoned'
  return `The upload failed (${status})`
}
