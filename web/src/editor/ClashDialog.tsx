// "Which version to keep?": asked when a merge (ADR 0005) finds a Clash. Each
// Clash shows my version and theirs side by side, with Keep mine, Keep theirs
// and Keep both; everything that didn't clash is merged already. The last
// choice settles the merge. Closing it (Escape, or a tap outside) is Keep both
// for every Clash still open.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import type { Clash, Settle } from '../note-text/merge'
import { Sheet } from '../shell/Sheet'
import { useEscape } from '../use-escape'
import type { SettleClashes } from './note-saver'

export interface ClashQuestion {
  /** The note saver's `settle`: asks with the dialog when a merge has Clashes, and answers at once when it has none. */
  settle: SettleClashes
  /** True while the dialog is open: typing must wait, or the merge would miss what's typed. */
  asking: boolean
  /** The dialog, while it's open. */
  dialog: ReactNode
}

interface Asked {
  /** Tells one question's dialog from the next. */
  id: number
  clashes: readonly Clash[]
  answer: (choices: Settle | Settle[]) => void
}

/**
 * Asks which version to keep, one merge at a time. A merge asked about while
 * another is still open settles the first as Keep both; so does leaving the
 * Note with the dialog open, and one asked about after the Note has gone is
 * Keep both at once.
 */
export function useClashQuestion(): ClashQuestion {
  const [asked, setAsked] = useState<Asked | null>(null)
  const open = useRef<Asked | null>(null)
  const count = useRef(0)

  // Once the Note's view has gone there's no dialog to ask with.
  const mounted = useRef(false)

  const settle = useCallback<SettleClashes>((merge) => {
    if (merge.clashes.length === 0) return []
    if (!mounted.current) return 'both'
    open.current?.answer('both')
    return new Promise((resolve) => {
      const question: Asked = {
        id: ++count.current,
        clashes: merge.clashes,
        answer(choices) {
          if (open.current !== question) return
          open.current = null
          setAsked(null)
          resolve(choices)
        },
      }
      open.current = question
      setAsked(question)
    })
  }, [])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      open.current?.answer('both')
    }
  }, [])

  return {
    settle,
    asking: asked !== null,
    dialog: asked && <ClashDialog key={asked.id} clashes={asked.clashes} onSettled={asked.answer} />,
  }
}

export interface ClashDialogProps {
  /** The merge's Clashes, in Note order. */
  clashes: readonly Clash[]
  /** Called once, with one choice per Clash. */
  onSettled: (choices: Settle[]) => void
}

const CHOICES: { settle: Settle; label: string }[] = [
  { settle: 'mine', label: 'Keep mine' },
  { settle: 'theirs', label: 'Keep theirs' },
  { settle: 'both', label: 'Keep both' },
]

export function ClashDialog({ clashes, onSettled }: ClashDialogProps) {
  const headingId = useId()
  const [choices, setChoices] = useState<(Settle | undefined)[]>(() => clashes.map(() => undefined))

  const close = () => onSettled(choices.map((c) => c ?? 'both'))
  useEscape(close)

  const choose = (n: number, settle: Settle) => {
    const next = choices.map((c, k) => (k === n ? settle : c))
    if (next.every((c) => c !== undefined)) onSettled(next as Settle[])
    else setChoices(next)
  }

  return (
    <Sheet labelledBy={headingId} onBackdropTap={close}>
      <h2 id={headingId} className="heading mb-1 text-lg">
        Which version to keep?
      </h2>
      <p className="mb-4 text-sm text-stone-600 dark:text-stone-400">
        This note was changed elsewhere while you were changing it.
        {clashes.length > 1 ? ' These parts were changed both places.' : ' This part was changed both places.'}{' '}
        Everything else is already combined.
      </p>
      <ul className="flex flex-col gap-4">
        {clashes.map((clash, n) => (
          <li key={n}>
            <ClashChoice clash={clash} chosen={choices[n]} onChoose={(s) => choose(n, s)} autoFocus={n === 0} />
          </li>
        ))}
      </ul>
      {clashes.length > 1 && (
        <div className="mt-4 flex justify-end">
          <button type="button" className="rounded-lg px-4 py-2" onClick={close}>
            Keep both for the rest
          </button>
        </div>
      )}
    </Sheet>
  )
}

/** What a Clash shows: which part of the Note, and each side's lines (none where that side removed it). */
function shown(clash: Clash): { where: string; mine: readonly string[]; theirs: readonly string[] } {
  if (clash.part === 'body') return { where: 'A line', mine: clash.mine, theirs: clash.theirs }
  const lines = (title: string | null) => (title === null ? [] : [title])
  return { where: 'The title', mine: lines(clash.mine), theirs: lines(clash.theirs) }
}

function ClashChoice({
  clash,
  chosen,
  onChoose,
  autoFocus,
}: {
  clash: Clash
  chosen: Settle | undefined
  onChoose: (settle: Settle) => void
  autoFocus: boolean
}) {
  const labelId = useId()
  const { where, mine, theirs } = shown(clash)

  return (
    <div role="group" aria-labelledby={labelId} className="rounded-xl border border-stone-200 p-3 dark:border-stone-700">
      <p id={labelId} className="mb-2 text-sm font-medium">
        {where}
      </p>
      <div className="mb-3 grid grid-cols-2 gap-2">
        <Version heading="Mine" lines={mine} />
        <Version heading="Theirs" lines={theirs} />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {CHOICES.map(({ settle, label }, k) => (
          <button
            key={settle}
            type="button"
            aria-pressed={chosen === settle}
            className="rounded-lg px-3 py-1.5 text-sm ring-1 ring-stone-300 aria-pressed:bg-stone-800 aria-pressed:text-white dark:ring-stone-600 dark:aria-pressed:bg-stone-100 dark:aria-pressed:text-stone-900"
            onClick={() => onChoose(settle)}
            autoFocus={autoFocus && k === 0}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

function Version({ heading, lines }: { heading: string; lines: readonly string[] }) {
  return (
    <div className="min-w-0 rounded-lg bg-stone-100 p-2 dark:bg-stone-800">
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">{heading}</p>
      {lines.length === 0 ? (
        <p className="text-sm italic text-stone-500 dark:text-stone-400">(removed)</p>
      ) : (
        lines.map((line, k) => (
          <p key={k} className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">
            {line === '' ? '\u00a0' : line}
          </p>
        ))
      )}
    </div>
  )
}
