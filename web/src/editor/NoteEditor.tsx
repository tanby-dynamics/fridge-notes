// The editor: one TipTap document with schema `title block+`, where blocks are
// paragraphs. It speaks NoteText; the conversion module does the translating.
import { Document } from '@tiptap/extension-document'
import { Paragraph } from '@tiptap/extension-paragraph'
import { Text } from '@tiptap/extension-text'
import { Placeholder, UndoRedo } from '@tiptap/extensions'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import { documentToText, textToDocument, type NoteText } from '../note-text/convert'
import { EnterOnly } from './enter'
import { LinkPill } from './LinkPill'
import { Links } from './links'
import { PasteFlattening } from './paste'
import { Title } from './title'

export interface NoteEditorProps {
  initial: NoteText
  /** Shown in place of an empty Title: the Note's creation-date label. */
  untitledLabel: string
  onChange: (text: NoteText) => void
}

export function NoteEditor({ initial, untitledLabel, onChange }: NoteEditorProps) {
  const editor = useEditor({
    extensions: [
      Document.extend({ content: 'title block+' }),
      Title,
      Paragraph,
      Text,
      Links,
      UndoRedo,
      EnterOnly,
      PasteFlattening,
      Placeholder.configure({
        placeholder: ({ node }) => (node.type.name === 'title' ? untitledLabel : ''),
        showOnlyCurrent: false,
        includeChildren: false,
      }),
    ],
    content: textToDocument(initial),
    immediatelyRender: true,
    editorProps: {
      attributes: { role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Note', class: 'note-editor' },
    },
    onUpdate: ({ editor }) => onChange(documentToText(editor.getJSON())),
  })

  // The Link the cursor is in, if any.
  const href = useEditorState({
    editor,
    selector: ({ editor }) => (editor.isActive('link') ? String(editor.getAttributes('link').href ?? '') || null : null),
  })

  return (
    <>
      {href && <LinkPill href={href} />}
      <EditorContent editor={editor} />
    </>
  )
}
