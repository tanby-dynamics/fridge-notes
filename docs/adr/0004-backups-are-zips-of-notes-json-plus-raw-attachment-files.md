# Backups are zips of notes.json plus raw Attachment files

A Backup is downloaded and Restored from the app, so it has to be one file a person can keep, and it has to carry Attachments of up to 1 GB each. So a Backup is a zip holding a `notes.json` (a format version, then every Note with its Title, text, times, archived state, whether it's pinned (from format version 2) and Attachment metadata) and each Attachment's bytes as its own stored zip entry, `attachments/<n>`, which `notes.json` refers to by `n`. The server writes it as a stream from one read snapshot and reads it as a stream on Restore, so neither end holds a whole Attachment, let alone a whole Backup, in memory.

## Considered Options

- **One JSON file with Attachments in base64, zipped:** what was first asked for. A 1 GB Attachment is about 1.33 GB of base64, past the roughly 512 MiB that one V8 string can hold, so it can't be built or parsed with `JSON.stringify` and `JSON.parse`. It is also about a third larger before compression.
- **Base64 JSON written and read as a stream:** works at any size, but needs a hand-rolled streaming JSON parser on Restore, for a format no less opaque than a zip.
- **Base64 JSON with a size cap of a few hundred MB:** simple, but Backups would stop working exactly when there is the most to lose.
- **A copy of the SQLite database, like `backup.js`:** already exists for operators, but it can only replace everything, not merge, and it ties a Backup to the schema version.

## Consequences

- `notes.json` carries a format version. Restore refuses a version newer than it knows and must keep reading every older one, so changing the format means a new version with a reader for it, never an edit to an old one.
- `[[attachment:<id>]]` tokens in a Backup's text use the ids from the app that made it. Restore gives Attachments new ids and rewrites the tokens (ADR 0003).
- Display variants of Images aren't in a Backup; Restore makes them again, as an upload does.
- The server gains a zip dependency (`yazl` and `yauzl`, pure JavaScript).
