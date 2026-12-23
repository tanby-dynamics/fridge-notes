// The Attachments and links sheet, opened from the ⋯ menu: every complete
// Attachment of the Note (referenced in the text or not) and its Links. It
// slides up on a phone and is centred from `sm` up. Tapping the backdrop, Done
// or Escape closes it.
import { useEffect, useState, type ReactNode } from 'react'
import { attachmentUrl, imageUrl, type Attachment } from '../api/attachments'
import { getNote, type Note } from '../api/notes'
import { extLabel, formatSize, opensInBrowser } from '../editor/file-labels'
import { noteLabel } from '../note-label'

export interface AttachmentsSheetProps {
  /** The Note as it was loaded: shown until its saved copy arrives. */
  note: Note
  /** Saves pending typing first, so the Links are the current text's. */
  flush: () => Promise<void>
  onClose: () => void
}

export function AttachmentsSheet({ note: loaded, flush, onClose }: AttachmentsSheetProps) {
  const [note, setNote] = useState<Note | null>(null)
  const [failed, setFailed] = useState(false)
  // Mounted below the screen, then slid into place on the next frame.
  const [shown, setShown] = useState(false)

  useEffect(() => {
    let live = true
    flush()
      .then(() => getNote(loaded.id))
      .then(
        (fresh) => live && setNote(fresh),
        (err: unknown) => {
          console.error('loading attachments and links failed', err)
          if (live) setFailed(true)
        },
      )
    return () => {
      live = false
    }
  }, [loaded.id, flush])

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const label = noteLabel(note ?? loaded)
  const images = note?.attachments.filter((a) => a.kind === 'image') ?? []
  const files = note?.attachments.filter((a) => a.kind === 'file') ?? []

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center transition-colors duration-200 sm:items-center sm:p-6 ${shown ? 'bg-black/40' : 'bg-black/0'}`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`In “${label}”`}
        className={`max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl transition-[translate,opacity] duration-200 sm:rounded-2xl ${
          shown ? 'translate-y-0 sm:opacity-100' : 'translate-y-full sm:translate-y-0 sm:opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center gap-2">
          <h2 className="min-w-0 flex-1 truncate font-semibold">In “{label}”</h2>
          <button type="button" className="rounded-lg px-2 py-1 text-stone-500" onClick={onClose}>
            Done
          </button>
        </div>
        {failed ? (
          <p role="alert" className="py-2 text-sm text-red-700">
            Couldn’t load the attachments and links. Check the connection and try again.
          </p>
        ) : !note ? (
          <p className="py-2 text-sm text-stone-400">Loading…</p>
        ) : (
          <>
            <Section title="Images" count={images.length}>
              <div className="grid grid-cols-3 gap-1.5">
                {images.map((image) => (
                  <a
                    key={image.id}
                    href={attachmentUrl(image.id)}
                    target="_blank"
                    rel="noopener"
                    aria-label={`Open ${image.filename}`}
                  >
                    <img
                      src={imageUrl(image.id)}
                      alt={image.filename}
                      loading="lazy"
                      className="aspect-square w-full rounded bg-stone-100 object-cover"
                    />
                  </a>
                ))}
              </div>
            </Section>
            <Section title="Files" count={files.length}>
              <ul className="divide-y divide-stone-100">
                {files.map((file) => (
                  <li key={file.id} className="flex min-w-0 items-center gap-2 py-2.5">
                    <span className="rounded bg-stone-700 px-1 text-[9px] font-bold text-white">
                      {extLabel(file.filename)}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{file.filename}</span>
                    <span className="whitespace-nowrap text-sm text-stone-500">{formatSize(file.size)}</span>
                    <OpenFile file={file} />
                  </li>
                ))}
              </ul>
            </Section>
            <Section title="Links" count={note.links.length}>
              <ul className="divide-y divide-stone-100">
                {note.links.map((href) => (
                  <li key={href} className="flex min-w-0 items-center gap-2 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{new URL(href).host}</span>
                      <span className="block truncate text-xs text-stone-500">{href}</span>
                    </span>
                    <a href={href} target="_blank" rel="noopener noreferrer" className={OPEN}>
                      Open
                    </a>
                  </li>
                ))}
              </ul>
            </Section>
          </>
        )}
      </div>
    </div>
  )
}

const OPEN = 'rounded-full bg-sky-600 px-3 py-0.5 text-sm text-white'

/** Open, as on a File's pill: in a new tab when the browser can show it, otherwise a download. */
function OpenFile({ file }: { file: Attachment }) {
  const inBrowser = opensInBrowser(file.mimeType)
  return (
    <a
      href={attachmentUrl(file.id)}
      className={OPEN}
      {...(inBrowser ? { target: '_blank', rel: 'noopener' } : { download: file.filename })}
    >
      Open
    </a>
  )
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const id = `sheet-${title.toLowerCase()}`
  return (
    <section aria-labelledby={id} className="mb-5">
      <h3 id={id} className="mb-2 text-xs font-semibold uppercase tracking-wide text-stone-500">
        {title} · {count}
      </h3>
      {count === 0 ? <p className="py-2 text-sm text-stone-400">No {title}</p> : children}
    </section>
  )
}
