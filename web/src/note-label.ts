// The notes list's time label. A Note's own label (noteLabel and
// creationDateLabel) is in @fridge-notes/shared, which PDF export uses too.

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
