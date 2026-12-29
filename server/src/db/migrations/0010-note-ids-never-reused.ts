import type { Migration } from '../migrator.js'

// Note ids are never reused (ADR 0005). A Device keeps unsaved text, and its
// Current note, by Note id; SQLite gave a new Note the id of the newest one
// deleted, so that text could be merged into a Note it never belonged to.
// AUTOINCREMENT ids only ever grow. A Note deleted before this migration, as
// the newest, can still have its id taken once more.
//
// SQLite can't add AUTOINCREMENT in place, so the table is rebuilt as its
// docs say (ALTER TABLE, "other kinds of table schema changes"): with foreign
// keys off, so dropping the old table takes nothing that references it (its
// Attachments and saveIds, by ON DELETE CASCADE). Every row keeps its id, so
// those references, and the search index's rowids, still hold.
export const migration0010: Migration = {
  version: 10,
  name: '0010-note-ids-never-reused',
  foreignKeysOff: true,
  up(db) {
    db.exec(`
      CREATE TABLE notes_rebuilt (
        id          INTEGER PRIMARY KEY AUTOINCREMENT, -- never reused (ADR 0005)
        title       TEXT,                  -- null when the Note is untitled
        body        TEXT NOT NULL DEFAULT '', -- plain text, one line per paragraph (ADR 0003)
        created_at  TEXT NOT NULL,          -- ISO 8601, UTC
        updated_at  TEXT NOT NULL,
        revision    INTEGER NOT NULL DEFAULT 1,
        archived_at TEXT,
        restored    INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO notes_rebuilt (id, title, body, created_at, updated_at, revision, archived_at, restored)
        SELECT id, title, body, created_at, updated_at, revision, archived_at, restored FROM notes;
      DROP TABLE notes;
      ALTER TABLE notes_rebuilt RENAME TO notes;
    `)
  },
}
