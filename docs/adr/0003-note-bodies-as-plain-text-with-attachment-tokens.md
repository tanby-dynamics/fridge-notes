# Note bodies are stored as plain text with Attachment tokens

The editor is TipTap, but a Note's body is stored as plain text: one line per paragraph, with each Image or File written as an `[[attachment:<id>]]` token. Links aren't marked up; the editor's linkify rule finds them again whenever the text renders. The editor converts between this text and its own document when it loads and saves, so search, the Links list and PDF export all read the text without depending on TipTap. A token counts only if its id is an Attachment of the same Note; anything else is literal text, so there's no escaping scheme.

## Considered Options

- **TipTap/ProseMirror JSON plus a derived plain-text column:** the least code, but the stored shape would be TipTap's, and the server would need to understand it to render PDFs and extract Links. Changing the editor would mean migrating every Note.
- **Our own JSON block list:** independent of the editor, but more ceremony than lines of text for a schema that only has paragraphs, Links, Images and Files.

## Consequences

- A labelled link (visible text, hidden URL) can't be stored. A pasted `<a>` has to become its bare URL or "label (URL)".
- Hard breaks aren't kept: Shift+Enter makes a new paragraph.
- The search index (FTS5, `unicode61` with diacritics removed) is written by the app in the same transaction as each save, from the Title, the body with tokens removed and the Note's Attachment filenames.
