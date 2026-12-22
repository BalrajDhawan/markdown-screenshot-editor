# Pages: markdown and screenshot editor

Pages is a small writing tool for documentation teams. You write in a single editor where
markdown formats as you type. You can paste, drop or upload screenshots anywhere, then
annotate, blur and crop them without leaving the page. Any document downloads as a PDF in
the background. Documents are stored as markdown. Screenshot edits are stored
non-destructively, so every annotation and crop stays editable. Version history covers both
text and screenshots.

![Editor](docs/images/editor.png)

| Screenshot editor, with its saved states on the right | Previewing an earlier saved state |
| --- | --- |
| ![Screenshot editor](docs/images/screenshot-editor.png) | ![Screenshot history](docs/images/screenshot-history.png) |

| Version history (the edited screenshot is highlighted) | Exported PDF (sample 3, with blur, callouts and crop) |
| --- | --- |
| ![History](docs/images/history.png) | ![PDF pages](docs/images/pdf-pages.png) |

| Export tray |
| --- |
| ![Export tray](docs/images/export-tray.png) |

## Quick start

One command, with Node.js 22.12 or newer:

```bash
npm start
```

It installs dependencies and Playwright's Chromium on first run, builds the app, and serves
everything on http://localhost:3000. On first start it imports the three documents in
`samples/` (images included). Data is stored in `./data`.

Or with Docker (official Playwright image, data in `./data`):

```bash
docker compose up --build
```

On a bare Linux machine Chromium may need system libraries. If exports fail with a browser
launch error, install them once with `npx playwright install-deps chromium` (needs sudo).

Development mode with hot reload (web on :5173, API on :3000):

```bash
npm run dev
```

## Live demo and deployment

**Live:** https://markdown-screenshot-editor.onrender.com

### Live demo limitations (Render free plan)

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

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/BalrajDhawan/markdown-screenshot-editor)

Deployment is defined in [`render.yaml`](render.yaml): one Docker web service built from the
root `Dockerfile`, with a health check on `/healthz` and auto-deploy on every push to `main`.
To redeploy, push to `main`, or use "Manual Deploy" in the Render dashboard. Render injects
`PORT` (10000) and the server listens on `0.0.0.0:$PORT`.

Small hosts are detected automatically in common container setups. At startup the server
reads its memory limit (the tightest cgroup v2 or v1 limit on its cgroup or a parent, otherwise
physical memory). Below 1.5 GB it switches export defaults to a low-memory
profile and logs `Export profile: low-memory …`. Any environment variable still overrides
(`LOW_MEMORY=0` or `1` forces the profile). See `docs/DECISIONS.md`, entry 21.

| Variable | Default | Low-memory default (e.g. Render free) | Purpose |
| --- | --- | --- | --- |
| `EXPORT_CONCURRENCY` | 3 | 1 | Chromium pages rendering at once |
| `EXPORT_MAX_QUEUED` | 200 | 100 | Queue cap (429 beyond it) |
| `EXPORT_TIMEOUT_MS` | 90000 | 300000 | Per-render timeout before a retry |
| `EXPORT_MAX_DPI` | 600 | 300 | Screenshot resolution cap at printed size |
| `EXPORT_IMAGE_THREADS` | library default | 1 | libvips threads for image preparation |
| `EXPORT_BROWSER_IDLE_MS` | 300000 | 120000 | Close Chromium after this long idle |
| `MAX_IMAGE_MEGAPIXELS` | 50 | 20 | Larger uploads are refused (bounds export memory) |
| `NODE_OPTIONS` | – | – (set in `render.yaml`: `--max-old-space-size=256`) | Bounds each Node process heap |

## Feature tour

**Writing**
- Typora/Notion-style inline markdown: `#`–`######`, `-`, `1.`, `- [ ]`, `>`, a code fence
  followed by a language, `---`, `**bold**`, `*italic*`, `` `code` ``, `[text](url)`.
- GFM tables with a row and column toolbar; code blocks with syntax highlighting and a
  language picker; task lists.
- `/` opens a block menu. Selecting text shows a formatting bar. `Ctrl/⌘+K` adds or edits a
  link; pasting a URL over a selection links it. Pasting markdown source inserts formatted content.
- Every command has a keyboard shortcut (`Ctrl/⌘+/` lists them).
- Sidebar: new document, search, rename, delete with undo, and import of a `.md` file with its
  images (relative image paths become editable screenshots).

**Never losing work**
- Autosave about half a second after you stop typing. The save indicator shows
  Saving / Saved / Offline / Conflict.
- Every change is buffered in the browser before the server confirms it. A reload, crash or
  offline period never loses text. Pending changes are flushed when the tab closes.
- Saves are checked against the document's revision. Two tabs cannot overwrite each other
  silently: you choose which version wins, and the other is kept in history.

**Screenshots**
- Paste from the clipboard, drag and drop, or upload. Each upload shows a placeholder with
  progress, and failures can be retried. Identical images are stored once.
- Clicking a screenshot opens a full-screen editor over the document. Tools: select / move /
  resize, rectangle, ellipse, arrow, line, text, blur or pixelate, crop (with reset). Colours,
  stroke and font sizes, zoom, nudging with arrow keys, undo/redo for every operation.
- The original image is never modified. Reopening a document shows every annotation as an
  editable object and the crop as adjustable.
- Every save of a screenshot is kept (the last 100 per image). Undo keeps going back past
  earlier saves, even after closing the editor or reloading the page, and redo goes forward
  again. A History list beside the canvas shows each save with what changed ("Blur added",
  "Arrow moved", "Text changed to "Pay now"", "Crop reset"). Clicking one previews it;
  "Restore this" applies it as a new step that can be undone. Saving never rewrites earlier
  saves, and restoring a screenshot never touches the document text.

**PDF export**
- Export runs in the background, so you can keep typing. The tray shows queue position and
  progress and offers the download as `<title>.pdf`.
- The PDF uses the same fonts and typography as the editor and contains real, selectable
  text, including annotation text. Headings appear as bookmarks.
- Repeated exports of unchanged content are identical and served from a cache.

**Version history**
- Versions are saved automatically after a pause in writing, after screenshot edits, around
  restores, and on demand with an optional name.
- Each version shows what changed (words added and removed, screenshots added, removed or
  edited). Versions created by a screenshot save name the screenshot and the change, for
  example "Checkout screenshot: blur added, crop changed". A read-only preview shows exactly
  what was saved and outlines the screenshot that changed. Restore is non-destructive and
  can be undone.

## How the hard cases are handled

| Requirement | How | Verified by |
| --- | --- | --- |
| No screenshot split across pages | Each image is a `<figure>` with `break-inside: avoid`, sized server-side to fit the page with room for its heading. The 1920×3740 capture is scaled onto one page. | PDF checker: no image is drawn past a page edge (found by following the graphics transform); layout tests cover heading stacks, CJK headings and many screenshots in a row |
| No orphaned headings | Headings (and runs of headings) are kept with the following block in an unbreakable group, with figures resized so the group fits a page; long code, tables and lists start under their heading via `break-after: avoid` | PDF checker: no page ends with a heading (tagged structure tree) |
| Sharp large screenshots | Native pixels kept up to `EXPORT_MAX_DPI` (600 by default) at printed size: with the default, the 4K capture is embedded at 3840×2160 (~575 ppi). PNG stays lossless, JPEG is passed through. The free-tier demo uses 300 dpi to save memory. | `pdfimages -list`, zoom inspection |
| Selectable text | Chromium text with bundled static TrueType fonts, embedded as real subsetted fonts (no Type 3) for every regular, bold and italic weight used; ligatures and alternates disabled so copied text matches; annotation text is SVG text. Characters outside the bundled fonts (CJK, emoji) fall back to system fonts. | Checker extracts text; e2e asserts headings |
| Annotations and crops in the exact position | One shared SVG renderer for editor, PDF and flattened image; coordinates in original pixels | Visual comparison; e2e |
| Redacted content stays redacted | Exports embed a raster with blur and crop already applied; the original pixels are not in the PDF | `pdfimages` lists only the cropped, blurred raster |
| Identical repeat exports | Bundled fonts, in-memory resources, waits for fonts and images, fixed metadata, normalized structure ids | Byte equality in `renderPdf.test.ts` and e2e |
| Tables and code across pages | Rows never split, header row repeats; code wraps instead of overflowing | Visual inspection of sample 2 |

## Tests

```bash
npm run typecheck && npm run lint && npm test   # 116 unit and integration tests
npm run build && npm run test:e2e               # 10 Playwright end-to-end tests
npm run test:load                               # 20 concurrent exports
npm run check:pdf -- path/to/file.pdf           # pages, images per page, split images, orphaned headings
```

- Unit and integration: markdown round trip on all samples, the screenshot edit model,
  undo/redo reducer and its seeding from saved states, edit change summaries, image edit
  history (dedupe, cap, copies, restores, migration backfill), version labels, autosave (debounce, conflicts, offline), document/image/version APIs,
  the export queue (cache, coalescing, ordering, retries, crash recovery, 429s), cache keys,
  and a real Chromium render of every sample (byte-identical repeats, hard-case checks).
- End to end: inline markdown and reload, slash menu, offline edits, paste + annotate +
  crop + reload + edit again, screenshot history (undo past a save, preview and restore an
  older save, reload), export while typing with PDF checks, identical repeat exports,
  version save / preview / restore / undo.
- CI (GitHub Actions) runs all of the above on every push.

### Load test results

`npm run test:load` fires 20 export requests at once: 10 distinct documents, each requested
twice. Meanwhile it saves a document every 100 ms to measure whether the editor's API stays
responsive. Every resulting PDF is downloaded and checked.

| Metric | Local (4 vCPU container) | GitHub Actions runner |
| --- | --- | --- |
| Accepted / completed / failed | 20 / 20 / 0 | 20 / 20 / 0 |
| PDFs passing split-image and orphaned-heading checks | 20 / 20 | 20 / 20 |
| Wall time for all 20 exports | 2.3 s | 3.1 s |
| Time to complete, p50 / p95 | 1.6 s / 2.3 s | 2.1 s / 3.1 s |
| Save latency before load, p50 / p95 | 3 ms / 5 ms | 2 ms / 3 ms |
| Save latency during load, p50 / p95 / max | 3 ms / 7 ms / 13 ms | 3 ms / 6 ms / 16 ms |

**Render free-tier profile.** The same app under a hard 512 MB memory limit and a 0.1 CPU
quota (Linux cgroup, Render's free plan), with the `render.yaml` settings, booted from an empty
data directory:

| Metric | 512 MB / 0.1 CPU |
| --- | --- |
| Boot to healthy, including seeding the samples | 13.8 s |
| Idle memory | 69 MB |
| 12 concurrent exports (6 distinct documents): completed / failed | 12 / 0 |
| PDFs passing the checks | 12 / 12 |
| Wall time for all 12 exports | 144 s (one render at a time) |
| Peak resident memory (API + worker + Chromium) | 408 MB, no out-of-memory events |
| Save latency during load, p50 / p95 / max | 4 ms / 199 ms / 1.2 s |

At 0.1 CPU every request waits for its CPU slice, so the p95 save latency of about 200 ms
appears before and during the load alike. Exports are slow there but all complete.

With `REQUESTS=60`: 60/60 completed in 6.0 s, with save latency p95 6 ms. Killing Chromium
or the worker process during an export does not fail the job: it is retried, and the
supervisor restarts the worker.

## Project structure

```
apps/
  web/          React + Vite SPA (editor, screenshot editor, export tray, history)
  server/       Fastify API, SQLite, export queue; src/export/worker runs in a child process
packages/
  shared/       Schemas, markdown <-> editor bridge, SVG renderer, bundled fonts
samples/        The three sample documents (imported on first start)
scripts/        start, load test, PDF checker, e2e server, screenshot capture
e2e/            Playwright tests
docs/           Requirements, plan, status, architecture, decisions, extending, submission note
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md): system diagram, data model, request flows, the
  shared renderer, concurrency and failure handling, determinism.
- [Decisions](docs/DECISIONS.md): what was chosen, the alternatives, and the tradeoffs.
- [Extending](docs/EXTENDING.md): adding an annotation tool, a markdown block or an export option.
- [Submission note](docs/SUBMISSION_NOTE.md): key decisions, what does not work yet, and next steps.
- [Requirements](docs/REQUIREMENTS.md), [Plan](docs/PLAN.md), [Status](docs/STATUS.md).
