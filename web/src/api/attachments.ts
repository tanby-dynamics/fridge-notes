// The client side of the Attachment API. Shapes mirror server/src/attachments/store.ts.

export interface Attachment {
  id: number
  noteId: number
  kind: 'image' | 'file'
  filename: string
  /** As the browser sent it. */
  mimeType: string
  /** Bytes. */
  size: number
  /** ISO 8601, UTC. */
  createdAt: string
}

/** Where an Attachment's original is served. */
export const attachmentUrl = (id: number) => `/api/attachments/${id}`

/**
 * Where the editor loads an Image from: the one place to change when Images
 * are shown from their display variant (#28). For now, the original.
 */
export const imageUrl = (id: number) => attachmentUrl(id)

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
  kind: Attachment['kind'],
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
  return `The upload failed (${status})`
}
