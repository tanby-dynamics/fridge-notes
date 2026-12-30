// @vitest-environment happy-dom
// An opened Version (#70), compared with the Note's current Title and text in
// one column: lines a Revert would bring back are highlighted (<ins>), lines it
// would remove are struck through (<del>), and the rest are shown normally.
// Its Revert to this version (#71) is disabled when it's the same as now.
import type { Attachment, NoteText } from '@fridge-notes/shared'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VersionComparison } from './VersionComparison'

const note = (title: string | null, ...lines: string[]): NoteText => ({ title, body: lines.join('\n') })

function shown(version: NoteText, current: NoteText, attachments: Attachment[] = []) {
  document.body.innerHTML = renderToStaticMarkup(
    createElement(VersionComparison, { version, current, attachments, onRevert: () => {} }),
  )
  const texts = (selector: string) => [...document.body.querySelectorAll(selector)].map((e) => e.textContent)
  return {
    brought: texts('ins'),
    removed: texts('del'),
    /** The compared Title and text, in reading order. */
    text: document.querySelector('article')?.textContent,
    said: document.body.textContent,
    revertButton: [...document.body.querySelectorAll('button')].find((b) => b.textContent === 'Revert to this version'),
  }
}

describe('VersionComparison', () => {
  it('highlights a line the Version has and the current text doesn’t', () => {
    const { brought, removed, text } = shown(note('Shopping', 'milk', 'eggs', 'bread'), note('Shopping', 'milk', 'bread'))
    expect(brought).toEqual(['eggs'])
    expect(removed).toEqual([])
    expect(text).toContain('milk')
    expect(text).toContain('bread')
  })

  it('strikes through a line the current text has and the Version doesn’t, where it is now', () => {
    const { brought, removed, text } = shown(note('Shopping', 'milk', 'bread'), note('Shopping', 'milk', 'eggs', 'bread'))
    expect(brought).toEqual([])
    expect(removed).toEqual(['eggs'])
    expect(text).toBe('Shoppingmilkeggsbread')
  })

  it('shows a changed line as the current one struck through, then the Version’s highlighted', () => {
    const { brought, removed, text } = shown(note('Shopping', 'milk', '2 eggs'), note('Shopping', 'milk', '6 eggs'))
    expect(removed).toEqual(['6 eggs'])
    expect(brought).toEqual(['2 eggs'])
    expect(text).toBe('Shoppingmilk6 eggs2 eggs')
  })

  it('marks a different Title the same way', () => {
    const { brought, removed } = shown(note('Shopping', 'milk'), note('Groceries', 'milk'))
    expect(removed).toEqual(['Groceries'])
    expect(brought).toEqual(['Shopping'])
    expect(document.querySelector('del h1')?.textContent).toBe('Groceries')
    expect(document.querySelector('ins h1')?.textContent).toBe('Shopping')
  })

  it('marks a cleared Title as removed, with nothing to bring back', () => {
    const { brought, removed } = shown(note(null, 'milk'), note('Shopping', 'milk'))
    expect(removed).toEqual(['Shopping'])
    expect(brought).toEqual([])
  })

  it('says “Same as now” for a Version that matches the current Title and text', () => {
    const { brought, removed, text, said } = shown(note('Shopping', 'milk'), note('Shopping', 'milk'))
    expect(brought).toEqual([])
    expect(removed).toEqual([])
    expect(text).toBe('Shoppingmilk')
    expect(said).toContain('Same as now')
  })

  it('doesn’t say “Same as now” when only the Title differs', () => {
    expect(shown(note('Shopping', 'milk'), note('Groceries', 'milk')).said).not.toContain('Same as now')
  })

  it('offers Revert to this version, disabled on a Version that’s the same as now', () => {
    expect(shown(note('Shopping', 'milk', 'eggs'), note('Shopping', 'milk')).revertButton?.disabled).toBe(false)
    expect(shown(note('Shopping', 'milk'), note('Groceries', 'milk')).revertButton?.disabled).toBe(false)
    expect(shown(note('Shopping', 'milk'), note('Shopping', 'milk')).revertButton?.disabled).toBe(true)
  })

  it('shows the token of an Attachment deleted since the Version was kept as plain text (#72)', () => {
    // Attachment 7 was an Image, deleted (as by a Restore) after the Version was kept.
    const { brought, text } = shown(note('Shopping', 'milk', '[[attachment:7]]'), note('Shopping', 'milk'), [])

    expect(brought).toEqual(['[[attachment:7]]'])
    expect(document.querySelector('img')).toBeNull()
    expect(text).toBe('Shoppingmilk[[attachment:7]]')
  })

  it('shows Images and Files of the Note’s current Attachments, and other tokens as plain text', () => {
    const attachment = { noteId: 1, size: 2048, createdAt: '2026-12-01T00:00:00.000Z', hasVariant: false }
    const attachments: Attachment[] = [
      { ...attachment, id: 5, kind: 'image', filename: 'list.jpg', mimeType: 'image/jpeg', width: 40, height: 30 },
      { ...attachment, id: 6, kind: 'file', filename: 'recipe.pdf', mimeType: 'application/pdf', width: null, height: null },
    ]
    const { brought } = shown(
      note('Shopping', '[[attachment:5]]', 'see [[attachment:6]]', 'gone [[attachment:9]]'),
      note('Shopping'),
      attachments,
    )
    expect(document.querySelector('ins img')?.getAttribute('alt')).toBe('list.jpg')
    expect(brought[1]).toMatch(/^see .*recipe\.pdf/)
    expect(brought[1]).not.toContain('[[attachment:6]]')
    expect(brought[2]).toBe('gone [[attachment:9]]')
  })
})
