# Decisions

Each entry records what was decided, what else was considered, and the tradeoff.
They are in roughly the order they were made.

## 1. Node 22, not Node 20

**Decision.** The project requires Node 22.12 or newer.

**Why.** The brief said Node 20+. Node 20 reached end of life in April 2026, and the
current releases of `better-sqlite3` (13.x) and Vitest (5.x) require Node 22.
Pinning old majors to keep an unsupported runtime working was not worth it.

**Tradeoff.** Machines with only Node 20 must upgrade. Docker avoids the question.

## 2. One TypeScript monorepo, shared package consumed as source

**Decision.** npm workspaces: `apps/web`, `apps/server`, `packages/shared`. The shared
package is not built separately. Vite and Vitest read its TypeScript directly, and
the server bundle (tsup) inlines it.

**Alternatives.** Build `packages/shared` to `dist` with project references; publish
it as a package.

**Tradeoff.** No build step to forget and no stale `dist` in development. The cost is
that the server must be bundled for production rather than run with plain `tsc` output.

## 3. TipTap (ProseMirror) for the editor

**Alternatives.** Milkdown (ProseMirror plus remark, markdown-first), Lexical, a
CodeMirror live-preview editor.

**Why TipTap.** Mature table, task list and code block extensions; React node views
for the image and code blocks; input rules for Typora-style shortcuts; a large
ecosystem. Milkdown would have given markdown round-tripping out of the box but
has a smaller ecosystem and less control over node views. Lexical's markdown
support and table handling were less complete for GFM. A CodeMirror live preview
keeps markdown syntax visible, which is not the Notion/Linear feel the brief asked for.

## 4. Our own markdown bridge instead of `@tiptap/markdown` or `tiptap-markdown`

**Decision.** `packages/shared/src/markdown` converts between ProseMirror JSON and
mdast (remark + remark-gfm) in both directions. Markdown is written with
remark-stringify using one fixed set of options.

**Evaluation.** Both candidates were tried against the three samples:

- `@tiptap/markdown` 3.35: escaped `&` as `&amp;` in headings and text, and added
  blank lines on every round trip (not idempotent). Without extra configuration it
  dropped image syntax.
- `tiptap-markdown` 0.9 targets TipTap 2 (markdown-it + prosemirror-markdown) and is
  not maintained for TipTap 3.

**Why our own.** It is about 400 lines, runs in Node without a DOM (so round-trip tests
are fast and exact), and uses the same remark GFM parser as the PDF pipeline. The
tests in `packages/shared/test/roundtrip.test.ts` check, for each sample, that
parse → serialize → parse is stable after the first normalization, and that the
mdast of the output equals the mdast of the input (no content lost).

**Tradeoff.** We own the mapping for every node type. New block types need a case in
`parse.ts` and `serialize.ts` (see `docs/EXTENDING.md`). Footnotes are shown as their
markdown (`[^1]`, `[^1]: text`) and written back as real footnotes. Raw HTML blocks are kept as
plain text rather than rendered.

## 5. Images are blocks in the editor

**Decision.** In the editor an image is a block node. A markdown paragraph that mixes
text and images is split into paragraph / image / paragraph on import.

**Why.** Screenshots in documentation are blocks; a block node gives a clean click
target for editing, drag handles, and a figure in the PDF that can be kept on one page.

**Tradeoff.** Inline images in imported markdown move onto their own line once.

## 6. Non-destructive image model: immutable assets, per-placement edits

**Decision.** `assets` stores original bytes, content-addressed by sha256 (identical
uploads are stored once). `images` stores one row per placement in a document
(`img_<id>`) with an `edit` JSON: crop rectangle plus an array of annotations, all in
original-pixel coordinates, and an `edit_rev` used for optimistic concurrency.
Markdown references `![alt](/api/images/img_<id>)`; that URL returns a flattened
rendering so the markdown is meaningful outside the app.

**Alternatives.** Store edited pixels (destructive); store edits in the markdown
(e.g. a JSON comment); key edits by asset.

**Tradeoff.** Edits stay fully editable and the original is always recoverable. Copying
a screenshot within the app creates a new placement (same asset, copied edit) so
editing the copy never changes the original; a cut-and-paste move keeps the
placement. Markdown copied outside the app keeps working through the flattened URL.

## 7. SVG, not canvas, for annotations

**Alternatives.** Canvas (Konva, Fabric), HTML overlays.

**Why SVG.** One renderer (`packages/shared/src/render/renderEditedImage.ts`) produces a
small framework-neutral SVG tree. The editor maps it to React elements, the
server serializes it to a string for the PDF, and resvg rasterizes it for the
flattened image. Because the same function decides geometry everywhere, positions
in the PDF match the editor exactly. SVG text in the PDF is real, selectable text,
and vectors stay sharp at any zoom.

**Tradeoff.** Interaction (handles, hit testing) is written by hand rather than
provided by a canvas library. That code is small and lives in `apps/web/src/screenshot`.

## 8. Redaction is baked into exported pixels

**Decision.** For exports and the flattened image, the server prepares a raster that
already has the crop applied and blur/pixelate regions destructively applied
(`apps/server/src/images/raster.ts`). Vector annotations are drawn on top. In the
editor, blur is a live SVG filter on the original; pixelate is a mosaic image computed
on a canvas from the image pixels.

**Why.** An SVG blur filter over the original would leave the unredacted image inside
the PDF, where anyone can extract it. Sample 3 is a redaction checklist; this had to
be real. Pixelate uses one shared function (`packages/shared/src/render/pixelate.ts`)
in the editor and on the server, so the mosaic is pixel-identical in both. Gaussian blur
uses the same sigma and the same neighbourhood (3 sigma) in the SVG filter and in sharp.

**Tradeoff.** Two blur implementations (SVG filter and sharp) that must agree. They
are visually equivalent, not bit-identical, which is acceptable for a blur.

## 9. Server-side Chromium for PDFs, not a client-side PDF library

**Alternatives.** jsPDF/pdfmake/react-pdf in the browser; wkhtmltopdf; LaTeX.

**Why Chromium.** It renders the same HTML/CSS/SVG and the same fonts as the editor,
produces real text, supports CSS fragmentation (`break-inside`, `break-after`, repeated
table headers, page margin boxes for page numbers), embeds images at native
resolution, and can produce tagged PDFs. Client-side libraries would need a second
layout engine, which is exactly how editor and PDF drift apart.

**Tradeoff.** A ~150 MB browser dependency and process management. The Docker image
uses the official Playwright image so Chromium is always present.

## 10. Exports run in a separate worker process

**Decision.** The API process owns the job queue (SQLite). A forked child process owns
Chromium, a bounded page pool, raster preparation and pdf-lib post-processing.

**Alternatives.** Run Playwright in the API process; worker threads; an external queue
(Redis/BullMQ).

**Why.** pdf-lib parsing and saving of a large PDF is synchronous CPU work; sharp and
Chromium crashes should never take the API down. A child process isolates both,
and the supervisor restarts it and re-queues in-flight jobs. An external queue is
unnecessary for a single-node app.

**Tradeoff.** IPC and a supervisor to maintain. Measured effect under 20 concurrent
exports: save latency p95 7 ms (see README).

## 11. SQLite (WAL) for state, files on disk for bytes

**Alternatives.** JSON files per document; PostgreSQL.

**Why.** Transactions and compare-and-swap updates (revision checks) are one SQL
statement; WAL lets reads continue during writes; no setup. Binary assets and PDFs
live on disk, written atomically (temp file + rename).

**Tradeoff.** Single node. Moving to PostgreSQL later means replacing the repository
classes in `apps/server/src/db`, which are the only place SQL appears.

## 12. Optimistic concurrency and a local write-ahead buffer

**Decision.** Every save sends `baseRevision`; the server updates only if it matches,
otherwise returns 409 with the current document. Every change is first written to
localStorage, cleared only when the server confirms the same content. On load, a
buffer based on the current revision is replayed; one based on an older revision is
offered back to the user. On `pagehide` a keepalive request sends pending changes.

**Alternatives.** Last write wins; CRDT/OT (Yjs).

**Tradeoff.** No real-time co-editing. Two tabs editing the same document get a clear
conflict choice, and the losing side is saved as a version, so nothing is lost. A
clean tab picks up saves from other tabs automatically (BroadcastChannel). Yjs would
be the next step for true collaboration.

## 13. Content-addressed PDF cache with coalescing

**Decision.** Cache key = sha256 of title, markdown, each image's asset hash and edit,
and a pipeline fingerprint (renderer version, export pipeline version, the print
stylesheet bytes and the font list). Jobs for a key that is already rendering attach
to that render.

**Why.** Repeated exports of unchanged content are instant and identical, and a burst
of identical requests renders once. The fingerprint makes stylesheet or font changes
invalidate the cache automatically.

**Tradeoff.** The PDF's creation date is the document's revision time at first render;
a later revision with identical content reuses that PDF.

## 14. Deterministic PDFs: byte-identical, after normalization

**Decision.** Fonts are bundled and served from an in-memory origin, the page waits for
fonts and images to decode, the HTML contains no time or random ids, and pdf-lib
then sets fixed metadata (title, producer, dates from the document revision, a trailer
ID derived from the cache key). Chromium tags structure elements with DOM node ids
from a process-wide counter; these are renumbered in document order and the ID name
tree is rebuilt sorted.

**Result.** Repeated renders without the cache are byte-identical (checked in
`apps/server/test/renderPdf.test.ts` for all samples and in the e2e suite).

## 15. Static font instances, no ligatures in output

**Decision.** Inter and JetBrains Mono are shipped as static instances cut from the
variable fonts (`scripts/fonts/make-static-fonts.py`). Ligatures and contextual
alternates are turned off in the app and the PDF.

**Why.** Chromium embedded the variable fonts as Type 3 glyphs (worse rendering in some
viewers, larger files). With static fonts they are embedded as subsetted TrueType.
Alternate glyphs were emitted inside ActualText spans, which pdf.js-based viewers
ignore when copying, so letters went missing from copied text. The PDF checker
caught this.

**Tradeoff.** No code ligatures (`!=` stays two characters), which is arguably right for
documentation anyway. Ordered list numbers are still emitted by Chromium as tagged
labels with ActualText; body text, headings and code copy exactly.

## 16. Page-fit rules for the hard cases

- Every image is a `<figure>` with `break-inside: avoid`, sized server-side to fit
  the content box and capped at `content height − 40 mm`. The 1920×3740 capture is scaled
  to fit one page.
- A run of headings is wrapped with the block that follows it
  (`.keep { break-inside: avoid }`), and headings also have `break-after: avoid`.
- When that block is a figure, the figure is sized against a conservative estimate of
  the headings' height (lines estimated from text length per heading level), so heading
  and figure always fit on one page together. Without this, a 2-line title plus two more
  headings above the tall capture made Chromium split the image.
- When the block is long (code, table or list estimated at more than half a page), it is
  not wrapped. `break-after: avoid` keeps the heading with its first lines instead of
  moving the whole block to a new page and leaving a blank page behind.
- Table rows never split; the header row repeats. Code blocks may split but wrap. Long
  unbreakable strings wrap (`overflow-wrap: break-word`), as in the editor.
- Rasters keep native pixels up to `EXPORT_MAX_DPI` (600 by default) at their printed size.
  With the default, the 4K dashboard is embedded at 3840×2160 (about 575 ppi), so it stays
  legible when zoomed.

These rules are verified by `scripts/lib/pdfCheck.mjs` on every e2e, load-test and
layout-test PDF. Orphaned headings come from the tagged structure tree. A split image is
an image drawn past the top or bottom edge of a page, found by following the graphics
transform in the content stream. `apps/server/test/printLayout.test.ts` covers stacked
headings over a tall capture, long code and tables under a heading, unbreakable strings,
and many screenshots in a row.

## 17. Versions as full snapshots, not diffs

**Decision.** A version stores the markdown and every referenced image's edit JSON.
Assets are shared and immutable, so a snapshot costs a few KB. Consecutive identical
snapshots are deduplicated by hash. Automatic versions older than a day are thinned to
one per hour; manual, restore and screenshot-edit versions are kept.

**Alternatives.** Store diffs (smaller, but restore and preview need replay and are
harder to trust); event sourcing of every keystroke.

**Tradeoff.** More bytes per version, simpler and safer restore and preview. Restore is
non-destructive: the current state is captured first, and the toast offers Undo.

## 18. Polling, not SSE, for export progress

**Decision.** The export tray polls `/api/exports?ids=…` every 700 ms while a job is
active and stops when none are.

**Why.** Jobs take one to a few seconds; polling is trivial to make robust across
reloads, proxies and server restarts. SSE would add connection management for no
visible gain.

## 19. Rate limiting and queue cap

Per client (browser id header, else IP): token bucket of 30 exports, refilling at one
per second. The queue holds at most 200 active jobs. Both return 429 with a readable
message and `retryAfter`. Values are configurable through environment variables.

## 20. Versions previews use the export pipeline in screen mode

The preview of a version is server-rendered HTML from the same pipeline as the PDF,
shown in a sandboxed iframe. It shows exactly what was saved, including image edits,
without instantiating a second editor.

## 21. Hosting the live demo on Render's free plan

**Decision.** The demo runs on Render as a Docker web service from the root `Dockerfile`
(`render.yaml`), auto-deployed from the working branch. The same image works anywhere Docker
runs.

**Alternatives.** Hugging Face Docker Spaces (2 vCPU / 16 GB, but now needs a paid plan); Fly.io
or a small VM (more setup, not free); splitting the export worker onto a separate service.

**Constraints and how the app adapts.** The free plan gives 0.1 CPU, 512 MB of RAM and an
ephemeral disk, and the instance sleeps after about 15 minutes idle. The server detects its
memory limit at startup (cgroup v2 or v1, otherwise physical memory). Below 1.5 GB it uses the
following defaults, so a hand-made service with no extra configuration is safe too. Each value
can still be set through its environment variable, and the code path is the same as on a
normal machine:

- `EXPORT_CONCURRENCY=1`: one Chromium page at a time; the durable queue holds the rest, so
  10+ simultaneous requests all complete, just slower.
- `EXPORT_MAX_DPI=300`: sharp downscales screenshots to at most 300 dpi at their printed size
  before Chromium decodes them (4K capture: 3840 → about 2010 px wide). Still sharp on paper
  and at moderate zoom, far less memory than native 4K.
- `EXPORT_TIMEOUT_MS=300000`: at 0.1 CPU a render takes much longer than on a laptop.
- `EXPORT_BROWSER_IDLE_MS=120000`: Chromium is closed when idle so the API keeps its memory.
- `NODE_OPTIONS=--max-old-space-size=256` bounds the Node heap (API and worker each).
- Chromium always runs with container-friendly flags (`--disable-dev-shm-usage`,
  `--no-zygote`, no background services).

**Tradeoffs.** Exports on the free plan are slow (tens of seconds each, queued one at a time) and
use a lower raster resolution than the default 600 dpi. Data lives on the instance's disk, so
the demo resets to the three samples on every deploy or restart. A persistent disk (paid plan)
or object storage would fix that; the data directory is already a single `DATA_DIR`.

The Docker image uses the official Playwright image (so Chromium and its system libraries match
the Playwright version) and installs a compiler in the build stage only, because the image's
Node 24 has no prebuilt `better-sqlite3` binary on every npm version. The runtime stage has no
build tools.

## 22. Design language: Trupeer's product app, as semantic tokens

**Decision.** The UI follows the design language of the logged-in Trupeer app, not its
marketing site. It uses a white content canvas, a warm light-grey sidebar (`#F8F7F4`) with a
rounded active item, near-black text and primary buttons (`#171717`, hover `#262626`), and
light-grey secondary buttons (`#F5F5F5`, hover `#E6E6E6`). Borders are `#E6E6E6`, text greys
`#525252` / `#737373`, and placeholders `#A3A3A3`. Green is an accent only: `#87A860`, with
`#E5F0D7` for subtle fills, `#446229` / `#3D6D07` for text and emphasis, and `#F4F8ED` for
banners. The radius is 8px, cards and large buttons use 12 to 16px, and pills are fully
rounded. The focus ring is `#9CCFD6`, and the destructive red uses shadcn's defaults. The
values were taken from the logged-in app's styles.

All of these live in one file, `apps/web/src/styles/tokens.css`, as semantic tokens:
`--background`, `--surface`, `--card`, `--foreground`, `--primary`, `--secondary`,
`--muted`, `--accent`, `--border`, `--ring` (with `--ring-strong` for outlines that need 3:1
contrast), `--destructive`, `--radius`. The app's component stylesheets use these names, so
most theme changes are a one-file edit. A few places still repeat the values and must be
changed alongside: syntax-highlight colours (kept identical in `editor.css` and `print.css`),
a handful of tints, the selection and crop handles drawn as SVG attributes, the favicon, and
`print.css`, which has its own copy of the token values because it is served to Chromium
without the app's CSS.

**Type.** Inter is used for all UI and body text. A serif is used only for page-level titles
(the document H1 and the home page heading). Trupeer uses Kalice, a licensed face we cannot
bundle, so Instrument Serif (OFL) stands in. H2 moved from the serif to Inter 600.

**PDF.** `print.css` uses the same token values: Inter body, the serif only for H1, neutral
greys for markers, rules, quotes and code backgrounds, and green only for accents (links,
checked task boxes). H2's size changed, so the heading metrics in `layout.ts` (used to keep
headings with figures) and the export pipeline version were updated with it. All three
samples still pass the PDF checker.

**Alternatives.** We considered keeping the earlier marketing-site palette (warm paper,
olive primary, square corners), which reads as a brochure rather than a tool. We also
considered adopting a component library's theme (for example shadcn) wholesale, which would
add a dependency for a few dozen rules.

## 23. Screenshot edit history: every save kept, undo reaches past saves

**Decision.** Each image placement has an append-only `image_edit_history` table, keyed by
`(image_id, edit_rev)`. A save that changes the stored edit appends one row in the same
transaction as the compare-and-swap. A save that changes nothing is a no-op: no new rev, row
or version. The last 100 rows per image are kept. When the screenshot editor opens, it seeds
its undo stack with these saved states, so undo continues past the last save, even after a
reload. Undoing to an old state and saving creates a new rev, so history is never
rewritten. Restoring a state from the History list commits it as an ordinary undoable step.
It is saved only when the user clicks Save, and it never changes document text.

**Summaries.** `packages/shared/src/editDiff.ts` diffs two edits by annotation id ("Blur
added", "3 arrows moved", "Text changed to "…"", "Crop reset", "Annotations reordered").
Summaries are computed and stored at save time, so a list never has to re-diff. The same
code labels `image-edit` document versions with the screenshot's alt text, or "Screenshot N"
by position when the alt text is empty.

**Migration.** Migration 2 creates the table and gives every existing image one row for its
current state, marked `backfill`, with no change list. Earlier states were never stored, and
a diff against an empty edit would wrongly suggest one save added everything. The backfill
reads no JSON, so a corrupt row cannot stop the server from starting. Migrations may now be
functions as well as SQL strings.

**Alternatives.** We considered deriving image history from document versions. That would
miss saves that were deduplicated or pruned and would tie image undo to the document. We
also considered storing only diffs, which needs replay to preview or restore a state. Full
edits are small JSON (at most 500 annotations), so 100 of them per image is cheap.
