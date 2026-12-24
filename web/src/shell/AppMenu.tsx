// The app menu: the app icon left of the search box, opening the theme choice
// (System, Light or Dark) and, at the bottom, a link to the project's website.
// Choosing either closes the menu; so do an outside tap and Escape.
import { useRef, useState } from 'react'
import type { Theme } from '../theme'
import { useDismiss } from '../use-dismiss'

const WEBSITE_URL = 'https://fridgenotes.tanbydynamics.co'

const THEME_LABELS: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' }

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
          <p className="heading px-4 pb-1 pt-3 text-xs uppercase text-stone-500 dark:text-stone-400">Theme</p>
          {(Object.keys(THEME_LABELS) as Theme[]).map((t) => (
            <button
              key={t}
              type="button"
              role="menuitemradio"
              aria-checked={t === theme}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-stone-50 dark:hover:bg-stone-800"
              onClick={() => {
                setOpen(false)
                onThemeChange(t)
              }}
            >
              {THEME_LABELS[t]}
              {t === theme && <span aria-hidden="true">✓</span>}
            </button>
          ))}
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
        </div>
      )}
    </div>
  )
}
