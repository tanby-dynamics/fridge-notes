// The client side of Backup and Restore (#53). A Backup downloads through a
// plain link: the server's Content-Disposition names the file.
import { BACKUP_PATH } from '@fridge-notes/shared'

/** Where "Download backup" gets the zip, named for this Device's calendar day. */
export function backupUrl(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
  return `${BACKUP_PATH}?date=${date}`
}