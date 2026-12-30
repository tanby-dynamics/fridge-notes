// The two-way line comparison (#68): how two Notes' texts differ, line by
// line, with the Title as one more line.
import { describe, expect, it } from 'vitest'
import type { NoteText } from '@fridge-notes/shared'
import { compareNotes } from './compare'

const note = (title: string | null, ...lines: string[]): NoteText => ({ title, body: lines.join('\n') })

describe('compareNotes', () => {
  it('marks every line as in both when the texts are the same', () => {
    const text = note('Shopping', '- [ ] milk', '- [x] bread')
    expect(compareNotes(text, text)).toEqual([
      { part: 'title', line: 'Shopping', in: 'both' },
      { part: 'body', line: '- [ ] milk', in: 'both' },
      { part: 'body', line: '- [x] bread', in: 'both' },
    ])
  })

  it('marks lines only the second has where they were added', () => {
    expect(compareNotes(note('Shopping', 'milk', 'eggs'), note('Shopping', 'milk', 'bread', 'eggs', 'tea'))).toEqual([
      { part: 'title', line: 'Shopping', in: 'both' },
      { part: 'body', line: 'milk', in: 'both' },
      { part: 'body', line: 'bread', in: 'second' },
      { part: 'body', line: 'eggs', in: 'both' },
      { part: 'body', line: 'tea', in: 'second' },
    ])
  })

  it('marks lines only the first has where they were removed', () => {
    expect(compareNotes(note('Shopping', 'milk', 'bread', 'eggs', 'tea'), note('Shopping', 'milk', 'eggs'))).toEqual([
      { part: 'title', line: 'Shopping', in: 'both' },
      { part: 'body', line: 'milk', in: 'both' },
      { part: 'body', line: 'bread', in: 'first' },
      { part: 'body', line: 'eggs', in: 'both' },
      { part: 'body', line: 'tea', in: 'first' },
    ])
  })

  it('puts a changed line just before the line that replaced it', () => {
    expect(compareNotes(note('Shopping', 'milk', '- [ ] bread', 'eggs'), note('Shopping', 'milk', '- [x] bread', 'eggs'))).toEqual([
      { part: 'title', line: 'Shopping', in: 'both' },
      { part: 'body', line: 'milk', in: 'both' },
      { part: 'body', line: '- [ ] bread', in: 'first' },
      { part: 'body', line: '- [x] bread', in: 'second' },
      { part: 'body', line: 'eggs', in: 'both' },
    ])
  })

  it('pairs each of several changed lines with its replacement, then the rest', () => {
    expect(compareNotes(note(null, 'milk', 'bread', 'jam'), note(null, 'oat milk', 'sourdough', 'honey', 'tea', 'jam'))).toEqual([
      { part: 'body', line: 'milk', in: 'first' },
      { part: 'body', line: 'oat milk', in: 'second' },
      { part: 'body', line: 'bread', in: 'first' },
      { part: 'body', line: 'sourdough', in: 'second' },
      { part: 'body', line: 'honey', in: 'second' },
      { part: 'body', line: 'tea', in: 'second' },
      { part: 'body', line: 'jam', in: 'both' },
    ])
  })

  it('marks a changed Title as two lines, the first’s then the second’s', () => {
    expect(compareNotes(note('Shopping', 'milk'), note('Groceries', 'milk'))).toEqual([
      { part: 'title', line: 'Shopping', in: 'first' },
      { part: 'title', line: 'Groceries', in: 'second' },
      { part: 'body', line: 'milk', in: 'both' },
    ])
  })

  it('has no Title line for a side whose Title is cleared', () => {
    expect(compareNotes(note('Shopping', 'milk'), note(null, 'milk'))).toEqual([
      { part: 'title', line: 'Shopping', in: 'first' },
      { part: 'body', line: 'milk', in: 'both' },
    ])
    expect(compareNotes(note(null, 'milk'), note('Shopping', 'milk'))).toEqual([
      { part: 'title', line: 'Shopping', in: 'second' },
      { part: 'body', line: 'milk', in: 'both' },
    ])
    expect(compareNotes(note(null, 'milk'), note(null, 'milk'))).toEqual([{ part: 'body', line: 'milk', in: 'both' }])
  })

  it('marks every line of the other side when one body is empty', () => {
    expect(compareNotes(note('Shopping'), note('Shopping', 'milk', 'eggs'))).toEqual([
      { part: 'title', line: 'Shopping', in: 'both' },
      { part: 'body', line: 'milk', in: 'second' },
      { part: 'body', line: 'eggs', in: 'second' },
    ])
    expect(compareNotes(note('Shopping', 'milk', 'eggs'), note('Shopping'))).toEqual([
      { part: 'title', line: 'Shopping', in: 'both' },
      { part: 'body', line: 'milk', in: 'first' },
      { part: 'body', line: 'eggs', in: 'first' },
    ])
    expect(compareNotes(note('Shopping'), note('Shopping'))).toEqual([{ part: 'title', line: 'Shopping', in: 'both' }])
  })

  it('counts an empty line as a line', () => {
    expect(compareNotes(note(null, 'milk'), note(null, 'milk', ''))).toEqual([
      { part: 'body', line: 'milk', in: 'both' },
      { part: 'body', line: '', in: 'second' },
    ])
  })
})
