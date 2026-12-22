# Attachments are stored as 1 MiB chunked rows in SQLite

Attachments can be up to 1 GB, and all storage is SQLite. better-sqlite3 caps any single value at about 512 MiB (`SQLITE_LIMIT_LENGTH`, with no JS API to raise it) and doesn't expose incremental BLOB I/O. So each Attachment is an `attachments` metadata row plus `attachment_chunks(attachment_id, seq, data)` rows of a fixed 1 MiB, in the same database file as the Notes. Uploads write one chunk per INSERT under an `uploading` status that flips to `complete`. Downloads serve Range requests one chunk at a time.

## Considered Options

- **One BLOB per Attachment:** impossible above about 512 MiB with better-sqlite3.
- **A volume-mounted directory of files:** simple streaming, but storage would no longer be one SQLite file. Backups would have to keep the files and the database in step.
- **A separate attached `attachments.db`:** smaller backups of the Notes, but foreign keys and cascading deletes can't cross files, and a backup becomes two files.

## Consequences

- Migration 0001 must set `auto_vacuum=INCREMENTAL` before creating any table, because it can't be switched on cheaply later. `incremental_vacuum` runs after a Note is deleted and after the sweep of abandoned uploads.
- Every backup is a full copy of the one file, Attachments included.
