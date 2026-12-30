import type { Migration } from '../migrator.js'

// Pin (#76): a Note kept at the top of the notes list. pinned_at is when it was
// pinned, null while it isn't; every Note already there starts unpinned.
export const migration0013: Migration = {
  version: 13,
  name: '0013-pinned-notes',
  up(db) {
    db.exec('ALTER TABLE notes ADD COLUMN pinned_at TEXT')
  },
}
