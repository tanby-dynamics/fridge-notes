// The Attachments and links sheet, opened from the ⋯ menu: every complete
// Attachment of the Note (referenced in the text or not) and its Links. It
// slides up on a phone and is centred from `sm` up. Tapping the backdrop, Done
// or Escape closes it.
import { ATTACHMENT_KINDS, type Attachment, type AttachmentKind } from '@fridge-notes/shared'
import { useEffect, useState, type ReactNode } from 'react'
import { attachmentUrl, imageUrl, openAttachmentProps } from '../api/attachments'
import { getNote, type Note } from '../api/notes'
import { KINDS } from '../attachment-kinds'
import { FilePillLabel } from '../editor/FilePill'
import { useEscape } from '../use-escape'

export interface AttachmentsSheetProps {
  noteId: number
  /** The Note's label as shown now. */
  label: string
  /** Saves pending typing first, so the Links are the current text's. */
  flush: () => Promise<void>
  onClose: () => void
}

export function AttachmentsSheet({ noteId, label, flush, onClose }: AttachmentsSheetProps) {
  const [note, setNote] = useState<Note | null>(null)
  const [failed, setFailed] = useState(false)
  // Mounted below the screen, then slid into place on the next frame.
  const [shown, setShown] = useState(false)

  useEffect(() => {
    let live = true
    flush()
      .then(() => getNote(noteId))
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
  }, [noteId, flush])

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  useEscape(onClose)

  return (
    <div
      className={`fixed inset-0 z-50 flex items-end justify-center transition-colors duration-200 sm:items-center sm:p-6 ${shown ? 'bg-black/40' : 'bg-black/0'}`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`In “${label}”`}
        className={`max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl dark:bg-stone-900 transition-[translate,opacity] duration-200 sm:rounded-2xl ${
          shown ? 'translate-y-0 sm:opacity-100' : 'translate-y-full sm:translate-y-0 sm:opacity-0'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center gap-2">
          <h2 className="heading min-w-0 flex-1 truncate">In “{label}”</h2>
          <button type="button" className="rounded-lg px-2 py-1 text-stone-500 dark:text-stone-400" onClick={onClose}>
            Done
          </button>
        </div>
        {failed ? (
          <p role="alert" className="py-2 text-sm text-red-700 dark:text-red-400">
            Couldn’t load the attachments and links. Check the connection and try again.
          </p>
        ) : !note ? (
          <p className="py-2 text-sm text-stone-400 dark:text-stone-500">Loading…</p>
        ) : (
          <>
            {ATTACHMENT_KINDS.map((kind) => {
              const ofKind = note.attachments.filter((a) => a.kind === kind)
              const Shown = SHOWN[kind]
              return (
                <Section key={kind} title={KINDS[kind].plural} count={ofKind.length}>
                  <Shown attachments={ofKind} />
                </Section>
              )
            })}
            <Section title="Links" count={note.links.length}>
              <ul className="divide-y divide-stone-100 dark:divide-stone-800">
                {note.links.map((href) => (
                  <li key={href} className="flex min-w-0 items-center gap-2 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{new URL(href).host}</span>
                      <span className="block truncate text-xs text-stone-500 dark:text-stone-400">{href}</span>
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

/** Images as a grid of thumbnails, each opening its original. */
function ImageGrid({ attachments }: { attachments: readonly Attachment[] }) {
  return (
    <div className="grid grid-cols-3 gap-1.5">
      {attachments.map((image) => (
        <a key={image.id} href={attachmentUrl(image.id)} target="_blank" rel="noopener" aria-label={`Open ${image.filename}`}>
          <img
            src={imageUrl(image.id)}
            alt={image.filename}
            loading="lazy"
            className="aspect-square w-full rounded bg-stone-100 object-cover dark:bg-stone-800"
          />
        </a>
      ))}
    </div>
  )
}

/** Files as a list of pills, each with Open. */
function FileList({ attachments }: { attachments: readonly Attachment[] }) {
  return (
    <ul className="divide-y divide-stone-100 dark:divide-stone-800">
      {attachments.map((file) => (
        <li key={file.id} className="flex min-w-0 items-center gap-2 py-2.5">
          <FilePillLabel name={file.filename} size={file.size} fill />
          <a {...openAttachmentProps(file)} className={OPEN}>
            Open
          </a>
        </li>
      ))}
    </ul>
  )
}

/** How each kind's section shows its Attachments. */
const SHOWN: Record<AttachmentKind, (props: { attachments: readonly Attachment[] }) => ReactNode> = {
  image: ImageGrid,
  file: FileList,
}

function Section({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  const id = `sheet-${title.toLowerCase()}`
  return (
    <section aria-labelledby={id} className="mb-5">
      <h3 id={id} className="heading mb-2 text-xs uppercase text-stone-500 dark:text-stone-400">
        {title} · {count}
      </h3>
      {count === 0 ? <p className="py-2 text-sm text-stone-400 dark:text-stone-500">No {title}</p> : children}
    </section>
  )
}
