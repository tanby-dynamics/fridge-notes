// The editor: one TipTap document with schema `title block+`, where blocks are
// paragraphs holding text and inline Files, and Images. It speaks NoteText; the conversion
// module does the translating.
import { Document } from '@tiptap/extension-document'
import { Paragraph } from '@tiptap/extension-paragraph'
import { Text } from '@tiptap/extension-text'
import { Placeholder, UndoRedo } from '@tiptap/extensions'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { Selection } from '@tiptap/pm/state'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Attachment } from '../api/attachments'
import { documentToText, IMAGE_NODE, textToDocument, type NoteText } from '../note-text/convert'
import { AddButton } from './AddButton'
import { EnterOnly } from './enter'
import { AttachmentsContext, FileNode, FilePasteAndDrop, insertFiles, UploadNode, type UploadTarget } from './files'
import { ImageStrip } from './ImageStrip'
import { ImageNode, ImageViewContext } from './images'
import { LinkPill } from './LinkPill'
import { Links } from './links'
import { PasteFlattening } from './paste'
import { Title } from './title'

export interface NoteEditorProps {
  /** A promise while ✎ New's Note is still being made: uploads wait for it. */
  noteId: number | Promise<number>
  initial: NoteText
  /** The Note's complete Attachments, which its tokens refer to. */
  attachments: readonly Attachment[]
  /** Shown in place of an empty Title: the Note's creation-date label. */
  untitledLabel: string
  onChange: (text: NoteText) => void
  /** Puts the cursor in the Title as soon as the editor mounts (for a new Note). */
  autofocus?: boolean
}

export function NoteEditor({ noteId, initial, attachments: loaded, untitledLabel, onChange, autofocus = false }: NoteEditorProps) {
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
      Paragraph,
      Text,
      Links,
      UndoRedo,
      EnterOnly,
      ImageNode,
      FileNode,
      UploadNode,
      // Ahead of paste flattening: a paste carrying files uploads them.
      FilePasteAndDrop.configure({ target: () => target.current }),
      PasteFlattening.configure({ attachments: () => latest.current }),
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === 'title' ? untitledLabel : ''),
        showOnlyCurrent: false,
        includeChildren: false,
      }),
    ],
    content: textToDocument(initial, loaded),
    immediatelyRender: true,
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note', class: 'note-editor' },
    },
    onUpdate: ({ editor }) => onChange(documentToText(editor.getJSON())),
  })

  useLayoutEffect(() => {
    if (!autofocus) return
    // Focus now, in the same task as the tap on ✎ New. TipTap's focus command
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

  // The full-screen View: every Image in the document, in order, opened at the tapped one.
  const [strip, setStrip] = useState<{ images: Attachment[]; start: number } | null>(null)
  const view = (id: number) => {
    const images: Attachment[] = []
    editor.state.doc.descendants((node) => {
      const image = node.type.name === IMAGE_NODE ? byId.get(Number(node.attrs.attachmentId)) : undefined
      if (image) images.push(image)
    })
    setStrip({ images, start: Math.max(0, images.findIndex((a) => a.id === id)) })
  }

  return (
    <AttachmentsContext.Provider value={byId}>
      <ImageViewContext.Provider value={view}>
        {href && <LinkPill href={href} />}
        <EditorContent editor={editor} />
        <AddButton onFiles={(files, kind) => insertFiles(editor, files, target.current, kind)} />
        {strip && <ImageStrip images={strip.images} start={strip.start} />}
      </ImageViewContext.Provider>
    </AttachmentsContext.Provider>
  )
}
