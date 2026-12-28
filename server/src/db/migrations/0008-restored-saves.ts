import type { Migration } from '../migrator.js'

// Restored saves (#53): a Restore keeps a backed-up Note's save time, and
// changes the Latest edited note only if that Note really was saved more
// recently. A restored Note saved at the very same moment as one saved here
// must lose the tie, which its newer id would otherwise win. `restored` is 1
// while a Note's save time came from a Backup, until it's next saved here.
// Every Note there before this migration was saved here.
export const migration0008: Migration = {
  version: 8,
  name: '0008-restored-saves',
  up(db) {
    db.exec('ALTER TABLE notes ADD COLUMN restored INTEGER NOT NULL DEFAULT 0')
  },
}
