import type { Migration } from '../migrator.js'

// Archive (#49): a Note put away without losing it. archived_at is when it was
// archived, null while it isn't; every Note already there starts unarchived.
export const migration0006: Migration = {
  version: 6,
  name: '0006-archived-notes',
  up(db) {
    db.exec('ALTER TABLE notes ADD COLUMN archived_at TEXT')
  },
}
