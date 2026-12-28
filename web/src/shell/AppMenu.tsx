// The app menu: the app icon left of the search box, opening the "Show archived
// notes" and Dark mode toggles, then Backup/Restore and, at the bottom, links
// to the project's website and its GitHub Issues for support. The toggles
// leave the menu open, to show their new state; any other item, an outside tap
// and Escape close it.
import { useRef, useState } from 'react'
import type { Theme } from '../theme'
import { useDismiss } from '../use-dismiss'

const WEBSITE_URL = 'https://fridgenotes.tanbydynamics.co'
const SUPPORT_URL = 'https://github.com/tanby-dynamics/fridge-notes/issues'

export interface AppMenuProps {
  theme: Theme
  onThemeChange: (theme: Theme) => void
  /** Whether the notes list and search take in Archived notes. */
  showArchived: boolean
  onShowArchivedChange: (show: boolean) => void
  /** Opens the Backup/Restore dialog. */
  onBackupRestore: () => void
}

export function AppMenu({ theme, onThemeChange, showArchived, onShowArchivedChange, onBackupRestore }: AppMenuProps) {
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
          <ToggleSwitch label="Show archived notes" on={showArchived} onChange={onShowArchivedChange} />
          <Separator />
          <ToggleSwitch
            label="Dark mode"
            on={theme === 'dark'}
            onChange={(dark) => onThemeChange(dark ? 'dark' : 'light')}
          />
          <Separator />
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-stone-50 dark:hover:bg-stone-800"
            onClick={() => {
              setOpen(false)
              onBackupRestore()
            }}
          >
            Backup/Restore
          </button>
          <Separator />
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

/** A menu item drawn as an on/off switch, announced as a checked or unchecked checkbox. */
function ToggleSwitch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-stone-50 dark:hover:bg-stone-800"
      onClick={() => onChange(!on)}
    >
      {label}
      <span
        aria-hidden="true"
        className={`flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 ${on ? 'bg-stone-500 dark:bg-stone-400' : 'bg-stone-300 dark:bg-stone-700'}`}
      >
        <span className={`h-5 w-5 rounded-full bg-white shadow transition-transform dark:bg-stone-100 ${on ? 'translate-x-4' : ''}`} />
      </span>
    </button>
  )
}

const Separator = () => <div role="separator" className="border-t border-stone-200 dark:border-stone-700" />
