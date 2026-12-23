// The colour theme: System (follow the device), Light or Dark. Each browser
// keeps its own choice in localStorage; it isn't stored on the server.
// index.html applies the stored theme before the first paint, using the
// same rule as isDark below, so a dark page doesn't flash light on load.
import { useCallback, useEffect, useState } from 'react'

export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

/** index.html reads this key too. */
export const THEME_STORAGE_KEY = 'fridge-notes.theme'
const DEVICE_DARK = '(prefers-color-scheme: dark)'

/** A stored value as a Theme: anything unknown, or nothing stored, is System. */
export function parseTheme(stored: string | null): Theme {
  return THEMES.find((t) => t === stored) ?? 'system'
}

/** Whether `theme` shows dark, given whether the device prefers dark. */
export function isDark(theme: Theme, deviceDark: boolean): boolean {
  return theme === 'dark' || (theme === 'system' && deviceDark)
}

function readStored(): Theme {
  try {
    return parseTheme(localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return 'system'
  }
}

function writeStored(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(THEME_STORAGE_KEY)
    else localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Storage is blocked: the choice lasts until the page reloads.
  }
}

/**
 * The theme chosen in this browser, and a setter that stores it. Keeps the
 * `dark` class on <html> in step, including when the device switches between
 * light and dark, or another tab changes the choice. Call it once, in App.
 */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setThemeState] = useState(readStored)

  useEffect(() => {
    const device = matchMedia(DEVICE_DARK)
    const apply = () => document.documentElement.classList.toggle('dark', isDark(theme, device.matches))
    apply()
    device.addEventListener('change', apply)
    return () => device.removeEventListener('change', apply)
  }, [theme])

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY || e.key === null) setThemeState(readStored())
    }
    addEventListener('storage', onStorage)
    return () => removeEventListener('storage', onStorage)
  }, [])

  const setTheme = useCallback((next: Theme) => {
    writeStored(next)
    setThemeState(next)
  }, [])
  return [theme, setTheme]
}
