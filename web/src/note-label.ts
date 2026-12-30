// The time labels of the notes list and of Previous versions. A Note's own
// label (noteLabel and creationDateLabel) is in @fridge-notes/shared, which
// PDF export uses too.

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const dayFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
const dayYearFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' })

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
 * When a Version was kept, as Previous versions shows it. In the last 7 days
 * it's the day and the time: "Today 14:05", "Yesterday 09:12", then the
 * weekday, "Mon 14:05". Before that, the day ("3 Dec"), with the year when
 * it isn't this year.
 */
export function keptTimeLabel(keptAt: string, now: Date = new Date()): string {
  const kept = new Date(keptAt)
  const daysAgo = calendarDaysBetween(kept, now)
  if (daysAgo >= 7) return dayLabel(kept, now)
  const day = daysAgo === 0 ? 'Today' : daysAgo === 1 ? 'Yesterday' : weekdayFormat.format(kept)
  return `${day} ${timeFormat.format(kept)}`
}

// How many midnights there are from one time to a later one, on the Device's
// own calendar. Rounded, as a day with a daylight-saving change isn't 24 hours.
const calendarDaysBetween = (from: Date, to: Date) => {
  const midnight = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime()
  return Math.round((midnight(to) - midnight(from)) / (24 * 60 * 60_000))
}

const dayLabel = (at: Date, now: Date) => (at.getFullYear() === now.getFullYear() ? dayFormat : dayYearFormat).format(at)
