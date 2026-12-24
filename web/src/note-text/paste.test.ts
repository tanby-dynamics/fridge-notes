// @vitest-environment happy-dom
// The note-text seam for pastes: pasted HTML flattens to the stored body
// format, plain paragraphs (one per line) where every URL is visible text.
import { describe, expect, it } from 'vitest'
import { pastedFileKind, pastedHtmlToText } from './paste'

const flattens = (cases: Array<[name: string, html: string, text: string]>) =>
  it.each(cases)('%s', (_, html, text) => {
    expect(pastedHtmlToText(html)).toBe(text)
  })

describe('formatting', () => {
  flattens([
    ['keeps plain paragraphs', '<p>milk</p><p>eggs</p>', 'milk\neggs'],
    [
      'drops bold, italics, underline, colour and code',
      '<p><b>Bold</b>, <i>italic</i>, <u>underlined</u>, <span style="color:red;font-size:30px">big red</span> and <code>code</code></p>',
      'Bold, italic, underlined, big red and code',
    ],
    ['makes headings plain paragraphs', '<h1>Shopping</h1><h3>Fruit</h3><p>apples</p>', 'Shopping\nFruit\napples'],
    ['makes quotes plain paragraphs', '<p>She said</p><blockquote><p>a quote</p></blockquote>', 'She said\na quote'],
  ])
})

describe('labelled links', () => {
  flattens([
    [
      'show a label with its URL after it',
      '<p>Try <a href="https://example.org/recipe">the recipe</a> tonight</p>',
      'Try the recipe (https://example.org/recipe) tonight',
    ],
    [
      'keep only the URL when the label is the URL',
      '<p>See <a href="https://example.org/recipe">https://example.org/recipe</a></p>',
      'See https://example.org/recipe',
    ],
    [
      'keep only the URL when the label is the URL without its scheme',
      '<p>See <a href="https://example.org/recipe">example.org/recipe</a></p>',
      'See https://example.org/recipe',
    ],
    [
      'keep only the label when the href is javascript:',
      '<p><a href="javascript:alert(1)">Click me</a></p>',
      'Click me',
    ],
    ['keep only the label when the href is relative', '<p><a href="/about">About us</a></p>', 'About us'],
    ['keep only the label when the href is an anchor', '<p><a href="#top">Back to top</a></p>', 'Back to top'],
    ['keep only the label when the href is mailto:', '<p><a href="mailto:a@example.org">Email me</a></p>', 'Email me'],
    [
      'flatten a label that is itself formatted',
      '<p><a href="http://example.org/"><b>Bold</b> <i>label</i></a></p>',
      'Bold label (http://example.org/)',
    ],
  ])
})

describe('tables', () => {
  flattens([
    ['make one paragraph per row, cells joined by " | "', '<table><tr><td>cell 1</td><td>cell 2</td></tr></table>', 'cell 1 | cell 2'],
    [
      'give header rows no special treatment',
      '<table><thead><tr><th>Day</th><th>Bin</th></tr></thead><tbody><tr><td>Mon</td><td>green</td></tr><tr><td>Thu</td><td>red</td></tr></tbody></table>',
      'Day | Bin\nMon | green\nThu | red',
    ],
    [
      'flatten what is in a cell to one line',
      '<table><tr><td><p><b>Pin</b></p><p>1234</p></td><td><a href="https://example.org/wifi">Wi-Fi</a></td></tr></table>',
      'Pin 1234 | Wi-Fi (https://example.org/wifi)',
    ],
    ['keep empty cells in their place', '<table><tr><td>a</td><td></td><td>c</td></tr></table>', 'a |  | c'],
    ['separate a table from the paragraph around it', '<p>before</p><table><tr><td>x</td></tr></table><p>after</p>', 'before\nx\nafter'],
  ])
})

describe('lists', () => {
  flattens([
    ['mark bullet items with "- "', '<ul><li>eggs</li><li>milk</li></ul>', '- eggs\n- milk'],
    ['number numbered items', '<ol><li>preheat</li><li>mix</li><li>bake</li></ol>', '1. preheat\n2. mix\n3. bake'],
    ['number from where a list starts', '<ol start="4"><li>cool</li><li>eat</li></ol>', '4. cool\n5. eat'],
    [
      'indent nested items two spaces per level',
      '<ul><li>fruit<ul><li>apples<ol><li>red</li><li>green</li></ol></li><li>pears</li></ul></li><li>bread</li></ul>',
      '- fruit\n  - apples\n    1. red\n    2. green\n  - pears\n- bread',
    ],
    [
      'flatten formatting and links inside items',
      '<ul><li><p><b>eggs</b> from <a href="https://example.org/farm">the farm</a></p></li></ul>',
      '- eggs from the farm (https://example.org/farm)',
    ],
    ['separate a list from the paragraphs around it', '<p>Buy:</p><ul><li>eggs</li></ul><p>Thanks</p>', 'Buy:\n- eggs\nThanks'],
    [
      'keep the markers of list items copied from a Note',
      '<p>Buy:</p><p data-list-marker="- " class="note-list-item">eggs</p><p data-list-marker="3. " class="note-list-item">milk</p>',
      'Buy:\n- eggs\n3. milk',
    ],
    [
      'drop the marker of an empty list item copied from a Note',
      '<p data-list-marker="- " class="note-list-item"></p><p>after</p>',
      'after',
    ],
  ])
})

describe('remote images', () => {
  flattens([
    ['drop an image silently', '<p>Look:</p><img src="https://example.org/web-image.jpg" alt="an image from a web page"><p>nice</p>', 'Look:\nnice'],
    ['drop an image inside a paragraph', '<p>before <img src="https://example.org/a.png" alt="alt text"> after</p>', 'before after'],
    ['drop an image inside a link, keeping the URL', '<p><a href="https://example.org/big"><img src="https://example.org/a.png"></a></p>', 'https://example.org/big'],
    ['give nothing for a paste of only an image', '<img src="https://example.org/a.png">', ''],
  ])
})

describe('a whole page', () => {
  flattens([
    [
      'flattens every rule at once',
      `<meta charset="utf-8"><style>p { color: red }</style><!--StartFragment-->
<h1>Shopping</h1>
<p><b>Bold</b>, <i>italic</i>, <u>underlined</u>, <span style="color:red;font-size:30px">big red</span>, <code>code</code> and <a href="https://example.org/recipe">a link</a>.</p>
<ul><li>eggs</li><li>milk</li></ul>
<blockquote>a quote</blockquote>
<table><tr><td>cell 1</td><td>cell 2</td></tr></table>
<img src="https://example.org/web-image.jpg" alt="an image from a web page">
<p>Bare URL: https://example.com/pasted</p><!--EndFragment-->`,
      [
        'Shopping',
        'Bold, italic, underlined, big red, code and a link (https://example.org/recipe).',
        '- eggs',
        '- milk',
        'a quote',
        'cell 1 | cell 2',
        'Bare URL: https://example.com/pasted',
      ].join('\n'),
    ],
    ['breaks a paragraph at a line break', '<p>line one<br>line two</p>', 'line one\nline two'],
    ['leaves out empty paragraphs', '<p>a</p><p><br></p><p> </p><p>b</p>', 'a\nb'],
  ])
})

describe('File pills copied from a Note', () => {
  const own = (id: number) => id === 7

  it('paste back as their token when they are the Note’s own', () => {
    expect(pastedHtmlToText('<p>see <span data-file="" data-attachment-id="7"></span> page 4</p>', own)).toBe(
      'see [[attachment:7]] page 4',
    )
  })

  it('are dropped when they belong to another Note', () => {
    expect(pastedHtmlToText('<p>see <span data-file="" data-attachment-id="8"></span> page 4</p>', own)).toBe(
      'see page 4',
    )
  })

  it('are dropped when nothing says which Attachments are the Note’s', () => {
    expect(pastedHtmlToText('<p>a <span data-file="" data-attachment-id="7"></span></p>')).toBe('a')
  })
})
describe('Images copied from a Note', () => {
  const own = (id: number) => id === 3

  it('paste back as their token on a line of its own when they are the Note’s own', () => {
    expect(pastedHtmlToText('<p>before</p><img data-attachment-id="3"><p>after</p>', own)).toBe(
      'before\n[[attachment:3]]\nafter',
    )
  })

  it('are dropped when they belong to another Note', () => {
    expect(pastedHtmlToText('<p>before</p><img data-attachment-id="4"><p>after</p>', own)).toBe('before\nafter')
  })
})

describe('files on the clipboard or dropped', () => {
  it.each(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'IMAGE/PNG'])(
    'upload %s, raster image data such as a screenshot, as an Image',
    (type) => {
      expect(pastedFileKind({ type })).toBe('image')
    },
  )

  it.each(['image/svg+xml', 'image/heic', 'application/pdf', 'text/plain', 'application/zip', ''])(
    'upload anything else (%s) as a File',
    (type) => {
      expect(pastedFileKind({ type })).toBe('file')
    },
  )
})
