# Research: storing 1 GB Attachments in SQLite from Node

Resolves [#5](https://github.com/tanby-dynamics/fridge-notes/issues/5). Researched 2026-12-22 against SQLite docs, better-sqlite3 v13.2.0 (bundled SQLite 3.54.1) source, and Fastify / @fastify/multipart docs.

## Answer

Yes, you can store 1 GB Attachments, but **not as a single BLOB**, and **not with incremental BLOB I/O**. Store each Attachment as a sequence of fixed-size chunk rows (1 MiB each) in an ordinary rowid table. Stream uploads into it chunk by chunk, and stream downloads (including HTTP Range) back out one chunk per query. Memory use per transfer stays at roughly one chunk. The size cap then becomes an app setting (default 1 GiB, set by env var) that SQLite never sees.

## 1. Limits: a single BLOB cannot hold 1 GB in better-sqlite3

| Fact | Source |
|---|---|
| `SQLITE_MAX_LENGTH` defaults to 1,000,000,000 bytes. It can only be raised at compile time, and the implementation's hard ceiling is 2^31 − 3 (2,147,483,645). | [limits.html §1](https://www.sqlite.org/limits.html#max_length) |
| The same limit caps a whole **row**, because "the complete content of each row … is encoded as a single BLOB" during INSERT/SELECT. | [limits.html §1](https://www.sqlite.org/limits.html#max_length) |
| At runtime, `sqlite3_limit()` can only lower it: "Attempts to increase a limit above its hard upper bound are silently truncated to the hard upper bound." | [c3ref/limit.html](https://www.sqlite.org/c3ref/limit.html) |
| better-sqlite3's bundled build **does not set `SQLITE_MAX_LENGTH`**, so it stays at 1,000,000,000. | [`deps/defines.gypi`](https://github.com/WiseLibs/better-sqlite3/blob/master/deps/defines.gypi), [docs/compilation.md](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/compilation.md) |
| **Surprise:** better-sqlite3 also **lowers** the limit on every connection to `(1 << 29) - 24` = **536,870,888 bytes (about 512 MiB)**. It calls `sqlite3_limit(db, SQLITE_LIMIT_LENGTH, min(INT_MAX, MAX_STRING_SIZE))`, where `MAX_STRING_SIZE` is V8's string limit. Its stated aim is that oversized values "fail cleanly inside SQLite with SQLITE_TOOBIG". This is present in the v13.2.0 release. | [`src/objects/database.cpp` L1–8, L192](https://github.com/WiseLibs/better-sqlite3/blob/v13.2.0/src/objects/database.cpp) |
| better-sqlite3 has no API to change limits, so a JS app can't raise this. | the API list in [docs/api.md](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md) has no limit method |

So with better-sqlite3 as shipped, the largest single BLOB is about 512 MiB. Even a custom build could not go past 1,000,000,000 bytes (under 1 GiB) without a recompile. A custom build is off the table anyway: the Docker image would need an arm64 + amd64 source build of the native addon.

Precedents agree. Fossil and the `sqlar` archive format both store one file per BLOB, and both inherit this ceiling. In practice users hit "string or blob too big" and out-of-memory errors at 700 MB to 2 GB ([SQLite forum: ".archive can't handle big files?"](https://sqlite.org/forum/forumpost/7d167e2a80); [sqlar.html](https://www.sqlite.org/sqlar.html) has one `data BLOB` per file). The usual advice on the SQLite forum is to chunk at about 1 MiB ([forum: "can I insert an 8GB file into sqlite?"](https://sqlite.org/forum/forumpost/5b64eb1d24)). That is community advice, not a ruling from the SQLite developers.

## 2. Incremental BLOB I/O is not an option

- better-sqlite3 does not expose `sqlite3_blob_open`/`_read`/`_write`. None of them appear anywhere in `src/` (checked `src/objects/*.cpp` and `src/util/*.cpp` at master), and none are in `docs/api.md`. Values move between JS and SQLite only as whole `Buffer`s ([`src/util/data.cpp`](https://github.com/WiseLibs/better-sqlite3/blob/master/src/util/data.cpp)).
- It wouldn't help anyway. Incremental I/O cannot resize a BLOB, so you preallocate with `zeroblob(N)` ([c3ref/blob_open.html](https://www.sqlite.org/c3ref/blob_open.html)). `zeroblob` and bind are still subject to `SQLITE_LIMIT_LENGTH` and return `SQLITE_TOOBIG` above it ([c3ref/bind_blob.html](https://www.sqlite.org/c3ref/bind_blob.html)). A 1 GB BLOB is too big however it is written.
- A single huge BLOB is also bad for Range reads. Overflow content is a singly linked list of pages ("The first four bytes of each overflow page are … the page number of the next page in the chain", [fileformat2.html §1.6](https://www.sqlite.org/fileformat2.html)), so reaching offset X means walking the chain from the start.

**So chunking across rows is required.**

## 3. Recommended schema and chunk size

```sql
-- Before ANY table is created (first migration, see §5):
PRAGMA auto_vacuum = INCREMENTAL;
PRAGMA page_size = 8192;          -- optional, see below
PRAGMA journal_mode = WAL;

CREATE TABLE attachments (
  id          INTEGER PRIMARY KEY,
  note_id     INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  filename    TEXT NOT NULL,
  mime_type   TEXT NOT NULL,
  size        INTEGER,               -- NULL while uploading
  chunk_size  INTEGER NOT NULL,      -- e.g. 1048576; stored so it can change later
  sha256      TEXT,                  -- optional integrity check, computed while streaming
  status      TEXT NOT NULL DEFAULT 'uploading',   -- 'uploading' | 'complete'
  created_at  TEXT NOT NULL
);

CREATE TABLE attachment_chunks (
  attachment_id INTEGER NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
  seq           INTEGER NOT NULL,    -- 0-based
  data          BLOB NOT NULL,
  PRIMARY KEY (attachment_id, seq)
);                                    -- rowid table, NOT "WITHOUT ROWID"
```

- **Chunk size: 1 MiB (1,048,576 bytes).** That is about 1,000 rows for a 1 GiB file. It is far below every limit, small enough that each synchronous better-sqlite3 call blocks the event loop only briefly, and large enough that per-row overhead is negligible. Range seeks are O(1): the chunk is `floor(offset / chunk_size)`. Anything from 256 KiB to 4 MiB would work. Storing `chunk_size` per Attachment lets you change it later without migrating.
- **Use a rowid table, not WITHOUT ROWID.** "WITHOUT ROWID … is likely to be helpful for tables that … do not store large strings or BLOBs", and rows should be under about 1/20 of a page ([withoutrowid.html §4](https://www.sqlite.org/withoutrowid.html)). The composite PRIMARY KEY becomes a small separate index.
- **Page size:** "A database page size of 8192 or 16384 gives the best performance for large BLOB I/O" ([intern-v-extern-blob.html](https://www.sqlite.org/intern-v-extern-blob.html)). The same benchmark shows larger pages also helped 10 KB BLOBs. Set 8192 when the database is created, because changing it later needs a VACUUM and can't be done in WAL mode. This is optional, and worth measuring.
- **Performance caveat:** the same SQLite page reports that for BLOBs over about 100 KB, reads from separate files are faster than reads from the database. Storing everything in SQLite is a deliberate trade for a single-file app and single-file backups, not the fastest option. For a homelab notes app, the speed difference is irrelevant.
- `ON DELETE CASCADE` works because better-sqlite3 builds with `SQLITE_DEFAULT_FOREIGN_KEYS=1` ([defines.gypi](https://github.com/WiseLibs/better-sqlite3/blob/master/deps/defines.gypi)).

## 4. Streaming in Fastify

### Upload

- Use `@fastify/multipart` with `const data = await req.file({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } })`. `data.file` is a Node Readable stream ([fastify-multipart README](https://github.com/fastify/fastify-multipart)).
- Multipart **ignores Fastify's `bodyLimit`**. `bodyLimit` (default 1 MiB) is only the default for `fileSize`, so set `fileSize` explicitly from the env var. When the stream passes `fileSize`, it is truncated and `RequestFileTooLargeError` is thrown (since v4), or `data.file.truncated` is set. You must consume the stream, or the request hangs. (Same README.)
- Algorithm:
  1. Insert an `attachments` row with `status='uploading'`.
  2. `for await (const buf of data.file)`: add `buf` to a pending buffer, and while it holds at least `chunk_size` bytes, `INSERT` one chunk with `seq++`. Update a SHA-256 hash and a byte counter as you go.
  3. Write the final partial chunk. Then, in one transaction, `UPDATE attachments SET size=?, sha256=?, status='complete'`.
  4. On error, abort or size-limit: `DELETE FROM attachments WHERE id=?` (cascades to the chunks).
  5. At startup, delete any `status='uploading'` rows left over from a crash.
- Each chunk INSERT can be its own autocommit transaction, or you can batch a few per transaction. **Do not wrap the whole upload in one transaction.** It can't span `await`s in better-sqlite3 ("Transaction functions do not work with async functions … it's generally a very bad idea to keep a transaction open across event loop ticks", [api.md#transaction](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md)). It would also make the WAL grow to 1 GB (see §5). The `status` column provides atomicity instead.
- Commits are cheap. better-sqlite3 builds with `SQLITE_DEFAULT_WAL_SYNCHRONOUS=1` (NORMAL), and in WAL mode that means commits don't fsync; only checkpoints do.
- Memory per upload is about one chunk plus busboy's buffers. Nothing touches a temp file.

### Download and HTTP Range

- Fastify core does not handle Range, so the route must do it. The Reply docs don't mention Range or 206 ([Reply reference](https://fastify.dev/docs/latest/Reference/Reply/)). `@fastify/static` handles Range through `@fastify/send`, but only for files on disk ([fastify-static](https://github.com/fastify/fastify-static)), so it doesn't apply here.
- Handler outline:
  1. Load the `attachments` row and send `Accept-Ranges: bytes`, `Content-Type`, an `ETag` (the sha256), and `Content-Disposition` (`inline` for images, video and audio; `attachment` otherwise).
  2. Parse a single `bytes=start-end` / `start-` / `-suffix` range. If there is no Range header, or it holds several ranges, send `200` with the whole file. RFC 9110 allows a server to ignore Range ([RFC 9110 §14.2](https://www.rfc-editor.org/rfc/rfc9110#section-14.2)). If the range is unsatisfiable, send `416` with `Content-Range: bytes */size`. Otherwise send `206` with `Content-Range: bytes start-end/size` and `Content-Length`.
  3. `reply.send(Readable.from(gen()))`, where `gen` is an async generator that, for `seq` from `floor(start/cs)` to `floor(end/cs)`, runs `stmt.pluck().get(id, seq)` and yields the buffer, cut down to the requested range for the first and last chunks. Fastify sends streams unmodified ([Reply reference](https://fastify.dev/docs/latest/Reference/Reply/)), and `Readable.from` respects backpressure, so a slow client pauses the generator.
- **Use one `.get()` per chunk, not `.iterate()`.** While an iterator is open, the connection rejects other statements with "This database connection is busy executing a query" unless unsafe mode is on ([`src/util/macros.cpp`](https://github.com/WiseLibs/better-sqlite3/blob/master/src/util/macros.cpp), [`src/util/query-macros.cpp`](https://github.com/WiseLibs/better-sqlite3/blob/master/src/util/query-macros.cpp)). A download to a slow client would block every write in the app. An open iterator also holds a read transaction, which stops WAL checkpoints (§5). One `.get()` per chunk holds nothing between chunks.

## 5. WAL, VACUUM, size after deletes, and backup

- **WAL growth:** "the WAL file cannot be reset in the middle of a write transaction … a large change … might result in a large WAL file". Since 3.11.0 the WAL "for a single transaction should be proportional in size to the transaction itself" ([wal.html](https://www.sqlite.org/wal.html)). Committing per chunk keeps the WAL near the auto-checkpoint size of 1000 pages ([pragma.html#pragma_wal_autocheckpoint](https://www.sqlite.org/pragma.html#pragma_wal_autocheckpoint)). The WAL doesn't shrink unless `journal_size_limit` is set ([wal.html](https://www.sqlite.org/wal.html), [pragma.html#pragma_journal_size_limit](https://www.sqlite.org/pragma.html#pragma_journal_size_limit)), so set `PRAGMA journal_size_limit = 67108864` (64 MiB) to keep one burst from leaving a huge `-wal` file. Readers that stay open stop checkpoints from completing ("the WAL file will grow without bound", [wal.html](https://www.sqlite.org/wal.html)). That is the other reason for one `.get()` per chunk on downloads.
- **Size after deletes:** with the default `auto_vacuum=NONE`, freed pages go to the freelist and the file never shrinks. The space is reused by later inserts. `auto_vacuum` "must be turned on before any tables are created". Switching later needs a full `VACUUM` ([pragma.html#pragma_auto_vacuum](https://www.sqlite.org/pragma.html#pragma_auto_vacuum)). **Recommendation:** set `PRAGMA auto_vacuum = INCREMENTAL` in the very first migration, before any `CREATE TABLE`. After an Attachment is deleted (or on a timer), run `PRAGMA incremental_vacuum(N)` in bounded steps, which removes up to N pages from the freelist and truncates the file ([pragma.html#pragma_incremental_vacuum](https://www.sqlite.org/pragma.html#pragma_incremental_vacuum)). Watch `PRAGMA freelist_count`. Caveat: auto-vacuum "does not defragment … [and] can actually make fragmentation worse" (same page), which is acceptable here.
- **Full VACUUM:** this needs "as much as twice the size of the original database file … in free disk space" ([lang_vacuum.html](https://www.sqlite.org/lang_vacuum.html)). With GB-scale attachments, make it a manual admin action, never automatic.
- **Backup:** both online options copy the whole database. Every backup is as big as all Attachments, and there's no deduplication or incremental mode.
  - `db.backup(path)` (the SQLite backup API) runs in steps across event-loop ticks, 100 pages per tick by default. It "will be forcefully restarted" if a *different* connection writes during it ([api.md#backup](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/api.md)). Keep a single writer connection.
  - `VACUUM INTO '/backups/x.db'` writes a compacted "consistent snapshot" without free pages, at more CPU cost and in one pass ([lang_vacuum.html §VACUUM INTO](https://www.sqlite.org/lang_vacuum.html)).
  - Never just copy the `.db` file of a live WAL database.

## 6. Config

- `MAX_UPLOAD_BYTES` (name to be decided) is an integer byte count, default **1 GiB = 1,073,741,824**. Because of chunking, nothing in SQLite depends on this value, so it can be set higher. A 1,000,000,000 default would also be fine if "1 GB" is meant in decimal.
- Pass it to `@fastify/multipart`'s `limits.fileSize`, and also reject early when `Content-Length` is larger than it.
- Not researched: a reverse proxy in front of the container (nginx `client_max_body_size`, Traefik and others) has its own body limit and timeouts. Document that in the README.

## Things that were surprising

1. **better-sqlite3 caps BLOBs at about 512 MiB** (536,870,888 bytes) on every connection, not SQLite's 1,000,000,000, and there's no JS API to raise it. A single 1 GB BLOB is impossible even before SQLite's own limits apply.
2. better-sqlite3 has no incremental BLOB I/O at all.
3. Multipart uploads bypass Fastify's `bodyLimit`, so the cap must be set explicitly as `limits.fileSize`.
4. `auto_vacuum` has to be decided before the first table exists, so it belongs in migration 0001.
