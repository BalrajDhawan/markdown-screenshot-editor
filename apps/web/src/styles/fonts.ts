import { fontFaceCss } from '@mse/shared';

/** Same font files as the PDF export (packages/shared/fonts), fingerprinted by Vite. */
const urls = import.meta.glob('../../../../packages/shared/fonts/*.ttf', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const byFile = Object.fromEntries(
  Object.entries(urls).map(([path, url]) => [path.split('/').pop()!, url]),
);

const style = document.createElement('style');
style.dataset.fonts = '';
style.textContent = fontFaceCss((file) => byFile[file] ?? '');
document.head.appendChild(style);
