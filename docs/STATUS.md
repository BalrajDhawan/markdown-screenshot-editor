# Status

| Milestone | State |
| --- | --- |
| M1 Skeleton, server, DB, CRUD, seeding, one-command start | done |
| M2 Editor + round-trip + autosave | done |
| M3 Images | done |
| M4 Screenshot editor | done |
| M5 PDF export | done |
| M6 Version history | done |
| M7 Trupeer styling | done |
| M8 E2E, CI, docs, deployment, review | done |

## Verification

- `npm run typecheck`, `npm run lint`, `npm run format:check`: clean.
- `npm test`: 89 tests, including real Chromium renders of all samples and layout edge cases.
- `npm run test:e2e`: 9 tests; repeated full runs green after fixing an intermittent crash in
  the screenshot editor.
- `npm run test:load`: 20/20 exports complete and pass PDF checks; save p95 under 10 ms.
- Render free profile reproduced with cgroups (512 MB, 0.1 CPU): 12/12 concurrent exports
  complete, peak RSS 408 MB, no OOM.
- GitHub Actions: green on every completed run.
- Live: https://markdown-screenshot-editor.onrender.com (Render free plan, auto-deploys this
  branch; `/healthz` responds).
- All three samples exported unedited and after crop, blur, pixelate, shapes and text on every
  screenshot: no split images, no orphaned headings, annotations in position.

## Review rounds

1. Independent review: 1 critical, 4 major, 9 minor findings plus nits. All fixed except those
   listed in `docs/SUBMISSION_NOTE.md` (typing lag on ~100-page documents, alt text UI).
2. Second independent review: 1 critical (pixelate crashed the editor, introduced by a round-1
   fix), 3 major (live service without the low-memory settings, long tokens in table cells,
   CJK headings over a tall image), minor items. All fixed; the low-memory profile is now
   detected automatically from the container's memory limit.
3. Third independent review: no critical or major findings. Minor items fixed (memory limit
   read from parent cgroups too, non-clickable links rendered as plain text, heading anchors
   that work inside the PDF, a backdrop for the narrow-screen sidebar).
