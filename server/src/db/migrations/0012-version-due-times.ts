import type { Migration } from '../migrator.js'

// When a Note's last Version was due (ADR 0006), kept or not. The 30 minutes
// to the next one count from then. A Version that was due but not kept, being
// empty or the same as the one before it, starts them again too, so the save
// after it doesn't keep half-typed text. Until now only kept Versions counted,
// so each Note starts from its newest one.
export const migration0012: Migration = {
  version: 12,
  name: '0012-version-due-times',
  up(db) {
    db.exec(`
      ALTER TABLE notes ADD COLUMN version_due_at TEXT; -- ISO 8601, UTC; null until a Version is first due
      UPDATE notes SET version_due_at = (SELECT max(kept_at) FROM versions WHERE note_id = notes.id);
    `)
  },
}
