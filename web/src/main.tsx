/// <reference types="vite/client" />
// PROTOTYPE entry: mounts the throwaway note editor prototype (wayfinder ticket #3).
import { createRoot } from 'react-dom/client'
import './index.css'
import { NoteEditorPrototype } from './prototype/note-editor/NoteEditorPrototype'

createRoot(document.getElementById('root')!).render(<NoteEditorPrototype />)
