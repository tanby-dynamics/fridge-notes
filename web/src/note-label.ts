// How a Note is labelled: its Title, or its creation-date label when untitled.
// Shared by the editor, the top bar, the notes list and PDF export.

// The labels themselves are shared with the server, which renders them in PDF exports.
export { creationDateLabel, noteLabel } from '@fridge-notes/shared'

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const dayFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const dayYearFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * A Note's creation time as the notes list shows it: the time for Notes made
 * today, otherwise the day ("23 Dec"), with the year when it isn't this year.
 */
export function listTimeLabel(createdAt: string, now: Date = new Date()): string {
  const created = new Date(createdAt)
  if (created.toDateString() === now.toDateString()) return timeFormat.format(created)
  return (created.getFullYear() === now.getFullYear() ? dayFormat : dayYearFormat).format(created)
}
