// A Note as its PDF export shows it: the editor's document, drawn without the
// editor. It goes through the same conversion (textToDocument, so Links and
// Attachment tokens come out exactly as the editor finds them) and the same
// pieces (the Title's style, File pills, Images, the Note's text styles).
import { noteLabel, PDF_MARGIN_MM, type PrintableNote, type PrintOptions } from '@fridge-notes/shared'
import type { JSONContent } from '@tiptap/core'
import type { ReactNode } from 'react'
import { attachmentUrl } from '../api/attachments'
import { FilePillLabel, filePillClass } from '../editor/FilePill'
import { NoteImage } from '../editor/NoteImage'
import { FILE_NODE, IMAGE_NODE, textToDocument } from '../note-text/convert'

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

  const inline = (n: JSONContent, key: number): ReactNode => {
    if (n.type === FILE_NODE) {
      const id = Number(n.attrs?.attachmentId)
      const file = byId.get(id)
      return (
        <a key={key} href={absolute(attachmentUrl(id))} className={`${filePillClass()} file-pill`}>
          <FilePillLabel name={file?.filename ?? 'File'} size={file?.size} />
        </a>
      )
    }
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
    if (b.type === IMAGE_NODE) {
      const id = Number(b.attrs?.attachmentId)
      const image = byId.get(id)
      return (
        <figure key={key} className="my-3 break-inside-avoid">
          <NoteImage
            attachmentId={id}
            name={image?.filename ?? 'Image'}
            // An Image the server couldn't read has no size: it prints at its own.
            width={image?.width ?? undefined}
            height={image?.height ?? undefined}
            origin={options.origin}
            className="rounded-lg object-contain"
            style={{ maxHeight: PRINTABLE_HEIGHT }}
          />
        </figure>
      )
    }
    // An empty paragraph keeps its line, as it does in the editor.
    return <p key={key}>{b.content?.length ? b.content.map(inline) : <br />}</p>
  }

  return (
    <article className="note-text">
      <h1 className={`note-title ${note.title === null ? 'text-stone-400' : ''}`}>{noteLabel(note, options)}</h1>
      {blocks.map(block)}
    </article>
  )
}
