// The line merge (ADR 0005): a three-way merge of a Note's text, line by line.
// It takes the base (the text this Device last got from the server), mine and
// theirs. The Title counts as one more line, kept apart from the body.
//
// A line only one side changed takes that change, and a change both sides made
// the same way is taken once. Lines both sides added in the same place, with
// nothing deleted there, are all kept: theirs first, then mine. Anything else
// both sides touched is a Clash: the same line changed differently, or one
// side changing a line the other deleted. Checklist lines and Attachment
// tokens are lines like any other.
import type { NoteText } from '@fridge-notes/shared'

/** How a Clash is settled: keep my version, theirs, or both (theirs, then mine). */
export type Settle = 'mine' | 'theirs' | 'both'

/**
 * Where both sides changed the same thing differently, with both versions.
 * In the body, either side's lines can be empty, where that side deleted them.
 * A Title is null where that side cleared it.
 */
export type Clash =
  | { part: 'title'; mine: string | null; theirs: string | null }
  | { part: 'body'; mine: string[]; theirs: string[] }

type BodyClash = Extract<Clash, { part: 'body' }>

export interface NoteMerge {
  /** Each Clash, in the order it appears in the Note: a Title Clash first. Empty when nothing clashed. */
  clashes: Clash[]
  /**
   * The merged text, with each Clash settled: all the same way, or one choice
   * per Clash, in the order of `clashes`. Settling a Title Clash as Both keeps
   * their Title and puts mine in as the first line of the body.
   */
  settle(choices: Settle | readonly Settle[]): NoteText
}

/** A stretch of the merged body: lines both sides agree on, or a Clash. */
type Piece = string[] | BodyClash

/** One side's change to the base: its lines `start` to `end` became `lines`. */
interface Hunk {
  side: 'mine' | 'theirs'
  start: number
  end: number
  lines: string[]
}

const toLines = (body: string): string[] => (body === '' ? [] : body.split('\n'))

/** The hunks that turn `base` into `side`, from the longest run of lines they share. */
function hunks(base: readonly string[], other: readonly string[], side: Hunk['side']): Hunk[] {
  // Lines the two share at the start and the end need no table.
  let first = 0
  while (first < base.length && first < other.length && base[first] === other[first]) first++
  let n = base.length
  let m = other.length
  while (n > first && m > first && base[n - 1] === other[m - 1]) {
    n--
    m--
  }

  // common[i - first][j - first]: how many lines base[i..n] and other[j..m] share, in order.
  const common = Array.from({ length: n - first + 1 }, () => new Uint32Array(m - first + 1))
  const shared = (i: number, j: number) => common[i - first]![j - first]!
  for (let i = n - 1; i >= first; i--)
    for (let j = m - 1; j >= first; j--)
      common[i - first]![j - first] = base[i] === other[j] ? shared(i + 1, j + 1) + 1 : Math.max(shared(i + 1, j), shared(i, j + 1))

  const found: Hunk[] = []
  let i = first
  let j = first
  let open: Hunk | null = null
  while (i < n || j < m) {
    if (i < n && j < m && base[i] === other[j]) {
      open = null
      i++
      j++
      continue
    }
    if (!open) found.push((open = { side, start: i, end: i, lines: [] }))
    if (j < m && (i === n || shared(i, j + 1) >= shared(i + 1, j))) open.lines.push(other[j++]!)
    else open.end = ++i
  }
  return found.flatMap(lineByLine)
}

/**
 * A run of changed lines, split so each base line pairs with the line that
 * replaced it, and what's left over is lines added or deleted after them. So
 * a line both sides changed the same way doesn't drag its neighbour's Clash
 * in with it.
 */
function lineByLine(h: Hunk): Hunk[] {
  const paired = Math.min(h.end - h.start, h.lines.length)
  const out: Hunk[] = []
  for (let k = 0; k < paired; k++) out.push({ side: h.side, start: h.start + k, end: h.start + k + 1, lines: [h.lines[k]!] })
  const at = h.start + paired
  if (at < h.end || paired < h.lines.length) out.push({ side: h.side, start: at, end: h.end, lines: h.lines.slice(paired) })
  return out
}

/** Whether hunks from the two sides touch the same base lines, or add lines at the same place. */
function overlap(a: Hunk, b: Hunk): boolean {
  const aAdds = a.start === a.end
  const bAdds = b.start === b.end
  if (aAdds && bAdds) return a.start === b.start
  if (aAdds) return b.start < a.start && a.start < b.end
  if (bAdds) return a.start < b.start && b.start < a.end
  return Math.max(a.start, b.start) < Math.min(a.end, b.end)
}

/** The base's lines `start` to `end` with one side's hunks among them applied. */
function apply(base: readonly string[], start: number, end: number, changes: readonly Hunk[]): string[] {
  const out: string[] = []
  let at = start
  for (const h of changes) {
    out.push(...base.slice(at, h.start), ...h.lines)
    at = h.end
  }
  out.push(...base.slice(at, end))
  return out
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((line, i) => line === b[i])

function mergeLines(base: readonly string[], mine: readonly string[], theirs: readonly string[]): Piece[] {
  const all = [...hunks(base, mine, 'mine'), ...hunks(base, theirs, 'theirs')].sort(
    (a, b) => a.start - b.start || a.end - b.end,
  )
  const groups: Hunk[][] = []
  for (const h of all) {
    const last = groups.at(-1)
    if (last?.some((g) => g.side !== h.side && overlap(g, h))) last.push(h)
    else groups.push([h])
  }

  const out: Piece[] = []
  let at = 0
  for (const group of groups) {
    const start = Math.min(...group.map((h) => h.start))
    const end = Math.max(...group.map((h) => h.end))
    out.push(base.slice(at, start))
    at = end
    const was = base.slice(start, end)
    const myLines = apply(base, start, end, group.filter((h) => h.side === 'mine'))
    const theirLines = apply(base, start, end, group.filter((h) => h.side === 'theirs'))
    if (same(myLines, was)) out.push(theirLines)
    else if (same(theirLines, was) || same(myLines, theirLines)) out.push(myLines)
    else if (was.length === 0) out.push([...theirLines, ...myLines])
    else out.push({ part: 'body', mine: myLines, theirs: theirLines })
  }
  out.push(base.slice(at))
  return out
}

function settled(clash: BodyClash, choice: Settle): string[] {
  if (choice === 'mine') return clash.mine
  if (choice === 'theirs') return clash.theirs
  return [...clash.theirs, ...clash.mine]
}

/** Merges a Note's Title and body. See the top of this file for the rules. */
export function mergeNote(base: NoteText, mine: NoteText, theirs: NoteText): NoteMerge {
  const titleClash: Clash | null =
    mine.title !== base.title && theirs.title !== base.title && mine.title !== theirs.title
      ? { part: 'title', mine: mine.title, theirs: theirs.title }
      : null
  const agreedTitle = mine.title === base.title ? theirs.title : mine.title
  const pieces = mergeLines(toLines(base.body), toLines(mine.body), toLines(theirs.body))
  const clashes: Clash[] = [
    ...(titleClash ? [titleClash] : []),
    ...pieces.filter((p): p is BodyClash => !Array.isArray(p)),
  ]

  return {
    clashes,
    settle(choices) {
      const choiceFor = (clash: Clash) => (typeof choices === 'string' ? choices : choices[clashes.indexOf(clash)]!)
      const body = pieces.flatMap((p) => (Array.isArray(p) ? p : settled(p, choiceFor(p))))
      if (!titleClash) return { title: agreedTitle, body: body.join('\n') }
      const choice = choiceFor(titleClash)
      if (choice === 'mine') return { title: titleClash.mine, body: body.join('\n') }
      if (choice === 'both' && titleClash.mine !== null) body.unshift(titleClash.mine)
      return { title: titleClash.theirs, body: body.join('\n') }
    },
  }
}
