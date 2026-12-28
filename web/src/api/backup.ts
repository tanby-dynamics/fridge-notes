// The client side of Backup and Restore (#53). A Backup downloads through a
// plain link: the server's Content-Disposition names the file. A Restore
// sends the zip to the server as the raw request body.
import { BACKUP_PATH, RESTORE_PATH, type RestoreMode, type RestoreSummary } from '@fridge-notes/shared'
import { DISK_FULL_MESSAGE, said, sendWithProgress, type Answer } from './send-with-progress'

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
 * Restore has applied.
 */
export async function restoreBackup(file: File, mode: RestoreMode, onProgress: (fraction: number) => void): Promise<RestoreSummary> {
  // Whatever type the browser gives the file (Windows says x-zip-compressed), the server reads it as a zip.
  const answer = await sendWithProgress(`${RESTORE_PATH}?mode=${mode}`, file, onProgress, { 'content-type': 'application/zip' })
  if (!answer) throw new RestoreError('The backup couldn’t be sent: check the connection and try again')
  if (answer.status === 200) return answer.body as RestoreSummary
  throw new RestoreError(failureMessage(answer))
}

function failureMessage({ status, body }: Answer): string {
  if (status === 507) return DISK_FULL_MESSAGE
  const message = said(body, 'message')
  if (status === 400 && message) return message
  return `The restore failed (${status})`
}
