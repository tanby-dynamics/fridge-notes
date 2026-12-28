// Reading a Backup's zip from disk (#55), for a Restore. The whole structure
// is checked before anything is written: it's a zip, notes.json is there at a
// format version this app reads, and every Attachment it lists has its entry,
// of the size it says. Attachment bytes are then streamed one entry at a time.
import { Readable } from 'node:stream'
import yauzl from 'yauzl'
import { attachmentEntry, BackupRefusedError, NOT_A_BACKUP, NOTES_ENTRY, readNotesJson, type BackupNoteV1 } from './format.js'

export interface BackupFile {
  /** Every backed-up Note, in the Backup's order. */
  notes: BackupNoteV1[]
  /** The bytes of a backed-up Attachment, by its id in the Backup. Fails with BackupRefusedError if the entry is damaged. */
  attachment(id: number): AsyncIterable<Buffer>
  close(): void
}

const damaged = (why: string) => new BackupRefusedError(`${NOT_A_BACKUP} (${why})`)

/** Opens and checks a Backup. Throws BackupRefusedError when it isn't one this app can restore. */
export async function openBackup(path: string): Promise<BackupFile> {
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (err, z) => (err ? reject(damaged('it isn’t a zip')) : resolve(z))),
  )
  try {
    const entries = await listEntries(zip)
    const notesEntry = entries.get(NOTES_ENTRY)
    if (!notesEntry) throw damaged('it has no notes.json')
    const text = Buffer.concat(await collect(await openEntry(zip, notesEntry))).toString('utf8')
    const { notes } = readNotesJson(text)
    for (const note of notes) {
      for (const a of note.attachments) {
        const entry = entries.get(attachmentEntry(a.id))
        if (!entry) throw damaged(`${attachmentEntry(a.id)} is missing`)
        if (entry.uncompressedSize !== a.size) throw damaged(`${attachmentEntry(a.id)} isn’t the size notes.json says`)
      }
    }
    return {
      notes,
      async *attachment(id) {
        const entry = entries.get(attachmentEntry(id))!
        try {
          for await (const part of await openEntry(zip, entry)) yield part as Buffer
        } catch (err) {
          throw err instanceof BackupRefusedError ? err : damaged(`${attachmentEntry(id)} can’t be read`)
        }
      },
      close: () => zip.close(),
    }
  } catch (err) {
    zip.close()
    throw err
  }
}

/** Every entry in the zip's central directory, by name. Reads no entry's bytes. */
function listEntries(zip: yauzl.ZipFile): Promise<Map<string, yauzl.Entry>> {
  const entries = new Map<string, yauzl.Entry>()
  return new Promise((resolve, reject) => {
    zip.on('error', () => reject(damaged('its zip directory is damaged')))
    zip.on('entry', (entry: yauzl.Entry) => {
      entries.set(entry.fileName, entry)
      zip.readEntry()
    })
    zip.on('end', () => resolve(entries))
    zip.readEntry()
  })
}

function openEntry(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Readable> {
  return new Promise((resolve, reject) =>
    zip.openReadStream(entry, (err, stream) => (err ? reject(damaged(`${entry.fileName} can’t be read`)) : resolve(stream))),
  )
}

async function collect(stream: Readable): Promise<Buffer[]> {
  const parts: Buffer[] = []
  try {
    for await (const part of stream) parts.push(part as Buffer)
  } catch {
    throw damaged(`${NOTES_ENTRY} can’t be read`)
  }
  return parts
}
