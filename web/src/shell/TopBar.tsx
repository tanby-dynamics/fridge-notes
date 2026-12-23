// The top bar: ☰ (phones only), the Current note's label, ✎ New and ⋯.
import type { ReactNode, Ref } from 'react'
import { NoteMenu } from './NoteMenu'
import type { NoteMenuItem } from './note-menu-items'

export interface TopBarProps {
  /** The Current note's Title, or its creation-date label. */
  label: string
  onOpenList: () => void
  onNew: () => void
  menuItems: NoteMenuItem[]
  /** Shown under the bar, inside the sticky header: the "changed elsewhere" banner. */
  children?: ReactNode
  /** A slot just under the whole header, over the note column, for what floats there (the Link pill). */
  belowRef?: Ref<HTMLDivElement>
}

export function TopBar({ label, onOpenList, onNew, menuItems, children, belowRef }: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-stone-200 bg-stone-50/95 backdrop-blur dark:border-stone-800 dark:bg-stone-950/95">
      <div className="flex items-center gap-1 px-2 py-1.5">
        {/* The sidebar replaces ☰ on wide screens. */}
        <button type="button" aria-label="Notes" className="rounded-lg px-3 py-2 text-xl lg:hidden" onClick={onOpenList}>
          ☰
        </button>
        <span data-testid="note-label" className="min-w-0 flex-1 truncate px-1 py-2 text-sm text-stone-500 dark:text-stone-400">
          {label}
        </span>
        <button
          type="button"
          aria-label="New note"
          className="whitespace-nowrap rounded-lg px-3 py-2 font-semibold text-sky-700 dark:text-sky-400"
          onClick={onNew}
        >
          ✎ New
        </button>
        <NoteMenu items={menuItems} />
      </div>
      {children}
      {/* The header is the slot's containing block: it spans the note column and moves with the banner. */}
      <div ref={belowRef} className="pointer-events-none absolute inset-x-0 top-full px-3 pt-2" />
    </header>
  )
}
