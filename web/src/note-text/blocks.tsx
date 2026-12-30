// Drawing a Note's blocks without the editor, as the editor draws them: the
// PDF export (PrintedNote) and an opened Version (VersionComparison) both use
// it. A paragraph keeps its line when empty, a list item shows its bullet,
// number or checkbox, a heading keeps its hashes, and a Link is a link. How an
// Image or File is drawn is each caller's own.
import type { AttachmentKind } from '@fridge-notes/shared'
import type { JSONContent } from '@tiptap/core'
import type { ReactNode } from 'react'
import { kindOfNode } from '../attachment-kinds'
import { headingClass, headingLevel, outlineLevel } from './headings'
import { listMarker } from './lists'

export interface BlockDrawing {
  /** Draws an Image or File node, one of the Note's own Attachments, by its id. */
  attachment: (kind: AttachmentKind, id: number, key: number) => ReactNode
  /** Links open in a new tab, as in the app. A PDF's are left as they are. */
  linksInNewTab?: boolean
  /** Checkboxes are drawn disabled, so nothing looks tickable. A PDF's aren't: they'd print greyed out. */
  disabledCheckboxes?: boolean
}

/** Draws one block of textToDocument's (or lineToBlocks') document. */
export function blockDrawer({
  attachment,
  linksInNewTab = false,
  disabledCheckboxes = false,
}: BlockDrawing): (block: JSONContent, key: number) => ReactNode {
  const node = (n: JSONContent, key: number): ReactNode | undefined => {
    const kind = kindOfNode(n.type)
    return kind ? attachment(kind, Number(n.attrs?.attachmentId), key) : undefined
  }

  const inline = (n: JSONContent, key: number): ReactNode => {
    const drawn = node(n, key)
    if (drawn !== undefined) return drawn
    const href = n.marks?.find((m) => m.type === 'link')?.attrs?.href
    return href ? (
      <a key={key} href={String(href)} {...(linksInNewTab && { target: '_blank', rel: 'noopener noreferrer' })}>
        {n.text}
      </a>
    ) : (
      n.text
    )
  }

  return (b, key) => {
    const drawn = node(b, key)
    if (drawn !== undefined) return drawn
    const list = typeof b.attrs?.listMarker === 'string' ? listMarker(b.attrs.listMarker) : null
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
            <input type="checkbox" checked={list.checked} readOnly {...(disabledCheckboxes && { disabled: true })} />
          </span>
        )}
        {b.content?.length ? b.content.map(inline) : <br />}
      </p>
    )
  }
}
