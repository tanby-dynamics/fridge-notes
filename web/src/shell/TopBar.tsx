// The top bar: ☰ (phones only), the Current note's label (with a pin after it on a Pinned note), Insert (the editor's) and ⋯, whose first item is New note.
import type { Ref } from 'react'
import { NewNoteIcon, PinIcon } from '../icons'
import { NoteMenu } from './NoteMenu'
import type { NoteMenuItem } from './note-menu-items'

export interface TopBarProps {
  /** The Current note's Title, or its creation-date label. */
  label: string
  /** It's a Pinned note: a pin icon follows the label. */
  pinned: boolean
  onOpenList: () => void
  onNew: () => void
  menuItems: NoteMenuItem[]
  /** A slot just under the whole header, over the note column, for what floats there (the Link pill). */
  belowRef?: Ref<HTMLDivElement>
  /** A slot left of ⋯ for the editor's Insert menu. */
  insertRef?: Ref<HTMLDivElement>
}

export function TopBar({ label, pinned, onOpenList, onNew, menuItems, belowRef, insertRef }: TopBarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-stone-200 bg-stone-50/95 backdrop-blur dark:border-stone-800 dark:bg-stone-950/95">
      <div className="flex items-center gap-1 px-2 py-1.5">
        {/* The sidebar replaces ☰ on wide screens. */}
        <button type="button" aria-label="Notes" className="rounded-lg px-3 py-2 text-xl lg:hidden" onClick={onOpenList}>
          ☰
        </button>
        {/* Only the label gives way when space is short, so the pin always shows. */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-2 text-sm text-stone-500 dark:text-stone-400">
          <span data-testid="note-label" className="min-w-0 truncate">
            {label}
          </span>
          {pinned && (
            <span role="img" aria-label="Pinned" title="Pinned" className="shrink-0">
              <PinIcon className="h-4 w-4" />
            </span>
          )}
        </div>
        <div ref={insertRef} className="contents" />
        {/* New note is there even while a new Note is still being made and has no items of its own. */}
        <NoteMenu items={[{ key: 'new', label: 'New note', icon: NewNoteIcon, onSelect: onNew }, ...menuItems]} />
      </div>
      {/* The header is the slot's containing block: it spans the note column. */}
      <div ref={belowRef} className="pointer-events-none absolute inset-x-0 top-full px-3 pt-2" />
    </header>
  )
}
