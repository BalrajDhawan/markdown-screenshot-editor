# Plan

Milestones are built in order. Each one ends with a commit and push.

| # | Milestone | Done when |
| --- | --- | --- |
| M1 | Monorepo skeleton, Fastify server, SQLite schema, document CRUD, sample seeding, one-command start | `npm start` serves the SPA on :3000 and the three samples are listed |
| M2 | TipTap editor with inline markdown rules, tables, code blocks, slash menu, bubble menu, link popover; markdown round-trip tests; autosave with revision checks, local write-ahead buffer, save indicator | Typing in a sample and reloading never loses text; round-trip tests pass on all samples |
| M3 | Image upload (picker, drag, paste) with placeholders and progress; content-addressed assets; per-placement image records; flattened image endpoint | Pasted screenshot is stored once and shows in the doc and in raw markdown |
| M4 | Screenshot editor overlay: select/move/resize, rect, ellipse, arrow, line, text, blur, crop; undo/redo; shared SVG renderer | Annotations and crop survive reload and stay editable |
| M5 | Async PDF export: job table, isolated worker process with a Chromium pool, print HTML from shared pipeline, hard-case CSS, raster preparation, cache, coalescing, determinism, rate limit, load test | All samples export with no split images or orphaned headings; 20 concurrent exports pass |
| M6 | Version history: auto/manual snapshots, preview, restore, change summary | Text and image edits can be inspected and reverted |
| M7 | Trupeer design pass across app and PDF | App and PDF share fonts, palette and hierarchy |
| M8 | Playwright e2e, PDF checker, CI, docs, screenshots, review rounds | CI green, docs complete, reviewer has no significant findings |
| M9 | Per-image edit history: stored saves, undo past saves, history list with preview/restore, labelled image-edit versions | Undo crosses saves after a reload; restores never rewrite history or touch text |
| M10 | Trupeer product-app design language as semantic tokens, app and PDF | Theme lives in `tokens.css`; serif only for page titles; PDF checks still pass |

Progress is tracked in `docs/STATUS.md`.
