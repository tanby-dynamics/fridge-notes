// The ⋯ dropdown in the top bar. Its items come from note-menu-items.ts.
// Choosing an item closes the menu first; so do an outside tap and Escape.
import { useRef, useState } from 'react'
import type { NoteMenuItem } from './note-menu-items'
import { useDismiss } from '../use-dismiss'

export function NoteMenu({ items }: { items: NoteMenuItem[] }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, () => setOpen(false), open)

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded={open}
        className="rounded-lg px-3 py-2 text-xl"
        onClick={() => setOpen((o) => !o)}
      >
        ⋯
      </button>
      {open && (
        <div
          role="menu"
          aria-label="Note actions"
          className="absolute right-0 top-full z-50 w-60 overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700"
        >
          {items.length === 0 ? (
            <p className="px-4 py-3 text-sm text-stone-400 dark:text-stone-500">Nothing here yet</p>
          ) : (
            items.map((item, i) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                className={`block w-full px-4 py-3 text-left ${i > 0 ? 'border-t border-stone-100 dark:border-stone-800' : ''} ${item.danger ? 'text-red-600 dark:text-red-400' : ''}`}
                onClick={() => {
                  setOpen(false)
                  item.onSelect()
                }}
              >
                {item.label}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
