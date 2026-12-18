# Architecture

## System

```mermaid
flowchart LR
  subgraph Browser
    UI[React SPA]
    Editor[TipTap editor]
    Shot[Screenshot editor overlay]
    WAL[(localStorage<br/>write-ahead buffer)]
    UI --- Editor
    UI --- Shot
    Editor -- every change --> WAL
  end

  subgraph API["API process (Fastify)"]
    Routes[Routes]
    Docs[DocumentService]
    Images[ImageService + AssetStore]
    Versions[VersionService + scheduler]
    Queue[ExportQueue]
    DB[(SQLite WAL)]
    Files[(data/assets<br/>data/exports<br/>data/cache)]
    Routes --> Docs & Images & Versions & Queue
    Docs & Images & Versions & Queue --> DB
    Images --> Files
  end

  subgraph Worker["Export worker process"]
    Pool[BrowserPool + page semaphore]
    Raster[Raster prep: crop + blur baked in]
    Print[Print HTML]
    Final[pdf-lib finalize]
    Chromium[[Chromium]]
    Pool --> Chromium
  end

  Shared{{"@mse/shared<br/>schemas · markdown bridge · SVG renderer · fonts"}}

  UI -- JSON / multipart --> Routes
  Queue -- IPC: render request --> Worker
  Worker -- IPC: progress / done / failed --> Queue
  Worker -- writes PDF --> Files
  Shared -.-> UI
  Shared -.-> API
  Shared -.-> Worker
```

The whole app is one Node process (API plus the static SPA) on one port, plus one
supervised worker process for exports. Everything persistent lives in `./data`.

## Packages

| Path | Contents |
| --- | --- |
| `packages/shared/src/schemas.ts` | zod schemas and types: documents, image edits and annotations, export jobs, versions |
| `packages/shared/src/markdown` | The markdown dialect (`config.ts`), ProseMirror JSON ⇄ mdast (`parse.ts`, `serialize.ts`), image URL helpers |
| `packages/shared/src/render` | `renderEditedImage` (the single source of truth for how an edited image looks), SVG tree and geometry |
| `packages/shared/src/editDiff.ts` | Human summaries of the change between two image edits (history list, version labels) |
| `packages/shared/src/fonts.ts`, `packages/shared/fonts` | The bundled font files and the one list of faces used everywhere |
| `apps/server/src/db` | Schema migrations and one repository class per table (the only place SQL appears) |
| `apps/server/src/services` | Documents, images, import, versions, version scheduler, event bus |
| `apps/server/src/images` | Asset store (content addressed), raster preparation, flattener |
| `apps/server/src/export` | Snapshot and cache key, print HTML, queue, rate limiter, worker client; `worker/` runs in the child process |
| `apps/server/assets/print.css` | Print stylesheet (mirrors the editor's typography and the theme's token values) |
| `apps/web/src/document` | One open document: loading and local-buffer reconciliation, top bar, recovery banners, shortcuts |
| `apps/web/src/editor` | TipTap setup, node views, slash menu, menus, upload handling |
| `apps/web/src/screenshot` | Screenshot editor: pure model, undo/redo reducer (seeded from saved states), canvas, layers, History list |
| `apps/web/src/styles/tokens.css` | The theme as semantic tokens (colours, radii, fonts, shadows) used by the app's stylesheets; print.css repeats the values (DECISIONS 22) |
| `apps/web/src/persistence` | Autosave engine (`DocumentSync`) and write-ahead buffer |
| `apps/web/src/exports`, `apps/web/src/history` | Export tray, history panel and preview |

## Data model

```mermaid
erDiagram
  documents ||--o{ versions : has
  documents ||--o{ export_jobs : "exported as"
  assets ||--o{ images : "placed as"
  images ||--o{ image_edit_history : "saved as"
  documents {
    text id PK "doc_…"
    text title
    int title_is_custom "title follows the first H1 unless renamed"
    text markdown
    int revision "compare-and-swap on save"
    text created_at
    text updated_at
    text deleted_at "soft delete, undoable"
  }
  assets {
    text sha256 PK
    text mime
    int width
    int height
    int byte_size
  }
  images {
    text id PK "img_…"
    text asset_sha256 FK
    text document_id "where it was created"
    text edit_json
    int edit_rev "compare-and-swap on edit save"
  }
  image_edit_history {
    text image_id PK "with edit_rev"
    int edit_rev PK
    text edit_json "the saved edit"
    text summary_json "source + human change list"
    text created_at
  }
  versions {
    text id PK "ver_…"
    text document_id FK
    text reason "auto | manual | image-edit | before-restore | restore | conflict | import"
    text label
    text snapshot_hash "dedupe"
    text markdown
    text images_json "image id -> asset sha + edit"
    text summary_json "words/images added, removed, edited; changed image ids"
  }
  export_jobs {
    text id PK "exp_…"
    text document_id
    text status "queued | running | done | failed"
    real progress
    text cache_key "content address of the PDF"
    text snapshot_json "markdown + edits at trigger time"
    int attempts
  }
```

Markdown references images as `![alt](/api/images/img_…)`. The image edit:

```json
{
  "crop": { "x": 120, "y": 80, "width": 1600, "height": 900 },
  "annotations": [
    { "id": "a_1", "type": "rect", "x": 400, "y": 300, "width": 500, "height": 160, "stroke": "#E5484D", "strokeWidth": 9, "fill": null },
    { "id": "a_2", "type": "arrow", "x1": 300, "y1": 700, "x2": 420, "y2": 470, "stroke": "#E5484D", "strokeWidth": 9 },
    { "id": "a_3", "type": "text", "x": 160, "y": 720, "text": "Credit applied", "fontSize": 60, "color": "#E5484D", "bold": true },
    { "id": "a_4", "type": "blur", "x": 340, "y": 330, "width": 760, "height": 200, "mode": "blur", "strength": 36 }
  ]
}
```

All coordinates are pixels of the original image, so a crop never moves an annotation
and resetting the crop shows everything again.

On disk: `data/app.db`, `data/assets/<aa>/<sha256>.<ext>`, `data/exports/<cacheKey>.pdf`,
`data/cache/flat/<hash>.png` (flattened images).

## Request flows

### Saving text

```mermaid
sequenceDiagram
  participant E as Editor
  participant S as DocumentSync
  participant L as localStorage
  participant A as API
  E->>S: change
  S->>S: 200 ms: did the markdown change?
  S->>L: write buffer {markdown, baseRevision}
  S->>S: wait 450 ms of quiet
  S->>A: PUT /api/documents/:id {markdown, baseRevision}
  alt revision matches
    A-->>S: 200 {revision+1}
    S->>L: clear buffer
    S-->>E: "Saved"; other tabs notified (BroadcastChannel)
  else stale
    A-->>S: 409 {current}
    S-->>E: conflict banner: keep mine / load theirs (mine saved as a version)
  else network error
    S-->>E: "Offline, changes kept locally"; retry with backoff
  end
```

On page hide, pending changes are sent with `fetch(…, { keepalive: true })`. On load, a
buffer with the same base revision as the server is replayed automatically; one based
on an older revision is offered to the user.

### Editing a screenshot

1. Clicking an image opens the overlay with the image record (asset URL, size, edit,
   `editRev`). The document becomes read-only while the overlay is open.
2. All changes go through a pure reducer (`screenshot/history.ts`). A drag previews
   many states but records one undo entry.
   When the overlay opens it also fetches `GET /api/images/:id/history` (saved states,
   oldest first) and seeds the reducer's undo stack with them, underneath any steps
   already taken, so undo continues past the last save. The same list feeds the History
   panel: clicking an entry shows that state read-only (editing controls and Save are
   paused); "Restore this" commits it as an ordinary, undoable step.
3. Save sends `PUT /api/images/:id/edit {edit, baseEditRev, documentId}`. The server
   clamps the crop; if the result equals the stored edit, nothing changes (no new rev,
   history row or version). Otherwise, in one transaction, it compare-and-swaps the edit,
   bumps `edit_rev` and appends an `image_edit_history` row whose summary is computed by
   `packages/shared/src/editDiff.ts` (previous edit vs new edit); rows beyond the last 100
   per image are pruned. A stale `baseEditRev` returns 409 with the current record and
   writes nothing. The version scheduler then records an `image-edit` version labelled
   with the screenshot's alt text (or "Screenshot N" by position) and the change summary;
   its summary lists the changed image ids, which the version preview outlines and scrolls
   to (`#edited-<id>`).
4. The client cache is updated and every view of that image re-renders.

Uploads write rev 0 ("Original screenshot"), copies start their own history from the copied
state, and a document version restore appends a `version-restore` row. Migration 2 created
the table and gave every existing image one neutral row for its current state.

### Export job lifecycle

```mermaid
stateDiagram-v2
  [*] --> queued: POST /api/documents/:id/exports (snapshot + cache key)
  queued --> done: cached PDF exists
  queued --> running: slot free (or attach to a running render of the same key)
  running --> done: worker wrote PDF
  running --> queued: transient failure or worker crash (first attempt)
  running --> failed: second failure or permanent error
  running --> queued: server restart
  done --> [*]
  failed --> [*]
```

Inside the worker, for one render:

1. For each image that appears in the document: crop, bake blur/pixelate, downscale only
   above ~600 dpi at printed size (sharp).
2. Build print HTML from the snapshot markdown (remark → rehype, lowlight highlighting,
   images as figures with an `<img>` raster and the shared renderer's vector SVG on top,
   headings grouped with the next block).
3. Fresh browser context; every request is served from memory at `https://print.local`
   (HTML, CSS, fonts, rasters); the network is never used.
4. Wait for `document.fonts.ready` and every image's `decode()`.
5. `page.pdf()` (A4, CSS page size, tagged, outline, page numbers in CSS margin boxes).
6. pdf-lib: fixed metadata, stable ID, renumbered structure ids. Write to a temp file and
   rename into `data/exports/<cacheKey>.pdf`.

### Version restore

1. Capture the current state (`before-restore`; deduplicated if unchanged).
2. Write each image's edit from the version, then the markdown (unconditional write that
   still bumps the revision so open tabs notice).
3. Capture the result (`restore`). Return the document, the image records, and the id of
   the pre-restore version for Undo.

## Why editor and PDF match

`renderEditedImage(input)` decides the geometry of everything drawn on a screenshot:
the viewBox from the crop, rectangles, ellipses, lines, arrowheads (computed polygons, not
SVG markers, so every renderer agrees), multi-line text (explicit baselines from shared
constants), and blur regions. It returns a plain tree.

- Editor: the tree is rendered as React SVG over the original image (`mode: 'live'`).
- PDF: the tree is serialized as an SVG string on top of a server-prepared raster
  (`mode: 'baked'`, `omitImage: true`).
- Flattened image: the same baked tree is rasterized with resvg and composited.

Fonts come from one list (`FONT_FACES`) and one set of files in all three places.
Only blur/pixelate differs by implementation (SVG filter vs. sharp), on purpose: the
exported raster must not contain the original pixels.

## Concurrency and failure handling

| Situation | Behaviour |
| --- | --- |
| Two tabs edit one document | Compare-and-swap on `revision`; 409 → user chooses; the other side is kept as a version |
| Browser crash or reload before save | localStorage buffer replayed on next load |
| Server unreachable | Status "Offline, changes kept locally"; retry with backoff up to 30 s and on `online` |
| Two edits of one screenshot | Compare-and-swap on `edit_rev`; overwrite or load theirs |
| 20+ simultaneous exports | Bounded renders (`EXPORT_CONCURRENCY`, default 3), FIFO queue, identical requests coalesced, cache hits instant |
| Export floods | Per-client token bucket and queue cap → 429 with `retryAfter` |
| Chromium crashes | Relaunched on next job; affected jobs retried once |
| Worker process dies | Supervisor restarts it with backoff; in-flight jobs re-queued |
| Render hangs | Per-job timeout (90 s) closes the context; retried once |
| Server restarts mid-export | `running` jobs are set back to `queued` at boot |
| Cached PDF deleted | Download returns 410 and the tray offers a new export |
| Uploads | Type checked by decoding (sharp), size and pixel limits, EXIF rotation baked in |

The API event loop only does cheap work per export request (a regex scan for image ids,
a few SQLite reads, one insert). Measured with 20 concurrent exports, save latency
stays at p50 3 ms / p95 7 ms.

## Determinism

- No timestamps, random ids or network resources in the print HTML; fonts and images
  are served from memory.
- Rendering waits for fonts and image decoding.
- Images are prepared deterministically (sharp with fixed settings).
- pdf-lib sets the title, producer, creation and modification dates (from the
  document's revision time) and a trailer ID derived from the cache key.
- Chromium's structure element ids are renumbered in document order; the ID tree is
  rebuilt sorted.

Result: repeated renders are byte-identical. This is asserted for every sample in
`apps/server/test/renderPdf.test.ts` and end to end in `e2e/export.spec.ts`.
