// The note-text seam: pure, table-driven tests of the conversion between the
// stored text and the editor document.
import { describe, expect, it } from 'vitest'
import { documentToText, textToDocument, type NoteText } from './convert'

const title = (text?: string) => (text ? { type: 'title', content: [{ type: 'text', text }] } : { type: 'title' })
const p = (text?: string) => (text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' })
const doc = (...content: object[]) => ({ type: 'doc', content })
const link = (href: string) => ({ type: 'link', attrs: { href } })

const cases: Array<{ name: string; text: NoteText; document: object }> = [
  {
    name: 'a Title and one paragraph',
    text: { title: 'Shopping', body: 'milk' },
    document: doc(title('Shopping'), p('milk')),
  },
  {
    name: 'a Title and several paragraphs',
    text: { title: 'Shopping', body: 'milk\neggs\nbread' },
    document: doc(title('Shopping'), p('milk'), p('eggs'), p('bread')),
  },
  {
    name: 'blank lines between paragraphs',
    text: { title: 'Wi-Fi', body: 'network: home\n\npassword: hunter2\n' },
    document: doc(title('Wi-Fi'), p('network: home'), p(), p('password: hunter2'), p()),
  },
  {
    name: 'an empty Title',
    text: { title: null, body: 'no title here' },
    document: doc(title(), p('no title here')),
  },
  {
    name: 'an empty Note',
    text: { title: null, body: '' },
    document: doc(title(), p()),
  },
  {
    name: 'text that only looks like markup',
    text: { title: '<b>not bold</b>', body: '  leading spaces & <i>tags</i>' },
    document: doc(title('<b>not bold</b>'), p('  leading spaces & <i>tags</i>')),
  },
  {
    name: 'a URL, as a Link',
    text: { title: null, body: 'Manual: https://example.com/boiler.' },
    document: doc(title(), {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Manual: ' },
        { type: 'text', text: 'https://example.com/boiler', marks: [link('https://example.com/boiler')] },
        { type: 'text', text: '.' },
      ],
    }),
  },
  {
    name: 'a whole line that is a www. address, as a Link to https',
    text: { title: null, body: 'www.example.org' },
    document: doc(title(), {
      type: 'paragraph',
      content: [{ type: 'text', text: 'www.example.org', marks: [link('https://www.example.org')] }],
    }),
  },
  {
    name: 'a URL in the Title, which is never a Link',
    text: { title: 'https://example.com', body: '' },
    document: doc(title('https://example.com'), p()),
  },
]

describe('textToDocument', () => {
  it.each(cases)('converts $name', ({ text, document }) => {
    expect(textToDocument(text)).toEqual(document)
  })
})

describe('documentToText', () => {
  it.each(cases)('converts $name', ({ text, document }) => {
    expect(documentToText(document)).toEqual(text)
  })

  it.each([
    ['empty', doc(title(), p('x'))],
    ['only spaces', doc(title('   '), p('x'))],
  ])('stores a Title that is %s as null', (_, document) => {
    expect(documentToText(document).title).toBeNull()
  })

  it('trims the Title', () => {
    expect(documentToText(doc(title('  Shopping '), p('x'))).title).toBe('Shopping')
  })

  it('joins text split across several text nodes', () => {
    const split = doc(title(), {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'see ' },
        { type: 'text', text: 'https://example.org', marks: [{ type: 'link' }] },
      ],
    })
    expect(documentToText(split).body).toBe('see https://example.org')
  })
})

describe('round trip from text to document and back', () => {
  it.each(cases)('gives the same text for $name', ({ text }) => {
    expect(documentToText(textToDocument(text))).toEqual(text)
  })
})
