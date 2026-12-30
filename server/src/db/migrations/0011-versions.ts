import type { Migration } from '../migrator.js'

// Versions (ADR 0006): a Note's past Title and text, kept now and then while
// it's edited, so what another Device's edit replaced can be got back. Each
// records when it was kept, not who made the change or whether the Note was
// archived. A Note's Versions go with it. Never searched, and left out of
// Backups.
export const migration0011: Migration = {
  version: 11,
  name: '0011-versions',
  up(db) {
    db.exec(`
      CREATE TABLE versions (
        id      INTEGER PRIMARY KEY,
        note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        title   TEXT,          -- null when the Note was untitled
        body    TEXT NOT NULL, -- plain text, one line per paragraph (ADR 0003)
        kept_at TEXT NOT NULL  -- ISO 8601, UTC
      );
      CREATE INDEX versions_by_note ON versions (note_id, kept_at);
    `)
  },
}
