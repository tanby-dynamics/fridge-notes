import { describe, expect, it } from 'vitest'
import { isDark, parseTheme } from './theme'

describe('parseTheme', () => {
  it('reads a stored theme', () => {
    expect(parseTheme('light')).toBe('light')
    expect(parseTheme('dark')).toBe('dark')
    expect(parseTheme('system')).toBe('system')
  })

  it('treats nothing stored, or anything unknown, as System', () => {
    expect(parseTheme(null)).toBe('system')
    expect(parseTheme('')).toBe('system')
    expect(parseTheme('Dark')).toBe('system')
  })
})

describe('isDark', () => {
  it('follows the device for System only', () => {
    expect(isDark('system', true)).toBe(true)
    expect(isDark('system', false)).toBe(false)
    expect(isDark('dark', false)).toBe(true)
    expect(isDark('light', true)).toBe(false)
  })
})
