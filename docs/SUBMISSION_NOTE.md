# Submission note

**Start:** `npm start` (Node 22.12+), or `docker compose up --build`. Then open http://localhost:3000.
The three samples are imported on first start.

## Key decisions and tradeoffs

- **Markdown is the stored format, and the round trip is tested.** I wrote a small
  ProseMirror ⇄ mdast bridge instead of using `@tiptap/markdown`, which escaped `&` and was
  not idempotent on the samples. Tests check every sample for stable output and no lost content.
- **One renderer for edited screenshots.** A shared function produces the SVG for crops and
  annotations. The editor, the PDF and the flattened image all use it, so positions match by
  construction rather than by tuning.
- **Redaction is real.** Exports embed a raster with the crop and blur already applied. The
  original pixels under a blur never reach the PDF. In the editor the blur is a live SVG filter.
- **Edits are non-destructive.** Originals are immutable and content-addressed. Each image
  placement keeps its own edit JSON, so annotations stay movable and crops stay resettable.
- **PDFs come from server-side Chromium in a separate worker process.** It renders the same
  HTML, CSS and fonts as the editor and produces real, tagged text. The worker has a bounded
  page pool, crash recovery, retries and a durable SQLite job queue. The API event loop only
  does cheap work: with 20 simultaneous exports, save latency stayed at p95 6–7 ms.
- **Repeat exports are byte-identical.** Fonts are bundled, the page waits for fonts and
  images, metadata is fixed, and Chromium's random structure ids are normalized. A
  content-addressed cache makes repeats instant and merges identical concurrent requests.
- **Hard cases are enforced in CSS and verified mechanically.** Figures are sized to fit a
  page, headings are grouped with the next block, and table rows never split. A PDF checker
  (structure tree plus image objects per page) runs on every e2e and load-test PDF.
- **No lost work without real-time collaboration.** Saves use revision compare-and-swap and
  a local write-ahead buffer. A conflict is a clear choice, and the losing side is saved as a
  version. Real-time co-editing (Yjs) was out of scope.
- **Versions are full snapshots** of text plus image edits. They are small because assets are
  shared. Restore never destroys anything and can be undone.
- **Every screenshot save is kept, and undo reaches past it.** Each image has an append-only
  history (last 100 saves) with stored change summaries ("Blur added", "Arrow moved"). The
  screenshot editor seeds undo from it and lists it beside the canvas, where any save can be
  previewed and restored as a new, undoable step. Image-edit versions of the document are
  labelled with the screenshot's name and the change, and the preview outlines that image.
- **Theme in one file.** The UI follows the logged-in Trupeer app: white canvas, warm grey
  sidebar, black primary actions, green only as an accent, rounded shapes. All values are
  semantic tokens in `tokens.css`. Inter is used throughout and the serif only for page
  titles. Instrument Serif stands in for the licensed Kalice. The PDF uses the same values.

**Live demo:** https://markdown-screenshot-editor.onrender.com

## Live demo limitations (Render free plan)

These are hosting limits, not app limits.

- **It sleeps when idle.** The free instance sleeps after about 15 minutes without traffic, even
  if the page is still open in a browser. While it is asleep or waking (about 30–60 s), saves
  and screenshot saves fail and the app shows offline / not-saved messages. Text is kept in the
  browser's local buffer and retried automatically, but a screenshot edit made during that window
  may need to be saved again.
- **The disk is temporary.** Every sleep, restart or redeploy resets the demo to the three
  sample documents (verified: document ids changed after a spin-down). Anything you create there
  is temporary.
- **It has 0.1 CPU.** Exports are slow: a 56-page document with 40 images took about 56 s. In a
  test, 12 simultaneous exports (that document included) all completed in about 3 minutes with
  0 failures. Save latency rises under load: p50 about 200 ms, and up to about 7.7 s at worst
  during that test.
- **Uploads are capped at 20 megapixels** (the low-memory profile). The local default is 50 MP.

For the real behaviour, run it locally with one command (`docker compose up --build` or
`npm start`): 3 parallel renders, 20 concurrent exports in about 2–3 s, and save p95 under 10 ms.

## What does not work yet, or was not verified

- **`docker compose up` was not run locally.** The container I built this in has no Docker daemon.
  The same `Dockerfile` builds and runs the live demo on Render. Before that, I checked it by
  reproducing the image's build and runtime layout by hand, which caught two Dockerfile bugs.
  Render's first build then failed on a missing compiler for Node 24, which is now fixed.
- Ordered-list numbers in PDFs are tagged by Chromium as labels with ActualText, so some
  viewers based on pdf.js leave them out when copying. Body text, headings and code copy
  exactly.
- Raw HTML in markdown is shown as text (in the editor and the PDF), not rendered. Footnotes
  are shown as their markdown syntax in the editor and as footnotes in the PDF. Images inside
  links, headings or table cells become links. Imported inline images become block images.
- Characters outside the bundled fonts (CJK, emoji) fall back to the host's system fonts, so
  their appearance depends on the machine that exports.
- A timed-out export cannot interrupt image processing already running. Uploads are capped
  (`MAX_IMAGE_MEGAPIXELS`, 50 by default) so that work stays bounded.
- Typing slows down on very large documents: about 180 ms per keystroke at about 100 pages,
  because the whole document is serialized on a 200 ms throttle.
- Images pasted as HTML from other websites stay external (shown, not editable). Only file
  uploads, pastes of image data and drops become editable screenshots.
- Uploaded images and cached PDFs are never garbage-collected.
- One page size (A4). No table of contents or cover page.
- Not tested on touch devices. Small screens get a collapsible sidebar, icon-only top bar
  buttons and an overlay history panel, but the screenshot editor is built for a mouse.
- Heading-height estimates for page fitting are deliberately conservative. A figure under
  several long headings can be printed a little smaller than strictly necessary.
- No UI for image alt text or captions; pasted screenshots get an empty alt, so their history
  labels fall back to "Screenshot N".
- Screenshot history keeps the last 100 saves per image; older ones are pruned. Images edited
  before this history existed start with a single "Saved before history was kept" entry.
- The preview and restore flow in the screenshot editor is covered by an e2e test, not by a
  component test.

## What I would do next

1. Real-time collaboration with Yjs (TipTap has bindings), which would replace the
   conflict banner.
2. Garbage collection for unreferenced assets and an LRU limit for the PDF cache.
3. Export options: Letter size, table of contents, cover page. The cache key and layout are
   already structured for this (see `docs/EXTENDING.md`).
4. Import images by URL (fetch them on the server with an allowlist), so pasted web images
   become editable.
5. An accessibility pass: keyboard-only use of the screenshot editor (create and resize
   shapes without a mouse) and screen reader labels for annotations.
6. Performance profiling on very large documents (100+ pages). Markdown serialization
   currently runs on a 200 ms throttle and would move to a worker.
