// A Note as its PDF export shows it: the editor's document, drawn without the
// editor. It goes through the same conversion (textToDocument, so Links and
// Attachment tokens come out exactly as the editor finds them) and the same
// pieces (the Title's style, File pills, Images, the Note's text styles).
import { noteLabel, PDF_MARGIN_MM, type AttachmentKind, type PrintableNote, type PrintOptions } from '@fridge-notes/shared'
import type { JSONContent } from '@tiptap/core'
import type { ReactNode } from 'react'
import { attachmentUrl } from '../api/attachments'
import { KINDS, kindOfNode } from '../attachment-kinds'
import { FilePillLabel, filePillClass } from '../editor/FilePill'
import { NoteImage } from '../editor/NoteImage'
import { textToDocument } from '../note-text/convert'
import { headingClass, headingLevel, outlineLevel } from '../note-text/headings'
import { listMarker } from '../note-text/lists'

/**
 * The tallest an Image prints: A4's 297 mm less the page margins (which the
 * server's exporter sets) and a little for the Image's own spacing, so one
 * always fits on a page.
 */
const PRINTABLE_HEIGHT = `calc(297mm - 2 * ${PDF_MARGIN_MM}mm - 8mm)`

export function PrintedNote({ note, options }: { note: PrintableNote; options: PrintOptions }) {
  const byId = new Map(note.attachments.map((a) => [a.id, a]))
  const [, ...blocks] = textToDocument(note, note.attachments).content ?? []
  const absolute = (path: string) => new URL(path, options.origin).href

  // How each kind's node prints: a File's pill links to it, an Image is a figure.
  const printed: Record<AttachmentKind, (id: number, key: number) => ReactNode> = {
    file: (id, key) => {
      const file = byId.get(id)
      return (
        <a key={key} href={absolute(attachmentUrl(id))} className={`${filePillClass()} file-pill`}>
          <FilePillLabel name={file?.filename ?? KINDS.file.name} size={file?.size} />
        </a>
      )
    },
    image: (id, key) => {
      const image = byId.get(id)
      return (
        <figure key={key} className="my-3 break-inside-avoid">
          <NoteImage
            attachmentId={id}
            name={image?.filename ?? KINDS.image.name}
            // An Image the server couldn't read has no size: it prints at its own.
            width={image?.width ?? undefined}
            height={image?.height ?? undefined}
            origin={options.origin}
            className="rounded-lg object-contain"
            style={{ maxHeight: PRINTABLE_HEIGHT }}
          />
        </figure>
      )
    },
  }

  const inline = (n: JSONContent, key: number): ReactNode => {
    const kind = kindOfNode(n.type)
    if (kind) return printed[kind](Number(n.attrs?.attachmentId), key)
    const href = n.marks?.find((m) => m.type === 'link')?.attrs?.href
    return href ? (
      <a key={key} href={String(href)}>
        {n.text}
      </a>
    ) : (
      n.text
    )
  }

  const block = (b: JSONContent, key: number): ReactNode => {
    const kind = kindOfNode(b.type)
    if (kind) return printed[kind](Number(b.attrs?.attachmentId), key)
    // An empty paragraph keeps its line, and a list item shows its bullet,
    // number or checkbox, as in the editor.
    const list = typeof b.attrs?.listMarker === 'string' ? listMarker(b.attrs.listMarker) : null
    // A heading keeps its hashes, as in the editor.
    const level = list ? null : headingLevel(b.content?.[0]?.text ?? '')
    if (level) {
      const Heading = `h${outlineLevel(level)}` as const
      return (
        <Heading key={key} className={headingClass(level)}>
          {b.content?.map(inline)}
        </Heading>
      )
    }
    return (
      <p key={key} className={list ? 'note-list-item' : undefined} data-marker={list?.shown}>
        {list?.kind === 'checkbox' && (
          <span className="note-checkbox">
            <input type="checkbox" checked={list.checked} readOnly />
          </span>
        )}
        {b.content?.length ? b.content.map(inline) : <br />}
      </p>
    )
  }

  return (
    <article className="note-text">
      <h1 className={`note-title ${note.title === null ? 'text-stone-400' : ''}`}>{noteLabel(note, options)}</h1>
      {blocks.map(block)}
    </article>
  )
}
