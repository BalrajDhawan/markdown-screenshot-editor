/** The bundled font faces (files in packages/shared/fonts). One list for app, PDF and flattener. */
export interface FontFace {
  family: string;
  file: string;
  weight: number;
  style: 'normal' | 'italic';
}

export const FONT_FACES: readonly FontFace[] = [
  { family: 'Inter', file: 'Inter-Regular.ttf', weight: 400, style: 'normal' },
  { family: 'Inter', file: 'Inter-Medium.ttf', weight: 500, style: 'normal' },
  { family: 'Inter', file: 'Inter-SemiBold.ttf', weight: 600, style: 'normal' },
  { family: 'Inter', file: 'Inter-Bold.ttf', weight: 700, style: 'normal' },
  { family: 'Inter', file: 'Inter-Italic.ttf', weight: 400, style: 'italic' },
  { family: 'Inter', file: 'Inter-SemiBoldItalic.ttf', weight: 600, style: 'italic' },
  { family: 'Instrument Serif', file: 'InstrumentSerif-Regular.ttf', weight: 400, style: 'normal' },
  { family: 'Instrument Serif', file: 'InstrumentSerif-Italic.ttf', weight: 400, style: 'italic' },
  { family: 'JetBrains Mono', file: 'JetBrainsMono-Regular.ttf', weight: 400, style: 'normal' },
  { family: 'JetBrains Mono', file: 'JetBrainsMono-Medium.ttf', weight: 500, style: 'normal' },
  { family: 'JetBrains Mono', file: 'JetBrainsMono-Bold.ttf', weight: 700, style: 'normal' },
];

export function fontFaceCss(urlFor: (file: string) => string): string {
  return FONT_FACES.map(
    (f) =>
      `@font-face{font-family:'${f.family}';src:url('${urlFor(f.file)}') format('truetype');` +
      `font-weight:${f.weight};font-style:${f.style};font-display:block}`,
  ).join('\n');
}
