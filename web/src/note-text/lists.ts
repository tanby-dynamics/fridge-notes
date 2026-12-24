// List items: a line that starts with a hyphen or a number and a full stop,
// then a space ("- milk", "3. eggs"). They're still plain lines of text
// (ADR 0003); the marker is part of the text. The editor and the PDF export
// show the marker as a bullet or number in a hanging indent instead of the
// text itself, and set consecutive list items together; Enter in one starts
// the next.

const MARKER = /^(?:-|(\d+)\.) /

export interface ListMarker {
  /** The marker as written, with its space: "- " or "3. ". */
  marker: string
  /** The marker the next list item starts with: "- " again, or "4. ". */
  next: string
  /** What shows in the marker's place: a bullet, or the number and its full stop. */
  shown: string
}

/** The list marker a line starts with, or null if it isn't a list item. */
export function listMarker(line: string): ListMarker | null {
  const match = MARKER.exec(line)
  if (!match) return null
  const number = match[1]
  if (number === undefined) return { marker: match[0], next: '- ', shown: '•' }
  return { marker: match[0], next: `${BigInt(number) + 1n}. `, shown: `${number}.` }
}
