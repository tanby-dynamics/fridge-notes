import { useEffect, useMemo, useState } from 'react'
import { getCurrentNote, saveNote, type Note } from './api/notes'
import { createAutosaver } from './editor/autosave'
import { NoteEditor } from './editor/NoteEditor'
import { creationDateLabel, noteLabel } from './note-label'
import type { NoteText } from './note-text/convert'

export function App() {
  const [note, setNote] = useState<Note | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    getCurrentNote().then(setNote, (err: unknown) => setError(String(err)))
  }, [])

  if (error) return <p className="p-4 text-red-700">Couldn’t load the note: {error}</p>
  if (!note) return null
  return <CurrentNote key={note.id} note={note} />
}

function CurrentNote({ note }: { note: Note }) {
  const [text, setText] = useState<NoteText>({ title: note.title, body: note.body })

  const autosaver = useMemo(() => createAutosaver((t: NoteText) => saveNote(note.id, t)), [note.id])

  useEffect(() => {
    // A last-chance save when the tab is hidden or closed.
    const onHide = () => {
      if (autosaver.pending) void autosaver.flush()
    }
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onHide)
      autosaver.dispose()
    }
  }, [autosaver])

  const onChange = (t: NoteText) => {
    setText(t)
    autosaver.change(t)
  }

  return (
    <div className="min-h-svh">
      <header className="sticky top-0 z-40 flex items-center gap-1 border-b border-stone-200 bg-stone-50/95 px-2 py-1.5 backdrop-blur">
        <span data-testid="note-label" className="min-w-0 flex-1 truncate px-1 py-2 text-sm text-stone-500">
          {noteLabel({ title: text.title, createdAt: note.createdAt })}
        </span>
      </header>
      <main className="mx-auto max-w-prose px-4 pb-40 pt-6">
        <NoteEditor
          initial={{ title: note.title, body: note.body }}
          untitledLabel={creationDateLabel(note.createdAt)}
          onChange={onChange}
        />
      </main>
    </div>
  )
}
