# fridge-notes

A self-hosted, single-shared-space notes app for a homelab: anyone on the network sees and edits the same notes, like a note stuck on the fridge.

## Language

**Note**:
A single plain-text document with an optional **Title**, which may contain **Links** and reference **Attachments**.
_Avoid_: Page, document, memo

**Title**:
An optional name for a **Note**; when absent, the note is labelled by its creation date.
_Avoid_: Name, heading

**Device**:
One browser on one machine. Each Device remembers its own **Current note**; tabs in the same browser are the same Device. Forgetting the browser's site data makes it a new Device.
_Avoid_: Client, user, session

**Current note**:
The one **Note** a **Device** shows. Each Device remembers its own; when it has none, or the one it remembers no longer exists, it shows the **Latest edited note**, which then becomes its Current note. Opening or creating a **Note** makes it that Device's Current note, and no other Device's. Deleting it moves the Device to the Latest edited note.
_Avoid_: Active note, selected note, open note

**Latest edited note**:
The **Note** most recently created or saved, by anyone. When there are no Notes, a new empty one is made to be it.
_Avoid_: Most recent note, newest note

**Attachment**:
A file stored with a **Note** and referenced from its text. Either an **Image** or a **File**. A file becomes an Attachment only once its upload completes; a half-finished upload is not one. It lasts until its **Note** is deleted, even after its reference is removed from the text.
_Avoid_: Upload, asset

**Image**:
An **Attachment** displayed inline within the **Note**.
_Avoid_: Picture, photo

**File**:
An **Attachment** displayed as a clickable reference within the **Note**, not inline.
_Avoid_: Document, binary

**Link**:
A URL that appears in a **Note**'s text and is made clickable. It is not stored by the app beyond the text itself. Only addresses that start with `http://`, `https://` or `www.` count as Links.
_Avoid_: URL, hyperlink, bookmark
