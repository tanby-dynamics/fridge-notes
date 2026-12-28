// The client side of Backup and Restore (#53). A Backup downloads through a
// plain link: the server's Content-Disposition names the file. A Restore
// sends the zip to the server as the raw request body.
import { BACKUP_PATH, RESTORE_PATH, type RestoreMode, type RestoreSummary } from '@fridge-notes/shared'
import { connection } from './connection'

/** Where "Download backup" gets the zip, named for this Device's calendar day. */
export function backupUrl(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  return `${BACKUP_PATH}?date=${date}`
}

/** A Restore that failed or was refused, with a message fit to show in the dialog. */
export class RestoreError extends Error {
  override name = 'RestoreError'
}

/**
 * Sends a Backup to the server and restores it in `mode`, reporting how much
 * has been sent, from 0 to 1. Resolves with the server's counts once the
 * Restore has applied. XMLHttpRequest rather than fetch, because only it
 * reports the progress of a request body.
 */
export function restoreBackup(file: File, mode: RestoreMode, onProgress: (fraction: number) => void): Promise<RestoreSummary> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${RESTORE_PATH}?mode=${mode}`)
    xhr.responseType = 'json'
    // Whatever type the browser gives the file (Windows says x-zip-compressed), the server reads it as a zip.
    xhr.setRequestHeader('content-type', 'application/zip')
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      connection.report(xhr.status)
      if (xhr.status === 200) return resolve(xhr.response as RestoreSummary)
      reject(new RestoreError(failureMessage(xhr.status, xhr.response)))
    }
    xhr.onerror = () => {
      connection.report(0)
      reject(new RestoreError('The backup couldn’t be sent: check the connection and try again'))
    }
    xhr.send(file)
  })
}

function failureMessage(status: number, body: unknown): string {
  if (status === 507) return 'Not enough space on the server'
  const message = typeof body === 'object' && body !== null && 'message' in body ? String(body.message) : null
  if (status === 400 && message) return message
  return `The restore failed (${status})`
}
