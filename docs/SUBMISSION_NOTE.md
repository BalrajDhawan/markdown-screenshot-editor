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

## What does not work yet, or was not verified

- **Docker was not run.** The container I built this in has no Docker daemon. As a proxy I
  reproduced the image's build and runtime layout by hand: a clean checkout, `npm ci`, build,
  `npm prune --omit=dev`, then only the files the runtime stage copies. That server started and
  exported all three samples, and doing it caught two Dockerfile bugs (a missing stylesheet and a
  workspace-level dependency). The base image itself is untested. `npm start` is verified, and so
  is everything in CI (typecheck, lint, unit, real-render integration, e2e and load tests on
  GitHub Actions).
- Ordered-list numbers in PDFs are tagged by Chromium as labels with ActualText, so some
  viewers based on pdf.js leave them out when copying. Body text, headings and code copy
  exactly.
- Raw HTML in markdown is shown as text, not rendered. Images inside links, headings or table
  cells become links. Imported inline images become block images.
- Images pasted as HTML from other websites stay external (shown, not editable). Only file
  uploads, pastes of image data and drops become editable screenshots.
- Uploaded images and cached PDFs are never garbage-collected.
- One page size (A4). No table of contents or cover page.
- Not tested on touch devices or small screens beyond a collapsible sidebar.
- Orphaned headings before very long code blocks rely on Chromium honoring
  `break-after: avoid` inside a block larger than a page. The samples pass; I have not tried
  pathological documents.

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
