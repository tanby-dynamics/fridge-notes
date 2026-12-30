// The time labels of the notes list and of Previous versions. A Note's own label (noteLabel and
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
  return dayLabel(created, now)
}

/**
 * When a Version was kept, as Previous versions shows it: "Today 14:05" for
 * today, otherwise the day ("3 Dec"), with the year when it isn't this year.
 */
export function keptTimeLabel(keptAt: string, now: Date = new Date()): string {
  const kept = new Date(keptAt)
  if (kept.toDateString() === now.toDateString()) return `Today ${timeFormat.format(kept)}`
  return dayLabel(kept, now)
}

const dayLabel = (at: Date, now: Date) => (at.getFullYear() === now.getFullYear() ? dayFormat : dayYearFormat).format(at)
