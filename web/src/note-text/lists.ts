// List items: a line that starts with a hyphen or a number and a full stop,
// then a space ("- milk", "3. eggs"). A hyphen can have a checkbox after it
// ("- [ ] milk", or "- [x] milk" once ticked). They're still plain lines of
// text (ADR 0003); the marker is part of the text. The editor and the PDF
// export show the marker as a bullet, number or checkbox in a hanging indent instead of the
// text itself, and set consecutive list items together; Enter in one starts
// the next.

const MARKER = /^(?:-(?: \[([ xX])\])?|(\d+)\.) /

export interface ListMarker {
  /** The marker as written, with its space: "- ", "3. " or "- [x] ". */
  marker: string
  /** The marker the next list item starts with: "- " again, "4. ", or an unticked "- [ ] ". */
  next: string
  /** The text that shows in the marker's place: a bullet, or the number and its full stop. Empty for a checkbox, which is drawn. */
  shown: string
  kind: 'bullet' | 'number' | 'checkbox'
  /** Whether a checkbox is ticked. False for the other kinds. */
  checked: boolean
}

/** The marker of a checkbox, ticked or not. */
export const checkboxMarker = (checked: boolean) => (checked ? '- [x] ' : '- [ ] ')

/** The list marker a line starts with, or null if it isn't a list item. */
export function listMarker(line: string): ListMarker | null {
  const match = MARKER.exec(line)
  if (!match) return null
  const [marker, box, number] = match
  if (box !== undefined) return { marker, next: checkboxMarker(false), shown: '', kind: 'checkbox', checked: box !== ' ' }
  if (number === undefined) return { marker, next: '- ', shown: '•', kind: 'bullet', checked: false }
  return { marker, next: `${BigInt(number) + 1n}. `, shown: `${number}.`, kind: 'number', checked: false }
}
