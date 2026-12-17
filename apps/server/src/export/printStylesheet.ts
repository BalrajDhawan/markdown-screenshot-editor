import { readFile } from 'node:fs/promises';
import { fontFaceCss } from '@mse/shared';

/** print.css with the bundled @font-face rules (fonts are served at /fonts/<file>). */
export async function printStylesheet(path: string, fontUrlPrefix = '/fonts/'): Promise<Buffer> {
  const css = await readFile(path, 'utf8');
  return Buffer.from(`${fontFaceCss((file) => `${fontUrlPrefix}${file}`)}\n${css}`);
}
