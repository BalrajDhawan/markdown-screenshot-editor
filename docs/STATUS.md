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
| M8 E2E, CI, docs, review | in progress: review rounds |

## Verification so far

- `npm run typecheck`, `npm run lint`, `npm run format:check`: clean.
- `npm test`: 69 tests, including real Chromium renders of all three samples.
- `npm run test:e2e`: 8 tests, repeated runs green.
- `npm run test:load`: 20/20 exports complete and pass PDF checks; save p95 under 10 ms.
- GitHub Actions: all steps green (including e2e and load test).
- All three samples exported unedited and after adding crop, blur, pixelate, shapes and text
  to every screenshot: no split images, no orphaned headings, annotations in position.
- Not verified: `docker compose up` (no Docker daemon in the build environment). The image's
  build and runtime file layout was reproduced by hand and exports all samples.
