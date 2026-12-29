import type { Migration } from '../migrator.js'

// Staged Attachments (#55): a Restore writes each Attachment's bytes before
// the Notes they belong to exist, because those Notes are only added in its
// one short final transaction. Such a staged row is 'uploading' with no Note
// (note_id NULL) until that transaction gives it its Note and marks it
// complete. A complete Attachment always has a Note; only the app ensures it.
//
// SQLite drops the NOT NULL in place, so the table isn't rebuilt: no row,
// index, foreign key or ON DELETE CASCADE changes.
export const migration0007: Migration = {
  version: 7,
  name: '0007-staged-attachments',
  up(db) {
    db.exec('ALTER TABLE attachments ALTER COLUMN note_id DROP NOT NULL')
  },
}
