import type { Migration } from '../migrator.js'

// Attachments as 1 MiB chunked rows (ADR 0001). A row is an Attachment only
// once its status is 'complete'; 'uploading' rows are invisible to the app and
// swept after an hour.
export const migration0002: Migration = {
  version: 2,
  name: '0002-attachments',
  up(db) {
    db.exec(`
      CREATE TABLE attachments (
        id         INTEGER PRIMARY KEY,
        note_id    INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
        kind       TEXT NOT NULL CHECK (kind IN ('image', 'file')),
        filename   TEXT NOT NULL,
        mime_type  TEXT NOT NULL,          -- as the client sent it
        size       INTEGER NOT NULL DEFAULT 0, -- bytes; final once complete
        width      INTEGER,                -- Images only, when known
        height     INTEGER,
        created_at TEXT NOT NULL,          -- ISO 8601, UTC
        status     TEXT NOT NULL DEFAULT 'uploading' CHECK (status IN ('uploading', 'complete'))
      );
      CREATE INDEX attachments_by_note ON attachments (note_id, status);
      CREATE INDEX attachments_by_status ON attachments (status, created_at);

      -- A rowid table, not WITHOUT ROWID: its rows are large BLOBs (ADR 0001).
      CREATE TABLE attachment_chunks (
        attachment_id INTEGER NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
        seq           INTEGER NOT NULL,    -- 0-based; chunk seq holds bytes from seq * 1 MiB
        data          BLOB NOT NULL,
        PRIMARY KEY (attachment_id, seq)
      );
    `)
  },
}
