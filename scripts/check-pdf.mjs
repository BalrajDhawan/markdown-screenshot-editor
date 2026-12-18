#!/usr/bin/env node
/** Usage: npm run check:pdf -- <file.pdf> [more.pdf...] [--json] */
import { readFile } from 'node:fs/promises';
import { checkPdf, formatReport } from './lib/pdfCheck.mjs';

const args = process.argv.slice(2);
const json = args.includes('--json');
const files = args.filter((a) => !a.startsWith('--'));
if (!files.length) {
  console.error('Usage: npm run check:pdf -- <file.pdf> [--json]');
  process.exit(2);
}
let failed = false;
for (const file of files) {
  const report = await checkPdf(await readFile(file));
  failed ||= !report.ok;
  console.log(
    json ? JSON.stringify({ file, ...report }, null, 2) : `\n${file}\n${formatReport(report)}`,
  );
}
process.exit(failed ? 1 : 0);
