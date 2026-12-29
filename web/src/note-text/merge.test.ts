import { describe, expect, it } from 'vitest'
import type { NoteText } from '@fridge-notes/shared'
import { mergeNote } from './merge'

const note = (title: string | null, ...lines: string[]): NoteText => ({ title, body: lines.join('\n') })

describe('mergeNote', () => {
  it('gives back the base when neither side changed it', () => {
    const base = note('Shopping', '- [ ] milk', '- [x] bread')
    const merge = mergeNote(base, base, base)
    expect(merge.clashes).toEqual([])
    expect(merge.settle([])).toEqual(base)
  })

  it('gives back my text when only I changed it', () => {
    const base = note('Shopping', '- [ ] milk', '- [x] bread')
    const mine = note('Groceries', '- [x] milk', 'eggs')
    const merge = mergeNote(base, mine, base)
    expect(merge.clashes).toEqual([])
    expect(merge.settle([])).toEqual(mine)
  })

  it('gives back their text when only they changed it', () => {
    const base = note(null, '- [ ] milk', '- [x] bread')
    const theirs = note('Shopping', '- [ ] milk')
    const merge = mergeNote(base, base, theirs)
    expect(merge.clashes).toEqual([])
    expect(merge.settle([])).toEqual(theirs)
  })

  it('takes each side’s changes to different lines, even next to each other', () => {
    const base = note('Shopping', 'milk', 'bread', 'eggs', 'jam')
    const mine = note('Shopping', 'oat milk', 'bread', 'eggs')
    const theirs = note('Shopping', 'milk', 'sourdough', 'eggs', 'jam', 'tea')
    const merge = mergeNote(base, mine, theirs)
    expect(merge.clashes).toEqual([])
    expect(merge.settle([])).toEqual(note('Shopping', 'oat milk', 'sourdough', 'eggs', 'tea'))
  })

  it('takes my Title and their body when that’s all each changed', () => {
    const base = note('Shopping', 'milk')
    const merge = mergeNote(base, note('Groceries', 'milk'), note('Shopping', 'milk', 'bread'))
    expect(merge.settle([])).toEqual(note('Groceries', 'milk', 'bread'))
  })

  describe('keeps all the lines both sides added in the same place, theirs first', () => {
    it('at the end, as when two people add to a shopping list', () => {
      const base = note('Shopping', '- [ ] milk')
      const merge = mergeNote(base, note('Shopping', '- [ ] milk', '- [ ] eggs'), note('Shopping', '- [ ] milk', '- [ ] tea', '- [ ] jam'))
      expect(merge.clashes).toEqual([])
      expect(merge.settle([])).toEqual(note('Shopping', '- [ ] milk', '- [ ] tea', '- [ ] jam', '- [ ] eggs'))
    })

    it('at the start', () => {
      const merge = mergeNote(note(null, 'milk'), note(null, 'eggs', 'milk'), note(null, 'tea', 'milk'))
      expect(merge.clashes).toEqual([])
      expect(merge.settle([])).toEqual(note(null, 'tea', 'eggs', 'milk'))
    })

    it('in the middle', () => {
      const merge = mergeNote(note(null, 'milk', 'bread'), note(null, 'milk', 'eggs', 'bread'), note(null, 'milk', 'tea', 'bread'))
      expect(merge.clashes).toEqual([])
      expect(merge.settle([])).toEqual(note(null, 'milk', 'tea', 'eggs', 'bread'))
    })

    it('in an empty body', () => {
      const merge = mergeNote(note(null), note(null, 'eggs'), note(null, 'tea'))
      expect(merge.clashes).toEqual([])
      expect(merge.settle([])).toEqual(note(null, 'tea', 'eggs'))
    })
  })

  it('takes a change both sides made the same way once, with no Clash', () => {
    const base = note('Shopping', '- [ ] milk', 'bread')
    const both = note('Groceries', '- [x] milk', 'bread', 'eggs')
    const merge = mergeNote(base, both, both)
    expect(merge.clashes).toEqual([])
    expect(merge.settle([])).toEqual(both)
  })

  it('treats checklist lines and Attachment tokens as lines like any other', () => {
    const base = note('Shopping', '- [ ] milk', '[[attachment:3]]', 'bread [[attachment:4]]', '- [ ] eggs')
    const mine = note('Shopping', '- [x] milk', '[[attachment:3]]', 'bread [[attachment:4]]', '- [ ] eggs')
    const theirs = note('Shopping', '- [ ] milk', 'bread [[attachment:4]]', '- [x] eggs', '[[attachment:7]]')
    const merge = mergeNote(base, mine, theirs)
    expect(merge.clashes).toEqual([])
    expect(merge.settle([])).toEqual(note('Shopping', '- [x] milk', 'bread [[attachment:4]]', '- [x] eggs', '[[attachment:7]]'))
  })

  describe('a Clash in the body', () => {
    const base = note('Shopping', '- [ ] milk', 'bread', 'eggs')
    const mine = note('Shopping', '- [x] milk', 'sourdough', 'eggs')
    const theirs = note('Shopping', '- [x] milk', 'rye bread', 'eggs')

    it('is both sides changing the same line differently', () => {
      expect(mergeNote(base, mine, theirs).clashes).toEqual([{ part: 'body', mine: ['sourdough'], theirs: ['rye bread'] }])
    })

    it('settles as Mine, Theirs or Both, with their line first', () => {
      const merge = mergeNote(base, mine, theirs)
      expect(merge.settle(['mine'])).toEqual(note('Shopping', '- [x] milk', 'sourdough', 'eggs'))
      expect(merge.settle(['theirs'])).toEqual(note('Shopping', '- [x] milk', 'rye bread', 'eggs'))
      expect(merge.settle(['both'])).toEqual(note('Shopping', '- [x] milk', 'rye bread', 'sourdough', 'eggs'))
    })

    it('is me changing a line they deleted', () => {
      const merge = mergeNote(base, mine, note('Shopping', '- [ ] milk', 'eggs'))
      expect(merge.clashes).toEqual([{ part: 'body', mine: ['sourdough'], theirs: [] }])
      expect(merge.settle(['mine'])).toEqual(note('Shopping', '- [x] milk', 'sourdough', 'eggs'))
      expect(merge.settle(['theirs'])).toEqual(note('Shopping', '- [x] milk', 'eggs'))
      expect(merge.settle(['both'])).toEqual(note('Shopping', '- [x] milk', 'sourdough', 'eggs'))
    })

    it('is them changing a line I deleted', () => {
      const merge = mergeNote(base, note('Shopping', '- [ ] milk', 'eggs'), theirs)
      expect(merge.clashes).toEqual([{ part: 'body', mine: [], theirs: ['rye bread'] }])
      expect(merge.settle(['mine'])).toEqual(note('Shopping', '- [x] milk', 'eggs'))
    })

    it('settles each of several Clashes its own way, or all one way', () => {
      const merge = mergeNote(
        note(null, 'a', 'b', 'c', 'd'),
        note(null, 'a1', 'b', 'c1', 'd'),
        note(null, 'a2', 'b', 'c2', 'd'),
      )
      expect(merge.clashes).toHaveLength(2)
      expect(merge.settle(['theirs', 'mine'])).toEqual(note(null, 'a2', 'b', 'c1', 'd'))
      expect(merge.settle('both')).toEqual(note(null, 'a2', 'a1', 'b', 'c2', 'c1', 'd'))
    })
  })

  describe('a Clash in the Title', () => {
    it('is both sides changing the Title differently', () => {
      const merge = mergeNote(note('Shopping', 'milk'), note('Groceries', 'milk'), note('Weekly shop', 'milk', 'tea'))
      expect(merge.clashes).toEqual([{ part: 'title', mine: 'Groceries', theirs: 'Weekly shop' }])
      expect(merge.settle(['mine'])).toEqual(note('Groceries', 'milk', 'tea'))
      expect(merge.settle(['theirs'])).toEqual(note('Weekly shop', 'milk', 'tea'))
      expect(merge.settle(['both'])).toEqual(note('Weekly shop', 'Groceries', 'milk', 'tea'))
    })

    it('is me changing the Title they cleared', () => {
      const merge = mergeNote(note('Shopping', 'milk'), note('Groceries', 'milk'), note(null, 'milk'))
      expect(merge.clashes).toEqual([{ part: 'title', mine: 'Groceries', theirs: null }])
      expect(merge.settle(['mine'])).toEqual(note('Groceries', 'milk'))
      expect(merge.settle(['theirs'])).toEqual(note(null, 'milk'))
      expect(merge.settle(['both'])).toEqual(note(null, 'Groceries', 'milk'))
    })

    it('is them changing the Title I cleared', () => {
      const merge = mergeNote(note('Shopping', 'milk'), note(null, 'milk'), note('Weekly shop', 'milk'))
      expect(merge.clashes).toEqual([{ part: 'title', mine: null, theirs: 'Weekly shop' }])
      expect(merge.settle(['both'])).toEqual(note('Weekly shop', 'milk'))
    })

    it('comes before the body’s Clashes, and Both puts my Title above the settled body', () => {
      const merge = mergeNote(note('Shopping', 'milk'), note('Groceries', 'oat milk'), note('Weekly shop', 'soy milk'))
      expect(merge.clashes).toEqual([
        { part: 'title', mine: 'Groceries', theirs: 'Weekly shop' },
        { part: 'body', mine: ['oat milk'], theirs: ['soy milk'] },
      ])
      expect(merge.settle(['both', 'mine'])).toEqual(note('Weekly shop', 'Groceries', 'oat milk'))
      expect(merge.settle('both')).toEqual(note('Weekly shop', 'Groceries', 'soy milk', 'oat milk'))
    })

    it('Both puts my Title in as the whole body when the body is empty', () => {
      const merge = mergeNote(note('Shopping'), note('Groceries'), note('Weekly shop'))
      expect(merge.settle('both')).toEqual(note('Weekly shop', 'Groceries'))
    })
  })
})
