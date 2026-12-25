// Paste flattening, part of the note-text conversion module: pasted HTML
// becomes the stored body format (ADR 0003), plain paragraphs one per line.
// Nothing pasted keeps formatting or hides a URL behind a label.
import { attachmentToken, type AttachmentKind } from '@fridge-notes/shared'

/** Elements that start and end a paragraph. */
const BLOCKS = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION',
  'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'P',
  'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY', 'TFOOT', 'THEAD', 'CAPTION',
])

/** Elements whose content is never pasted. */
const DROPPED = new Set([
  'HEAD', 'TITLE', 'META', 'LINK', 'STYLE', 'SCRIPT', 'NOSCRIPT', 'TEMPLATE', 'IMG', 'PICTURE', 'SVG', 'VIDEO',
  'AUDIO', 'IFRAME', 'OBJECT', 'EMBED', 'CANVAS',
])

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim()

const SCHEME = /^https?:\/\//i

/**
 * A link as visible text: `label (URL)`, or just the URL when the label is
 * the URL (with or without its scheme). A link that isn't http(s), such as
 * `javascript:`, `mailto:`, a relative path or an anchor, keeps only its label.
 */
function linkText(label: string, href: string): string {
  const url = href.trim()
  if (!SCHEME.test(url)) return label
  if (label === '' || label === url || label === url.replace(SCHEME, '')) return url
  return `${label} (${url})`
}

/** The paragraphs the nodes flatten to, with empty ones left out. */
function flatten(nodes: Iterable<Node>, isOwnAttachment: (id: number) => boolean): string[] {
  const lines: string[] = []
  let line = ''
  /** How many lists the walk is inside. */
  let depth = 0
  /** A list item's marker, waiting for the item's first paragraph. */
  let marker = ''

  const end = () => {
    const text = collapse(line)
    if (text !== '') {
      lines.push(marker + text)
      marker = ''
    }
    line = ''
  }

  /** One paragraph per item, markers kept as text, two spaces per level of nesting. */
  const list = (el: Element) => {
    end()
    const numbered = el.tagName.toUpperCase() === 'OL'
    let number = numbered ? Number.parseInt(el.getAttribute('start') ?? '', 10) || 1 : 0
    const indent = '  '.repeat(depth)
    depth++
    el.childNodes.forEach((child) => {
      if (child.nodeType === Node.ELEMENT_NODE && (child as Element).tagName.toUpperCase() === 'LI') {
        end()
        marker = indent + (numbered ? `${number++}. ` : '- ')
        child.childNodes.forEach(walk)
        end()
        marker = ''
      } else walk(child)
    })
    depth--
  }

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      line += node.textContent ?? ''
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return
    const el = node as Element
    const tag = el.tagName.toUpperCase()
    if (el.hasAttribute('data-attachment-id')) {
      // A File pill or an Image copied from a Note: its token again, if it's
      // this Note's own. An Image's token goes on a line of its own.
      const id = Number(el.getAttribute('data-attachment-id'))
      if (!(Number.isInteger(id) && id > 0 && isOwnAttachment(id))) return
      if (tag !== 'IMG') {
        line += attachmentToken(id)
        return
      }
      end()
      lines.push(attachmentToken(id))
      return
    }
    // Any other image is remote, and dropped without being fetched.
    if (DROPPED.has(tag)) return
    if (tag === 'BR') return end()
    // A list item copied from a Note: its marker isn't in its text (editor/lists.ts).
    const listMarker = el.getAttribute('data-list-marker')
    if (listMarker) {
      end()
      marker = listMarker
    }
    if (tag === 'UL' || tag === 'OL') return list(el)
    if (tag === 'TR') {
      // One paragraph per row; header rows are rows like any other.
      end()
      const cells = Array.from(el.children).filter((cell) => cell.tagName === 'TD' || cell.tagName === 'TH')
      const row = cells.map((cell) => flatten(cell.childNodes, isOwnAttachment).join(' '))
      if (row.some((cell) => cell !== '')) lines.push(row.join(' | '))
      return
    }
    if (tag === 'A') {
      line += linkText(flatten(el.childNodes, isOwnAttachment).join(' '), el.getAttribute('href') ?? '')
      return
    }
    const block = BLOCKS.has(tag)
    if (block) end()
    el.childNodes.forEach(walk)
    if (block) end()
    // An empty copied list item's marker goes with it.
    if (listMarker) marker = ''
  }

  for (const node of nodes) walk(node)
  end()
  return lines
}

/** Raster image types: these are Images. Everything else, SVG and HEIC included, is a File. */
const RASTER = /^image\/(png|jpeg|gif|webp|avif)$/i

/**
 * What a pasted or dropped file becomes. Raster image data (a screenshot, or
 * "Copy image") is an Image; anything else is a File. The Insert menu decides
 * for itself and doesn't ask.
 */
export const pastedFileKind = (file: { type: string }): AttachmentKind => (RASTER.test(file.type) ? 'image' : 'file')

/**
 * Flattens pasted HTML to stored body text: one line per paragraph. A File
 * pill copied from a Note becomes its token when the id is one of this Note's
 * Attachments, and is dropped otherwise (ADR 0003).
 */
export function pastedHtmlToText(html: string, isOwnAttachment: (id: number) => boolean = () => false): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return flatten(doc.body.childNodes, isOwnAttachment).join('\n')
}
