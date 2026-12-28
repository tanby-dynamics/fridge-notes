// Sending a big request body with progress: an Attachment's file, or a Backup
// for a Restore. XMLHttpRequest rather than fetch, because only it reports how
// much of a request body has been sent.
import { connection } from './connection'

/** What the server answers 507 with: it ran out of disk. */
export const DISK_FULL_MESSAGE = 'Not enough space on the server'

/** The server's answer: its status and JSON body. */
export interface Answer {
  status: number
  /** The parsed JSON body; null when there was none or it wasn't JSON. */
  body: unknown
}

/**
 * POSTs `body` to `url`, reporting how much has been sent from 0 to 1, and
 * resolves with the server's answer, or null when the connection failed.
 * Either way the connection status hears of it.
 */
export function sendWithProgress(
  url: string,
  body: XMLHttpRequestBodyInit,
  onProgress: (fraction: number) => void,
  headers: Record<string, string> = {},
): Promise<Answer | null> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.responseType = 'json'
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      connection.report(xhr.status)
      resolve({ status: xhr.status, body: xhr.response as unknown })
    }
    xhr.onerror = () => {
      connection.report(0)
      resolve(null)
    }
    xhr.send(body)
  })
}

/** A string field of a JSON error body, such as Fastify's `message`; null when there's none. */
export function said(body: unknown, key: string): string | null {
  return typeof body === 'object' && body !== null && key in body ? String((body as Record<string, unknown>)[key]) : null
}
