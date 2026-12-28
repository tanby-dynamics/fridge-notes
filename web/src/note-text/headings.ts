// Headings: a line that starts with one to six hashes, then a space
// ("# Shopping", "## Fruit"). They're still plain lines of text (ADR 0003).
// Unlike a list item's marker, the hashes stay visible, as part of the text:
// the editor and the PDF export only set the line larger.

const MARKER = /^(#{1,6}) /

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

/** The level of the heading a line is, by its hashes, or null if it isn't one. */
export function headingLevel(line: string): HeadingLevel | null {
  const match = MARKER.exec(line)
  return match ? (match[1]!.length as HeadingLevel) : null
}

/** The class that sets a heading's line, in the editor and in a PDF export (index.css). */
export const headingClass = (level: HeadingLevel) => `note-heading-${level}`

/**
 * A heading's place in the page's outline: under the Title, which is its level
 * 1. HTML stops at 6, so the two smallest headings share it.
 */
export const outlineLevel = (level: HeadingLevel) => Math.min(level + 1, 6) as 2 | 3 | 4 | 5 | 6
