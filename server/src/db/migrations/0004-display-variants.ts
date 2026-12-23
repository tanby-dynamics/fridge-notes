import type { Migration } from '../migrator.js'

// Display variants (#28): at most one per Image, a display-sized copy made at
// upload. It's stored as 1 MiB chunk rows like the original (ADR 0001), and it
// belongs to its Image: deleting the Image (and so its Note) cascades to it and
// its chunks. It isn't an Attachment, so nothing that lists Attachments sees it.
export const migration0004: Migration = {
  version: 4,
  name: '0004-display-variants',
  up(db) {
    db.exec(`
      CREATE TABLE display_variants (
        attachment_id INTEGER PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE,
        mime_type     TEXT NOT NULL,
        size          INTEGER NOT NULL      -- bytes
      );

      CREATE TABLE display_variant_chunks (
        attachment_id INTEGER NOT NULL REFERENCES display_variants(attachment_id) ON DELETE CASCADE,
        seq           INTEGER NOT NULL,     -- 0-based; chunk seq holds bytes from seq * 1 MiB
        data          BLOB NOT NULL,
        PRIMARY KEY (attachment_id, seq)
      );
    `)
  },
}
