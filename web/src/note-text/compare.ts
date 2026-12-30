// The line comparison (ADR 0005, #68): how two Notes' texts differ, line by
// line, with the Title counted as one more line. Each line is in both texts,
// or only in the first or the second, in the order a reader would see them.
// The three-way merge is built on it, and Previous versions shows it.
//
// Where a run of lines changed, each line only in the first comes just before
// the line only in the second that replaced it, and what's left over follows.
import type { NoteText } from '@fridge-notes/shared'

/** Which of the two compared texts a line is in. */
export type LineIn = 'both' | 'first' | 'second'

/** One line of a comparison: the Title, or a line of the body. */
export interface ComparedLine {
  part: 'title' | 'body'
  line: string
  in: LineIn
}

/** A body's lines: an empty body has none. */
export const toLines = (body: string): string[] => (body === '' ? [] : body.split('\n'))

/**
 * Two lists of lines compared, from the longest run of lines they share. Where
 * both choices share as many, a line only in the second is taken before one
 * only in the first, which the merge relies on.
 */
export function compareLines(first: readonly string[], second: readonly string[]): { line: string; in: LineIn }[] {
  // Lines the two share at the start and the end need no table.
  let start = 0
  while (start < first.length && start < second.length && first[start] === second[start]) start++
  let n = first.length
  let m = second.length
  while (n > start && m > start && first[n - 1] === second[m - 1]) {
    n--
    m--
  }

  // common[i - start][j - start]: how many lines first[i..n] and second[j..m] share, in order.
  const common = Array.from({ length: n - start + 1 }, () => new Uint32Array(m - start + 1))
  const shared = (i: number, j: number) => common[i - start]![j - start]!
  for (let i = n - 1; i >= start; i--)
    for (let j = m - 1; j >= start; j--)
      common[i - start]![j - start] =
        first[i] === second[j] ? shared(i + 1, j + 1) + 1 : Math.max(shared(i + 1, j), shared(i, j + 1))

  const out: { line: string; in: LineIn }[] = first.slice(0, start).map((line) => ({ line, in: 'both' }))
  // The changed run being walked: lines only in the first, and only in the second.
  let gone: string[] = []
  let added: string[] = []
  const endRun = () => {
    const paired = Math.min(gone.length, added.length)
    for (let k = 0; k < paired; k++) out.push({ line: gone[k]!, in: 'first' }, { line: added[k]!, in: 'second' })
    out.push(...gone.slice(paired).map((line) => ({ line, in: 'first' as const })))
    out.push(...added.slice(paired).map((line) => ({ line, in: 'second' as const })))
    gone = []
    added = []
  }
  let i = start
  let j = start
  while (i < n || j < m) {
    if (i < n && j < m && first[i] === second[j]) {
      endRun()
      out.push({ line: first[i]!, in: 'both' })
      i++
      j++
    } else if (j < m && (i === n || shared(i, j + 1) >= shared(i + 1, j))) added.push(second[j++]!)
    else gone.push(first[i++]!)
  }
  endRun()
  out.push(...first.slice(n).map((line) => ({ line, in: 'both' as const })))
  return out
}

/**
 * Two Notes' texts compared line by line, the Title first. A Title the same in
 * both is one line; a different one is two, the first's then the second's. A
 * Title that's cleared isn't a line at all, so an untitled side has none.
 */
export function compareNotes(first: NoteText, second: NoteText): ComparedLine[] {
  const title: ComparedLine[] =
    first.title === second.title
      ? first.title === null
        ? []
        : [{ part: 'title', line: first.title, in: 'both' }]
      : [
          ...(first.title === null ? [] : [{ part: 'title' as const, line: first.title, in: 'first' as const }]),
          ...(second.title === null ? [] : [{ part: 'title' as const, line: second.title, in: 'second' as const }]),
        ]
  const body = compareLines(toLines(first.body), toLines(second.body)).map((l): ComparedLine => ({ part: 'body', ...l }))
  return [...title, ...body]
}
