// How a Note is labelled: its Title, or its creation-date label when untitled.
// The editor, the top bar and the notes list show it in the browser's locale
// and time zone; PDF export renders it on the server for the time zone (and
// locale) the client sent, so the PDF matches the screen.

/** Where a date label is shown. Both default to the runtime's own. */
export interface LabelZone {
  /** An IANA time zone such as "Australia/Sydney". */
  timeZone?: string
  /** A BCP 47 locale such as "en-AU". */
  locale?: string
}

/** For example "Wed, 23 Dec 2026, 10:30 am". Throws a RangeError for an unknown time zone. */
export function creationDateLabel(createdAt: string, { timeZone, locale }: LabelZone = {}): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).format(new Date(createdAt))
}

export const noteLabel = (note: { title: string | null; createdAt: string }, zone: LabelZone = {}): string =>
  note.title ?? creationDateLabel(note.createdAt, zone)
