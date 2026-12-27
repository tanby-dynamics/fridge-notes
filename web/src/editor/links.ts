// Links in the editor. A Link is a Link mark over a URL in a paragraph, and the
// marks always match what the shared linkify rule finds in the text: as you
// type, as you paste, and when a Note loads (convert.ts marks them there).
// Links aren't stored, so the marks are only ever a view of the text.
import { findLinks } from '@fridge-notes/shared'
import { Link } from '@tiptap/extension-link'
import type { Node as PMNode, MarkType } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'

/** Stands in for an inline atom (an inline File), so text offsets are document offsets. */
const LEAF = '\ufffc'

interface Range {
  href: string
  start: number
  end: number
}

/** The Link marks in a textblock, as offsets into its content. */
function markedRanges(block: PMNode, type: MarkType): Range[] {
  const ranges: Range[] = []
  block.forEach((child, offset) => {
    const mark = type.isInSet(child.marks)
    if (!mark) return
    const href = String(mark.attrs.href)
    const last = ranges[ranges.length - 1]
    if (last && last.end === offset && last.href === href) last.end = offset + child.nodeSize
    else ranges.push({ href, start: offset, end: offset + child.nodeSize })
  })
  return ranges
}

const sameRanges = (a: Range[], b: Range[]) =>
  a.length === b.length && a.every((r, i) => r.href === b[i]!.href && r.start === b[i]!.start && r.end === b[i]!.end)

/** Makes the Link marks in every paragraph match the Links in its text. */
function relinkify(tr: Transaction, type: MarkType) {
  tr.doc.descendants((block, pos) => {
    if (!block.isTextblock) return true
    if (!block.type.allowsMarkType(type)) return false
    const wanted = findLinks(block.textBetween(0, block.content.size, undefined, LEAF))
    if (sameRanges(markedRanges(block, type), wanted)) return false
    const from = pos + 1
    tr.removeMark(from, from + block.content.size, type)
    for (const { href, start, end } of wanted) tr.addMark(from + start, from + end, type.create({ href }))
    return false
  })
}

const linkifyKey = new PluginKey<boolean>('linkify')

/**
 * Keeps the Link marks in step with the text. Changes made while an input
 * method is composing (most typing on Android) are left alone until the
 * composition ends, so the marks never disturb the word being composed.
 */
function linkifyPlugin(type: MarkType) {
  return new Plugin<boolean>({
    key: linkifyKey,
    state: {
      init: () => false,
      apply: (tr, dirty) => (tr.getMeta(linkifyKey) === 'clean' ? false : dirty || tr.docChanged),
    },
    appendTransaction(trs, _old, state) {
      if (!linkifyKey.getState(state)) return null
      if (trs.some((tr) => tr.getMeta('composition') !== undefined)) return null
      const tr = state.tr
      relinkify(tr, type)
      return tr.setMeta(linkifyKey, 'clean')
    },
    view: () => ({
      update(view) {
        // The composition has ended: catch up on the changes it made.
        if (!view.composing && linkifyKey.getState(view.state)) view.dispatch(view.state.tr)
      },
    }),
  })
}

/**
 * Ctrl-click (Cmd-click on a Mac) opens a Link in a new tab, as it would
 * anywhere else; a plain click still just places the cursor.
 */
const modClickPlugin = () =>
  new Plugin({
    props: {
      handleDOMEvents: {
        click(view, event) {
          if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return false
          const link = (event.target as Element | null)?.closest?.('a[href]')
          if (!link || !view.dom.contains(link)) return false
          event.preventDefault()
          window.open(link.getAttribute('href')!, '_blank', 'noopener,noreferrer')
          return true
        },
      },
    },
  })

export const Links = Link.extend({
  // Typing just after a Link doesn't extend it; the rule decides where it ends.
  inclusive: () => false,
  // The linkify plugin finds every Link, pasted ones included.
  addPasteRules: () => [],
  addProseMirrorPlugins() {
    return [...(this.parent?.() ?? []), linkifyPlugin(this.type), modClickPlugin()]
  },
}).configure({
  autolink: false,
  linkOnPaste: false,
  // Tapping a Link while editing places the cursor; the Link pill opens it,
  // and so does Ctrl-click (modClickPlugin).
  openOnClick: false,
  defaultProtocol: 'https',
})
