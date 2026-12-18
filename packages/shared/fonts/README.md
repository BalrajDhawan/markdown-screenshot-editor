# Fonts

Bundled so the editor, the PDF export and the flattened image endpoint render
with identical files and never depend on the network.

- Inter (OFL) — UI, body text, annotation text
- Instrument Serif (OFL) — display headings
- JetBrains Mono (OFL) — code

The Inter and JetBrains Mono files are static instances cut from the upstream
variable fonts (google/fonts) with `scripts/fonts/make-static-fonts.py`.
Static instances matter for PDF output: Chromium embeds variable fonts as
Type 3 glyphs, while static TrueType fonts are embedded as real, subsetted
fonts. The list of faces lives in `packages/shared/src/fonts.ts`.
