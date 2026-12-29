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

/** How a merge's Clashes are settled: one choice for all, or one per Clash, in the order of `clashes`. */
export type Choices = Settle | readonly Settle[]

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
  settle(choices: Choices): NoteText
  /**
   * Where one of my lines is in the text `settle(choices)` gives, so the
   * cursor can stay on its line. Lines count as the editor does: 0 is the
   * Title, 1 the body's first line. A line of mine they changed (and I didn't)
   * is followed to their version of it. A line of mine that's gone goes to the
   * line that now follows it, or the last line when none does.
   */
  lineOfMine(choices: Choices, line: number): number
}

/**
 * A stretch of the merged body: lines both sides agree on, each with the
 * index of my line it is (null for one only they have), or a Clash with the
 * index of its first line of mine.
 */
type Piece = { lines: string[]; mine: (number | null)[] } | (BodyClash & { mineAt: number })

const isClash = (p: Piece): p is BodyClash & { mineAt: number } => 'part' in p

const counting = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k)

/** Their lines in place of `count` of mine: each of mine follows the line in its position, if there is one. */
const inPlaceOf = (from: number, count: number, theirs: number) =>
  Array.from({ length: theirs }, (_, k) => (k < count ? from + k : null))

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
  // Where in my lines the base's line `at` is.
  let mineAt = 0
  const agreed = (lines: string[]) => {
    out.push({ lines, mine: counting(mineAt, lines.length) })
    mineAt += lines.length
  }
  for (const group of groups) {
    const start = Math.min(...group.map((h) => h.start))
    const end = Math.max(...group.map((h) => h.end))
    agreed(base.slice(at, start))
    at = end
    const was = base.slice(start, end)
    const myLines = apply(base, start, end, group.filter((h) => h.side === 'mine'))
    const theirLines = apply(base, start, end, group.filter((h) => h.side === 'theirs'))
    if (same(myLines, was)) {
      out.push({ lines: theirLines, mine: inPlaceOf(mineAt, myLines.length, theirLines.length) })
      mineAt += myLines.length
    } else if (same(theirLines, was) || same(myLines, theirLines)) agreed(myLines)
    else if (was.length === 0) {
      out.push({ lines: theirLines, mine: theirLines.map(() => null) })
      agreed(myLines)
    } else {
      out.push({ part: 'body', mine: myLines, theirs: theirLines, mineAt })
      mineAt += myLines.length
    }
  }
  agreed(base.slice(at))
  return out
}

/** A settled Clash's lines, each with the index of my line it is. */
function settled(clash: BodyClash & { mineAt: number }, choice: Settle): { lines: string[]; mine: (number | null)[] } {
  const mine = counting(clash.mineAt, clash.mine.length)
  if (choice === 'mine') return { lines: clash.mine, mine }
  if (choice === 'theirs') return { lines: clash.theirs, mine: inPlaceOf(clash.mineAt, clash.mine.length, clash.theirs.length) }
  return { lines: [...clash.theirs, ...clash.mine], mine: [...clash.theirs.map(() => null), ...mine] }
}

/** Merges a Note's Title and body. See the top of this file for the rules. */
export function mergeNote(base: NoteText, mine: NoteText, theirs: NoteText): NoteMerge {
  const titleClash: Clash | null =
    mine.title !== base.title && theirs.title !== base.title && mine.title !== theirs.title
      ? { part: 'title', mine: mine.title, theirs: theirs.title }
      : null
  const agreedTitle = mine.title === base.title ? theirs.title : mine.title
  const pieces = mergeLines(toLines(base.body), toLines(mine.body), toLines(theirs.body))
  const bodyClashes = pieces.filter(isClash)
  const clashes: Clash[] = [
    ...(titleClash ? [titleClash] : []),
    // Without the bookkeeping only the merge needs.
    ...bodyClashes.map(({ part, mine, theirs }): Clash => ({ part, mine, theirs })),
  ]

  /**
   * The settled Note and, for each of its lines (0 the Title), the line of
   * mine it is, counted the same way, or null for one only they have.
   */
  const settleLines = (choices: Choices) => {
    const choiceAt = (index: number) => (typeof choices === 'string' ? choices : choices[index]!)
    const offset = titleClash ? 1 : 0
    const lines: string[] = []
    const mine: (number | null)[] = []
    for (const p of pieces) {
      const part = isClash(p) ? settled(p, choiceAt(bodyClashes.indexOf(p) + offset)) : p
      lines.push(...part.lines)
      mine.push(...part.mine.map((m) => (m === null ? null : m + 1)))
    }
    let title = agreedTitle
    let titleIsMine = true
    if (titleClash) {
      const choice = choiceAt(0)
      title = choice === 'mine' ? titleClash.mine : titleClash.theirs
      if (choice === 'both' && titleClash.mine !== null) {
        lines.unshift(titleClash.mine)
        mine.unshift(0)
        titleIsMine = false
      }
    }
    return { text: { title, body: lines.join('\n') }, mine: [titleIsMine ? 0 : null, ...mine] }
  }

  return {
    clashes,
    settle: (choices) => settleLines(choices).text,
    lineOfMine(choices, line) {
      const { mine } = settleLines(choices)
      const exact = mine.indexOf(line)
      if (exact !== -1) return exact
      const after = mine.findIndex((m) => m !== null && m > line)
      return after !== -1 ? after : Math.max(mine.length - 1, 1)
    },
  }
}
