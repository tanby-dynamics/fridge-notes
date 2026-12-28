// The note-text seam: pure, table-driven tests of the conversion between the
// stored text and the editor document.
import { describe, expect, it } from 'vitest'
import type { NoteText } from '@fridge-notes/shared'
import { documentToText, textToDocument } from './convert'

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
    name: 'list items, their markers as paragraph attributes',
    text: { title: 'Shopping', body: 'need:\n- milk\n- \n1. boil water\n10. add tea\n-not a list' },
    document: doc(
      title('Shopping'),
      p('need:'),
      { ...p('milk'), attrs: { listMarker: '- ' } },
      { ...p(), attrs: { listMarker: '- ' } },
      { ...p('boil water'), attrs: { listMarker: '1. ' } },
      { ...p('add tea'), attrs: { listMarker: '10. ' } },
      p('-not a list'),
    ),
  },
  {
    name: 'checkboxes, ticked and not, exactly as they were written',
    text: { title: 'Shopping', body: '- [ ] milk\n- [x] eggs\n- [X] bread\n- [ ] ' },
    document: doc(
      title('Shopping'),
      { ...p('milk'), attrs: { listMarker: '- [ ] ' } },
      { ...p('eggs'), attrs: { listMarker: '- [x] ' } },
      { ...p('bread'), attrs: { listMarker: '- [X] ' } },
      { ...p(), attrs: { listMarker: '- [ ] ' } },
    ),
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

describe('File tokens', () => {
  const file = (attachmentId: number) => ({ type: 'file', attrs: { attachmentId } })
  const attachments = [
    { id: 7, kind: 'file' as const },
    { id: 8, kind: 'file' as const },
  ]
  const tokenCases: Array<{ name: string; text: NoteText; document: object }> = [
    {
      name: 'a File token in the middle of a line, as an inline File',
      text: { title: 'Boiler', body: 'manual [[attachment:7]] page 4' },
      document: doc(title('Boiler'), {
        type: 'paragraph',
        content: [{ type: 'text', text: 'manual ' }, file(7), { type: 'text', text: ' page 4' }],
      }),
    },
    {
      name: 'File tokens at the ends of lines and side by side',
      text: { title: null, body: '[[attachment:7]][[attachment:8]]\nsee [[attachment:8]]' },
      document: doc(title(), { type: 'paragraph', content: [file(7), file(8)] }, {
        type: 'paragraph',
        content: [{ type: 'text', text: 'see ' }, file(8)],
      }),
    },
    {
      name: 'a URL right up against a File token, which stays out of the Link',
      text: { title: null, body: 'https://example.com/x[[attachment:7]]' },
      document: doc(title(), {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'https://example.com/x', marks: [link('https://example.com/x')] },
          file(7),
        ],
      }),
    },
    {
      name: 'a token for another Note’s Attachment, as literal text',
      text: { title: null, body: 'not ours: [[attachment:99]]' },
      document: doc(title(), p('not ours: [[attachment:99]]')),
    },
    {
      name: 'something token-like that isn’t a token, as literal text',
      text: { title: null, body: '[[attachment:x]] [[attachment:]] [attachment:7]' },
      document: doc(title(), p('[[attachment:x]] [[attachment:]] [attachment:7]')),
    },
  ]

  it.each(tokenCases)('converts $name', ({ text, document }) => {
    expect(textToDocument(text, attachments)).toEqual(document)
    expect(documentToText(document)).toEqual(text)
    expect(documentToText(textToDocument(text, attachments))).toEqual(text)
  })

  it('leaves every token as literal text when the Note has no Attachments', () => {
    expect(textToDocument({ title: null, body: 'a [[attachment:7]]' })).toEqual(doc(title(), p('a [[attachment:7]]')))
  })

  it('leaves out an upload still in progress', () => {
    const uploading = { type: 'attachmentUpload', attrs: { uploadId: 'u1' } }
    expect(documentToText(doc(title(), { type: 'paragraph', content: [{ type: 'text', text: 'a ' }, uploading] }))).toEqual({
      title: null,
      body: 'a ',
    })
  })
})

describe('Image tokens', () => {
  const image = (attachmentId: number) => ({ type: 'image', attrs: { attachmentId } })
  const file = (attachmentId: number) => ({ type: 'file', attrs: { attachmentId } })
  const attachments = [
    { id: 3, kind: 'image' as const },
    { id: 4, kind: 'image' as const },
    { id: 7, kind: 'file' as const },
  ]
  const tokenCases: Array<{ name: string; text: NoteText; document: object }> = [
    {
      name: 'an Image token on its own line, as an Image block',
      text: { title: 'Boiler', body: '[[attachment:3]]' },
      document: doc(title('Boiler'), image(3)),
    },
    {
      name: 'Images between paragraphs and next to a line with a File',
      text: {
        title: null,
        body: 'settings:\n[[attachment:3]]\n[[attachment:4]]\nmanual [[attachment:7]] page 4\n[[attachment:3]]\n',
      },
      document: doc(
        title(),
        p('settings:'),
        image(3),
        image(4),
        { type: 'paragraph', content: [{ type: 'text', text: 'manual ' }, file(7), { type: 'text', text: ' page 4' }] },
        image(3),
        p(),
      ),
    },
    {
      name: 'a token for an Image of another Note, as literal text',
      text: { title: null, body: '[[attachment:99]]' },
      document: doc(title(), p('[[attachment:99]]')),
    },
  ]

  it.each(tokenCases)('converts $name', ({ text, document }) => {
    expect(textToDocument(text, attachments)).toEqual(document)
    expect(documentToText(document)).toEqual(text)
    expect(documentToText(textToDocument(text, attachments))).toEqual(text)
  })

  it('puts an Image token found inside a line on a line of its own, keeping the text either side', () => {
    const document = textToDocument({ title: null, body: 'before [[attachment:3]] after' }, attachments)

    expect(document).toEqual(doc(title(), p('before '), image(3), p(' after')))
    expect(documentToText(document).body).toBe('before \n[[attachment:3]]\n after')
  })

  it('keeps a list marker that an Image token follows as text', () => {
    const document = textToDocument({ title: null, body: '- [[attachment:3]]' }, attachments)

    expect(document).toEqual(doc(title(), p('- '), image(3)))
  })
})