// Restoring a Backup (#55): applies completely or changes no Note, without
// holding the database's write lock for long, so other Devices keep saving.
//
//   1. Open and check the zip (reader.ts) before writing anything.
//   2. Plan what to do with each backed-up Note (plan.ts), against the Notes
//      there now: those are the "Notes there before the Restore started".
//   3. Stage the Attachments of every Note the plan keeps: their bytes go in
//      as 'uploading' rows with no Note, a chunk per statement (see the
//      Attachment store's Staging). Images' display variants are made here.
//   4. One short, synchronous final transaction adds the Notes, with their
//      Attachment tokens rewritten to the staged ids (ADR 0003), and makes the
//      staged rows their complete Attachments. In Replace everything (#58) it
//      then deletes every other Note. Replace if newer (#57) also replaces
//      existing Notes in place there, deleting their old Attachments, uploads
//      to them still arriving included, so each replaced Note's Attachments
//      are exactly the backed-up ones. Once it commits, the space
//      anything deleted held is freed.
//
// Whatever happens, the Staging is closed, which deletes any row it staged
// but didn't complete. If the process dies first, the sweep deletes them.
import { attachmentToken, splitAtTokens, type RestoreMode, type RestoreSummary } from '@fridge-notes/shared'
import type { Staging, AttachmentStore } from '../attachments/store.js'
import { reclaimSpace, type Db } from '../db/database.js'
import type { NotesStore } from '../notes/store.js'
import type { BackupNoteV1 } from './format.js'
import { planRestore, summaryOf } from './plan.js'
import { openBackup, type BackupFile } from './reader.js'

export interface RestoreDeps {
  db: Db
  notes: NotesStore
  attachments: AttachmentStore
}

/** Restores the Backup at `zipPath` in `mode`. Rejects with BackupRefusedError, having changed nothing, when it can't be read. */
export async function restoreBackup({ db, notes, attachments }: RestoreDeps, zipPath: string, mode: RestoreMode): Promise<RestoreSummary> {
  const backup = await openBackup(zipPath)
  const staging = attachments.startStaging()
  try {
    const plan = planRestore(mode, backup.notes, notes.all())
    const toAdd: StagedNote[] = []
    for (const note of plan.add) toAdd.push(await stageAttachments(backup, staging, note))
    const toReplace: Array<StagedNote & { existingId: number }> = []
    for (const { note, existingId } of plan.replace) toReplace.push({ ...(await stageAttachments(backup, staging, note)), existingId })

    let replaced = 0
    let deleted = 0
    db.transaction(() => {
      const added: number[] = []
      for (const { note, newIds } of toAdd) {
        const id = notes.addRestored({ ...note, body: rewriteTokens(note.body, newIds) })
        for (const newId of newIds.values()) staging.complete(newId, id)
        added.push(id)
      }
      // Replace everything's deletes go in the same transaction as the adds, so
      // a Restore that fails leaves every Note as it was. They come after the
      // adds so the added Notes get ids above the deleted ones: a Device still
      // on a deleted Note must find it gone, not another Note under its id.
      // And before any replace, which would otherwise be deleted with the rest.
      if (plan.deleteExisting) deleted += notes.deleteAllBut(added)
      // Replace if newer (#57). Checked again here: another Device may have
      // saved the Note, or deleted it, while the Restore staged. Then the
      // backed-up Note is skipped and its staged rows go when Staging closes.
      for (const { note, newIds, existingId } of toReplace) {
        if (!notes.replaceRestored(existingId, { ...note, body: rewriteTokens(note.body, newIds) })) continue
        deleted += attachments.deleteAllOf(existingId)
        for (const newId of newIds.values()) staging.complete(newId, existingId)
        replaced++
      }
    })()
    // What was deleted goes back to the filesystem once that has committed (ADR 0001).
    if (deleted > 0) reclaimSpace(db)
    const summary = summaryOf(plan)
    return { ...summary, replaced, skipped: summary.skipped + summary.replaced - replaced }
  } finally {
    staging.close()
    backup.close()
  }
}

/** A backed-up Note whose Attachments are staged, with their ids in the Backup mapped to their new ones. */
interface StagedNote {
  note: BackupNoteV1
  newIds: Map<number, number>
}

/** Stages a backed-up Note's Attachments, one at a time. */
async function stageAttachments(backup: BackupFile, staging: Staging, note: BackupNoteV1): Promise<StagedNote> {
  const newIds = new Map<number, number>()
  for (const a of note.attachments) {
    newIds.set(a.id, await staging.stage({ kind: a.kind, filename: a.filename, mimeType: a.mimeType }, backup.attachment(a.id)))
  }
  return { note, newIds }
}

/**
 * The body with the Note's own Attachment tokens pointing at their new ids.
 * Tokens for any other id were literal text in the Backup and stay so.
 */
export function rewriteTokens(body: string, newIds: ReadonlyMap<number, number>): string {
  return splitAtTokens(body, (id) => newIds.has(id))
    .map((s) => ('text' in s ? s.text : attachmentToken(newIds.get(s.attachmentId)!)))
    .join('')
}
