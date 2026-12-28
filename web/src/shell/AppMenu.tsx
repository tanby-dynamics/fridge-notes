// The app menu: the app icon left of the search box, opening the Dark mode
// toggle and, at the bottom, links to the project's website and its GitHub
// Issues for support. The toggle leaves the menu open, to show its new state; a
// link, an outside tap and Escape close it.
import { useRef, useState } from 'react'
import type { Theme } from '../theme'
import { useDismiss } from '../use-dismiss'

const WEBSITE_URL = 'https://fridgenotes.tanbydynamics.co'
const SUPPORT_URL = 'https://github.com/tanby-dynamics/fridge-notes/issues'

export interface AppMenuProps {
  theme: Theme
  onThemeChange: (theme: Theme) => void
}

export function AppMenu({ theme, onThemeChange }: AppMenuProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDismiss(ref, () => setOpen(false), open)

  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-label="App menu"
        aria-haspopup="menu"
        aria-expanded={open}
        className="block rounded-lg p-1 hover:bg-stone-100 dark:hover:bg-stone-800"
        onClick={() => setOpen((o) => !o)}
      >
        <img src="/mark.svg" alt="" className="h-8 w-8" />
      </button>
      {open && (
        <div
          role="menu"
          aria-label="App"
          className="absolute left-0 top-full z-50 mt-1 w-56 overflow-hidden rounded-xl bg-white shadow-xl ring-1 ring-stone-200 dark:bg-stone-900 dark:ring-stone-700"
        >
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={theme === 'dark'}
            className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-stone-50 dark:hover:bg-stone-800"
            onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}
          >
            Dark mode
            <span
              aria-hidden="true"
              className="flex h-6 w-10 shrink-0 items-center rounded-full bg-stone-300 p-0.5 dark:bg-stone-500"
            >
              <span className="h-5 w-5 rounded-full bg-white shadow transition-transform dark:translate-x-4" />
            </span>
          </button>
          <div role="separator" className="border-t border-stone-200 dark:border-stone-700" />
          <a
            href={WEBSITE_URL}
            target="_blank"
            rel="noopener"
            role="menuitem"
            className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-stone-50 dark:hover:bg-stone-800"
            onClick={() => setOpen(false)}
          >
            Fridge Notes website
            <span aria-hidden="true">↗</span>
          </a>
          <a
            href={SUPPORT_URL}
            target="_blank"
            rel="noopener"
            role="menuitem"
            className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-stone-50 dark:hover:bg-stone-800"
            onClick={() => setOpen(false)}
          >
            Support
            <span aria-hidden="true">↗</span>
          </a>
        </div>
      )}
    </div>
  )
}
