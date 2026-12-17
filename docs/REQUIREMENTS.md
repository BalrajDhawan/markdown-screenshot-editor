# Requirements (verbatim)

Build a standalone web application where people write documents in markdown, edit the images inside them, and download them as PDFs. Build it as a real small-scale focused product that a team can rely on every day; they judge product craft, reliability, and engineering judgment over feature count. No auth or cloud setup needed (local persistence is fine).

## 1. Markdown editor

- Single-surface rich editor where markdown formats inline as you type (like Notion, Linear, or Typora, NOT a side-by-side raw/preview split).
- Support standard markdown: headings, lists, links, blockquotes, inline/fenced code blocks, and tables.
- Users can insert images anywhere at the cursor by uploading, dragging, or pasting from the clipboard.
- Documents are persisted as markdown in the backend. Reloading the page never loses work.

## 2. Screenshot editor

- Click any screenshot in a document and edit it without leaving the editor.
- Tools: shapes, text, blur, and crop, with undo/redo.
- Images and their edits are saved non-destructively in the backend. When a document is reopened: every annotation can still be moved, edited, or deleted; crops can still be adjusted or reset.

## 3. PDF download

Any document can be downloaded as a PDF. Output must be crisp and consistent:

- No screenshot is split across two pages, and no heading sits orphaned at the bottom of a page.
- Screenshots stay sharp, including large high-resolution screenshots.
- Text in the PDF is selectable and copyable.
- Every annotation and crop appears in the exact position shown in the editor.
- Exporting the same document repeatedly produces visually and structurally identical PDFs.

Export must be asynchronous: the user triggers an export, keeps editing uninterrupted, and downloads the PDF once ready. It must hold up under load: when many exports are triggered simultaneously (10+ concurrent requests), every export completes cleanly without crashing or degrading the editor.

## Bonus (optional, high signal)

- Local version history of document edits; users can inspect and revert to earlier versions in the app. Seamless, covering both text and images and all their changes.
- Trupeer design language: style the app to feel native to Trupeer's UI.

## How it is evaluated

- Product & UX craft.
- Correctness under the hard cases (the sample docs, including after adding edits/crops/annotations, export cleanly and reliably).
- Reliability & engineering judgment (edge cases, state consistency, concurrent exports).
- Code & architecture (clean, structured, easy to extend).

## What to submit

Repo link with instructions to start the full application in ONE command, plus a short note covering key architectural decisions and tradeoffs, and anything that doesn't work yet / what you'd improve next.
