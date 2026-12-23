// How a Note is labelled: its Title, or its creation-date label when untitled.
// Shared by the editor, the top bar and (later) the notes list and PDF export.

const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

/** For example "Wed, 23 Dec 2026, 10:30 am", in the browser's locale and time zone. */
export const creationDateLabel = (createdAt: string): string => dateTimeFormat.format(new Date(createdAt))

export const noteLabel = (note: { title: string | null; createdAt: string }): string =>
  note.title ?? creationDateLabel(note.createdAt)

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
