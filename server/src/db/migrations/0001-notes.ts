import type { Migration } from '../migrator.js'

export const migration0001: Migration = {
  version: 1,
  name: '0001-notes',
  beforeTransaction(db) {
    // auto_vacuum must be set before any table exists (ADR 0001), and before
    // WAL, because switching to WAL writes the file header.
    db.pragma('auto_vacuum = INCREMENTAL')
    db.pragma('journal_mode = WAL')
  },
  up(db) {
    db.exec(`
      CREATE TABLE notes (
        id         INTEGER PRIMARY KEY,
        title      TEXT,                  -- null when the Note is untitled
        body       TEXT NOT NULL DEFAULT '', -- plain text, one line per paragraph (ADR 0003)
        created_at TEXT NOT NULL,          -- ISO 8601, UTC
        updated_at TEXT NOT NULL,
        revision   INTEGER NOT NULL DEFAULT 1
      );

      -- Single-row table holding the one Current note shared by every Device.
      -- Dropped by 0005: the Current note is per Device now.
      CREATE TABLE current_note (
        id      INTEGER PRIMARY KEY CHECK (id = 1),
        note_id INTEGER NOT NULL REFERENCES notes(id)
      );
    `)
  },
}
