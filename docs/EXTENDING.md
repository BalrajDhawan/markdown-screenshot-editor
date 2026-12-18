# Extending

Three common changes, with the files involved. Run `npm run dev` while working
(web on :5173 with hot reload, API on :3000) and `npm test` before committing.

## Add an annotation tool

Example: a "highlight" tool (a translucent filled rectangle).

1. **Schema** — `packages/shared/src/schemas.ts`. Add a variant to `AnnotationSchema`,
   for example `RectAnnotationSchema.extend({ type: z.literal('highlight') })`, and widen
   the `type` enum it extends. Coordinates are original-image pixels.
2. **Rendering** — `packages/shared/src/render/renderEditedImage.ts`, `renderShape()`. Return
   the SVG element for the new type. This one function is used by the editor, the PDF
   and the flattened image, so the tool looks identical everywhere. If the change alters
   existing output, bump `RENDERER_VERSION` (it is part of the PDF cache key).
3. **Bounds** — `packages/shared/src/render/geometry.ts`, `annotationBounds()`. Return the
   box used for selection and hit testing.
4. **Model** — `apps/web/src/screenshot/model.ts`. Add the tool to `Tool`/`DrawTool`, create
   it in `createShape()`, support it in `resizeAnnotation()`, `applyStyle()`, `isTooSmall()`
   and `tidy()`. TypeScript's exhaustive `switch` statements point at every place.
5. **Toolbar** — `apps/web/src/screenshot/Toolbar.tsx`. Add an entry to `TOOLS` (icon,
   label, single-key shortcut) and, if it has options, a branch in `StyleControls`.
   Icons live in `apps/web/src/components/Icon.tsx`.
6. **Tests** — add cases to `apps/web/test/model.test.ts`. The undo/redo reducer needs no
   change: it works on whole `ImageEdit` snapshots.

Nothing changes on the server: edits are validated by the shared schema and stored as JSON.

## Add a markdown block

Example: a callout (`> [!NOTE] …`), rendered as a styled box.

1. **Editor node** — create a TipTap node in `apps/web/src/editor/nodes/` (or use an
   existing TipTap extension) and register it in `apps/web/src/editor/extensions/index.ts`.
2. **Markdown bridge** — `packages/shared/src/markdown/`:
   - add the node name to `NODE` in `pm.ts`;
   - map mdast → node in `parse.ts` (`block()`);
   - map node → mdast in `serialize.ts` (`block()`).
   If the syntax is not plain GFM, add a remark plugin in `config.ts` so the parser and
   stringifier both understand it.
3. **Round-trip test** — add a case to `packages/shared/test/roundtrip.test.ts`. It checks
   that the output is stable and that no content is lost.
4. **Slash menu** — add an entry to `BLOCK_COMMANDS` in `apps/web/src/editor/commands.ts`.
5. **Input rule** (optional) — Typora-style shortcuts go in the node's `addInputRules()`.
6. **Styling** — editor styles in `apps/web/src/editor/editor.css`; print styles in
   `apps/server/assets/print.css`. If the block maps to a new HTML element in print, adjust
   `apps/server/src/export/printHtml.ts`. Changes to `print.css` invalidate cached PDFs
   automatically; code changes in `printHtml.ts` need `EXPORT_PIPELINE_VERSION` bumped in
   `apps/server/src/export/snapshot.ts`.
7. **Page breaks** — if the block must never split, give it `break-inside: avoid` in
   `print.css` and run `npm run check:pdf -- file.pdf` on an export.

## Add an export option

Example: Letter paper size in addition to A4.

1. **Request** — accept the option in `POST /api/documents/:id/exports`
   (`apps/server/src/routes/exports.ts`) with a zod schema.
2. **Snapshot and cache key** — add it to `ExportSnapshot` in
   `apps/server/src/export/snapshot.ts` and include it in `exportCacheKey()`. Options that
   change output must be part of the key, or different options would share one cached PDF.
3. **Layout** — page geometry lives in `apps/server/src/export/layout.ts` (used for figure
   sizing) and the `@page` rule in `apps/server/assets/print.css`. Pass the size into
   `buildPrintHtml()` and emit an inline `@page { size: … }` override, as is already done for
   the footer title. Figure sizing (`figureSizeMm`) should take the page geometry as input.
4. **Rendering** — `apps/server/src/export/worker/renderPdf.ts` calls `page.pdf()`; with
   `preferCSSPageSize: true` the CSS decides, so usually nothing changes here.
5. **UI** — `apps/web/src/api/exports.ts` and the Export button in
   `apps/web/src/document/DocumentTopBar.tsx` (for example a small menu next to it).
6. **Tests** — extend `apps/server/test/exportQueue.test.ts` (cache key differs per option)
   and run `npm run test:load`.

## Useful commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Web (Vite, :5173) and API (tsx watch, :3000) with reload |
| `npm test` | Unit and integration tests, including real PDF renders of the samples |
| `npm run test:e2e` | Playwright end-to-end tests against the production build |
| `npm run test:load` | 20 concurrent exports with latency measurement |
| `npm run check:pdf -- a.pdf` | Pages, images per page, split images, orphaned headings |
| `node scripts/capture-screenshots.mjs` | Regenerate the README screenshots |

Configuration (environment variables): `PORT`, `HOST`, `DATA_DIR`, `EXPORT_CONCURRENCY`,
`EXPORT_TIMEOUT_MS`, `EXPORT_MAX_QUEUED`, `EXPORT_RATE_BURST`, `EXPORT_RATE_PER_SEC`,
`EXPORT_MAX_DPI`, `EXPORT_IMAGE_THREADS`, `EXPORT_BROWSER_IDLE_MS`, `MAX_IMAGE_MEGAPIXELS`,
`VERSION_IDLE_MS`, `VERSION_MAX_INTERVAL_MS`, `MAX_UPLOAD_MB`, `SEED_SAMPLES=0`.
