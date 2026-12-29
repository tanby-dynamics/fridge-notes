// The editor: one TipTap document with schema `title block+`, where blocks are
// paragraphs holding text and inline Files, and Images. It speaks NoteText; the conversion
// module does the translating.
import { Document } from '@tiptap/extension-document'
import { Text } from '@tiptap/extension-text'
import { Placeholder, UndoRedo } from '@tiptap/extensions'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { Selection } from '@tiptap/pm/state'
import { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { createPortal } from 'react-dom'
import type { Attachment, NoteText } from '@fridge-notes/shared'
import { KINDS, kindOfNode } from '../attachment-kinds'
import { documentToText, textToDocument, TITLE_NODE } from '../note-text/convert'
import { EnterOnly } from './enter'
import { AttachmentsContext } from './attachments-context'
import { FileNode } from './files'
import { Headings } from './headings'
import { InsertMenu } from './InsertMenu'
import { useImageStrip } from './ImageStrip'
import { ImageNode, ImageViewContext } from './images'
import { LinkPill } from './LinkPill'
import { Links } from './links'
import { ListParagraph } from './lists'
import { PasteFlattening } from './paste'
import { showMerge } from './show-merge'
import { Title } from './title'
import { UploadPasteAndDrop } from './upload-paste-drop'
import { insertUploads, UploadNode, type UploadTarget } from './uploads'

export interface NoteEditorProps {
  /** The Note's id, which uploads wait for while the new Note is still being made (PendingNote's id). */
  noteId: Promise<number>
  initial: NoteText
  /** The Note's complete Attachments, which its tokens refer to. */
  attachments: readonly Attachment[]
  /** Shown in place of an empty Title: the Note's creation-date label. */
  untitledLabel: string
  onChange: (text: NoteText) => void
  /** Puts the cursor in the Title as soon as the editor mounts (for a new Note). */
  autofocus?: boolean
  /** Where the Link pill shows: the slot under the top bar. Without one there's no pill. */
  linkPillSlot?: HTMLElement | null
  /** Where the Insert menu shows: its slot in the top bar. Without one there's no menu. */
  insertMenuSlot?: HTMLElement | null
  /** What the Note's view does with the editor beyond typing. */
  ref?: Ref<NoteEditorHandle>
  /** Typing waits: the editor can't be changed, such as while a Clash is being settled. */
  paused?: boolean
}

export interface NoteEditorHandle {
  /**
   * Shows a merge (show-merge.ts) in place of the text there, keeping the
   * cursor on its line: `lineOfMine` maps each line now in the editor to its
   * line in `text`. `attachments` are the server copy's, which the merged
   * text's tokens may refer to.
   */
  showMerge(text: NoteText, lineOfMine: (line: number) => number, attachments: readonly Attachment[]): void
}

export function NoteEditor({
  noteId,
  initial,
  attachments: loaded,
  untitledLabel,
  onChange,
  autofocus = false,
  linkPillSlot,
  insertMenuSlot,
  ref,
  paused = false,
}: NoteEditorProps) {
  // The Note's Attachments, including those uploaded since it loaded. The
  // ref lets the editor's plugins, made once, see the latest list.
  const [attachments, setAttachments] = useState<readonly Attachment[]>(loaded)
  const latest = useRef(attachments)
  const target = useRef<UploadTarget>({
    noteId,
    onUploaded: (a) => {
      latest.current = [...latest.current, a]
      setAttachments(latest.current)
    },
  })

  const editor = useEditor({
    extensions: [
      Document.extend({ content: 'title block+' }),
      Title,
      ListParagraph,
      Headings,
      Text,
      Links,
      UndoRedo,
      EnterOnly,
      ImageNode,
      FileNode,
      UploadNode,
      // Ahead of paste flattening: a paste carrying files uploads them.
      UploadPasteAndDrop.configure({ target: () => target.current }),
      PasteFlattening.configure({ attachments: () => latest.current }),
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === TITLE_NODE ? untitledLabel : ''),
        showOnlyCurrent: false,
        includeChildren: false,
      }),
    ],
    content: textToDocument(initial, loaded),
    immediatelyRender: true,
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note', class: 'note-editor note-text' },
    },
    onUpdate: ({ editor }) => onChange(documentToText(editor.getJSON())),
  })

  useImperativeHandle(
    ref,
    () => ({
      showMerge(text, lineOfMine, theirs) {
        // Attachments uploaded on the other Device come with their copy.
        const known = new Set(latest.current.map((a) => a.id))
        const added = theirs.filter((a) => !known.has(a.id))
        if (added.length) {
          latest.current = [...latest.current, ...added]
          setAttachments(latest.current)
        }
        showMerge(editor, text, latest.current, lineOfMine)
      },
    }),
    [editor],
  )

  // Without an update: nothing was typed, so there's nothing to save.
  useLayoutEffect(() => {
    editor.setEditable(!paused, false)
    if (paused) editor.view.dom.setAttribute('aria-readonly', 'true')
    else editor.view.dom.removeAttribute('aria-readonly')
  }, [editor, paused])

  useLayoutEffect(() => {
    if (!autofocus) return
    // Focus now, in the same task as the tap on New note. TipTap's focus command
    // waits for the next animation frame, and keys typed before then would go
    // to the button instead. The document starts with the Title.
    editor.view.dispatch(editor.state.tr.setSelection(Selection.atStart(editor.state.doc)))
    editor.view.focus()
  }, [autofocus, editor])

  // The Link the cursor is in, if any.
  const href = useEditorState({
    editor,
    selector: ({ editor }) => (editor.isActive('link') ? String(editor.getAttributes('link').href ?? '') || null : null),
  })

  const byId = useMemo(() => new Map(attachments.map((a) => [a.id, a])), [attachments])

  // The full-screen View: every viewable Attachment (Image) in the document, in order, opened at the tapped one.
  const { open: openStrip, strip } = useImageStrip()
  const view = (id: number) => {
    const shown: Attachment[] = []
    editor.state.doc.descendants((node) => {
      const kind = kindOfNode(node.type.name)
      const attachment = kind && KINDS[kind].viewable ? byId.get(Number(node.attrs.attachmentId)) : undefined
      if (attachment) shown.push(attachment)
    })
    openStrip(shown, Math.max(0, shown.findIndex((a) => a.id === id)))
  }

  return (
    <AttachmentsContext.Provider value={byId}>
      <ImageViewContext.Provider value={view}>
        {href && linkPillSlot && createPortal(<LinkPill href={href} />, linkPillSlot)}
        <EditorContent editor={editor} />
        {insertMenuSlot &&
          createPortal(
            <InsertMenu onPick={(files, kind) => insertUploads(editor, files, target.current, kind)} />,
            insertMenuSlot,
          )}
        {strip}
      </ImageViewContext.Provider>
    </AttachmentsContext.Provider>
  )
}
