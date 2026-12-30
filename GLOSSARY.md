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
The one **Note** a **Device** shows. Each Device remembers its own; when it has none, or the one it remembers no longer exists, it shows the **Latest edited note**, which then becomes its Current note. Opening or creating a **Note** makes it that Device's Current note, and no other Device's. Deleting or **Archiving** it moves the Device to the Latest edited note.
_Avoid_: Active note, selected note, open note

**Clash**:
When two **Devices** have each changed the same line of a **Note** differently since they last agreed, or one changed a line the other removed. The app asks which to keep; changes to different lines are combined without asking.
_Avoid_: Conflict, collision

**Latest edited note**:
The **Note** most recently created or saved, by anyone, that is not an **Archived note**. When there is no such Note, a new empty one is made to be it.
_Avoid_: Most recent note, newest note

**Version**:
A past **Title** and text of a **Note**, kept now and then while it is being edited, and always just before a **Restore** overwrites it. A Note with no Title and no text is never kept as a Version. It records when it was kept, but not who made the change or whether the Note was archived. Every **Device** sees the same Versions. Older ones are thinned out over time, and all of them go when the Note is deleted.
_Avoid_: Snapshot, revision, history entry

**Revert**:
To make a **Version**'s **Title** and text the **Note**'s current ones. It counts as an edit. The Title and text it replaces are kept as a Version, so nothing is lost.
_Avoid_: Restore (that is loading a **Backup**), roll back, undo

**Archive**:
To put a **Note** away without losing it: it becomes an **Archived note**. Archiving does not change the Note's text and does not count as an edit. It **Unpins** a **Pinned note**. Unlike deleting, it can be undone with **Unarchive**.
_Avoid_: Hide, trash, soft-delete

**Archived note**:
A **Note** that has been **Archived**. It is left out of the notes list and search unless the list is showing Archived notes. It can still be opened and edited, and it keeps its **Attachments**.
_Avoid_: Hidden note, trashed note, deleted note

**Unarchive**:
To make an **Archived note** an ordinary **Note** again. Like archiving, it does not count as an edit. The Note comes back unpinned, even if it was a **Pinned note** before it was archived.
_Avoid_: Restore (that is loading a **Backup**), unhide

**Pin**:
To keep a **Note** at the top of the notes list, and of search results it matches, for every **Device**. Pinning does not change the Note's text and does not count as an edit. Any number of Notes can be pinned. An **Archived note** cannot be pinned.
_Avoid_: Favourite, star, sticky, bookmark

**Pinned note**:
A **Note** that has been **Pinned**. Pinned notes come before all other Notes in the list, newest created first among themselves.
_Avoid_: Sticky note, favourite, starred note

**Unpin**:
To make a **Pinned note** an ordinary **Note** again, back in its creation-date place. Like pinning, it does not count as an edit.
_Avoid_: Unstick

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

**Backup**:
A downloaded file holding a copy of every **Note**, **Archived notes** included, with their **Attachments** and whether each is a **Pinned note**, but not their **Versions**. It is a snapshot taken at one moment, not kept in step with later edits.
_Avoid_: Export, dump, archive

**Restore**:
To load a **Backup**'s **Notes** into the app, merging them with the Notes already there or replacing them all. It is all or nothing: if it fails, no Note changes.
_Avoid_: Import, upload, unarchive

**Duplicate**:
A **Note** in a **Backup** that matches a Note already in the app: both have the same **Title**, ignoring letter case and spaces at either end, or both are untitled and were created at the same moment. A titled Note is never a Duplicate of an untitled one.
_Avoid_: Conflict, copy
