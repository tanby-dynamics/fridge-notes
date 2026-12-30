// Thinning older Versions (ADR 0006, #73), so a Note's history keeps recent
// detail without growing for ever: every Version from the last day, then the
// newest of each day for a month, then the newest of each week. There's no
// other cap. Days and weeks are UTC, like every time the server keeps, and a
// week starts on Monday. A pure rule over when each Version was kept, so it can
// be tried with fixed times.

const DAY_MS = 24 * 60 * 60_000

/** Versions younger than this are all kept. */
export const KEEP_ALL_FOR_MS = DAY_MS
/** Versions up to this old are kept one a day; older ones, one a week. */
export const KEEP_DAILY_FOR_MS = 30 * DAY_MS

/** A Version, as far as thinning needs to know: which one, and when it was kept. */
export interface KeptVersion {
  id: number
  /** ISO 8601, UTC. */
  keptAt: string
}

/** The ids of a Note's Versions that thinning drops, as of `now`. */
export function versionsToThin(versions: readonly KeptVersion[], now: Date): number[] {
  // Newest first, so the first Version seen in each day or week is the one kept.
  // Two kept at the same moment: the later id is the newer.
  const newestFirst = versions
    .map((v) => ({ id: v.id, at: Date.parse(v.keptAt) }))
    .sort((a, b) => b.at - a.at || b.id - a.id)
  const seen = new Set<string>()
  const thinned: number[] = []
  for (const { id, at } of newestFirst) {
    const age = now.getTime() - at
    if (age < KEEP_ALL_FOR_MS) continue
    const day = Math.floor(at / DAY_MS)
    // 1 January 1970 was a Thursday, so day 4 was the first Monday.
    const period = age <= KEEP_DAILY_FOR_MS ? `day ${day}` : `week ${Math.floor((day + 3) / 7)}`
    if (seen.has(period)) thinned.push(id)
    else seen.add(period)
  }
  return thinned
}
