import { describe, expect, test } from 'vitest'
import { extractLinks, findLinks, noteLinks } from './links.js'

describe('extractLinks', () => {
  test('returns Links in text order with duplicates removed', () => {
    const text = [
      'Recipe: https://example.org/recipe',
      'Manual at https://example.com/manual.pdf and again https://example.org/recipe',
      'https://example.com/manual.pdf',
    ].join('\n')

    expect(extractLinks(text)).toEqual(['https://example.org/recipe', 'https://example.com/manual.pdf'])
  })

  test.each([
    ['at the start of a line', 'https://a.example.com/x is the one', ['https://a.example.com/x']],
    ['at the end of a line', 'the one is https://a.example.com/x', ['https://a.example.com/x']],
    ['on a later line', 'first\nhttps://a.example.com/x\nlast', ['https://a.example.com/x']],
    ['before a full stop', 'See https://a.example.com/x.', ['https://a.example.com/x']],
    ['before a comma', 'https://a.example.com/x, then more', ['https://a.example.com/x']],
    ['before a question mark', 'Did you see https://a.example.com/x?', ['https://a.example.com/x']],
    ['before an exclamation mark', 'Look: https://a.example.com/x!', ['https://a.example.com/x']],
    ['in brackets', '(https://a.example.com/x)', ['https://a.example.com/x']],
    ['in quotes', '"https://a.example.com/x"', ['https://a.example.com/x']],
    ['after a colon', 'Wi-Fi help:https://a.example.com/x', ['https://a.example.com/x']],
    ['with a query and fragment', 'https://a.example.com/x?q=1&r=2#top.', ['https://a.example.com/x?q=1&r=2#top']],
    ['with brackets in its path', 'https://en.wikipedia.org/wiki/Fridge_(appliance).', ['https://en.wikipedia.org/wiki/Fridge_(appliance)']],
    ['over plain http', 'http://192.168.1.10:8080/admin', ['http://192.168.1.10:8080/admin']],
    ['starting www.', 'www.example.com/manual', ['https://www.example.com/manual']],
  ])('finds a Link %s', (_, text, links) => {
    expect(extractLinks(text)).toEqual(links)
  })

  test.each([
    ['plain words', 'milk eggs bread and some cheese'],
    ['words with full stops', 'Done. Next. e.g. i.e. etc.'],
    ['filenames', 'boiler-manual.pdf readme.md video.mov archive.zip index.html'],
    ['bare domains', 'example.com and fridge.notes'],
    ['email addresses', 'ask bob@example.com'],
    ['times and numbers', 'at 10:30 on 23.12.2026, version 1.2.3'],
    ['non-web schemes', 'javascript:alert(1) mailto:bob@example.com ftp://files.example.com'],
    ['an Attachment token', '[[attachment:42]]'],
    ['an empty text', ''],
  ])('finds no Link in %s', (_, text) => {
    expect(extractLinks(text)).toEqual([])
  })
})

describe('findLinks', () => {
  test('gives each Link its href and position in the text', () => {
    const text = 'see www.example.com and https://example.org/a.'
    expect(findLinks(text)).toEqual([
      { href: 'https://www.example.com', start: 4, end: 19 },
      { href: 'https://example.org/a', start: 24, end: 45 },
    ])
  })
})

describe('noteLinks', () => {
  const own = (id: number) => id === 7

  test("doesn't run a Link into the Note's own Attachment token next to it", () => {
    const body = 'See https://example.org/a[[attachment:7]] and https://example.org/a again'
    expect(noteLinks(body, own)).toEqual(['https://example.org/a'])
  })

  test('lists Links in text order with duplicates removed', () => {
    const body = ['[[attachment:7]]', 'https://b.example.com and https://a.example.com', 'https://b.example.com'].join('\n')
    expect(noteLinks(body, own)).toEqual(['https://b.example.com', 'https://a.example.com'])
  })
})