// The colour theme: Light or Dark. It follows the device until one is chosen in
// the app menu. Each browser keeps its own choice in localStorage; it isn't
// stored on the server. index.html applies the theme before the first paint,
// using the same rule as useTheme below, so a dark page doesn't flash light on load.
import { useCallback, useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'

/** index.html reads this key too. */
export const THEME_STORAGE_KEY = 'fridge-notes.theme'
const DEVICE_DARK = '(prefers-color-scheme: dark)'

/** A stored value as the chosen Theme: anything unknown, or nothing stored, is no choice. */
export function parseTheme(stored: string | null): Theme | null {
  return stored === 'light' || stored === 'dark' ? stored : null
}

/** The theme to show: the chosen one, or the device's until one is chosen. */
export function resolveTheme(chosen: Theme | null, deviceDark: boolean): Theme {
  return chosen ?? (deviceDark ? 'dark' : 'light')
}

function readStored(): Theme | null {
  try {
    return parseTheme(localStorage.getItem(THEME_STORAGE_KEY))
  } catch {
    return null
  }
}

function writeStored(theme: Theme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Storage is blocked: the choice lasts until the page reloads.
  }
}

/**
 * The theme showing, and a setter that stores a choice in this browser. Keeps
 * the `dark` class on <html> in step, including when another tab changes the
 * choice or, until one is made, the device switches between light and dark.
 * Call it once, in App.
 */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [chosen, setChosen] = useState(readStored)
  const [deviceDark, setDeviceDark] = useState(() => matchMedia(DEVICE_DARK).matches)
  const theme = resolveTheme(chosen, deviceDark)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme])

  useEffect(() => {
    const device = matchMedia(DEVICE_DARK)
    const onChange = () => setDeviceDark(device.matches)
    device.addEventListener('change', onChange)
    return () => device.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY || e.key === null) setChosen(readStored())
    }
    addEventListener('storage', onStorage)
    return () => removeEventListener('storage', onStorage)
  }, [])

  const setTheme = useCallback((next: Theme) => {
    writeStored(next)
    setChosen(next)
  }, [])
  return [theme, setTheme]
}
