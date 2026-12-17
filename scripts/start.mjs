#!/usr/bin/env node
/**
 * One-command start: install dependencies if missing, make sure Playwright's
 * Chromium is available, build if needed, then start the server on :3000.
 */
import { spawnSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

function step(message) {
  console.log(`\n> ${message}`);
}

function run(cmd, args) {
  const result = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', env: process.env });
  if (result.status !== 0) {
    console.error(`\nCommand failed: ${cmd} ${args.join(' ')}`);
    process.exit(result.status ?? 1);
  }
}

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 12)) {
  console.error(`Node.js 22.12 or newer is required (found ${process.versions.node}).`);
  process.exit(1);
}

if (!existsSync(join(root, 'node_modules', '.package-lock.json'))) {
  step('Installing dependencies (first run only)');
  run(npm, ['ci', '--no-audit', '--no-fund']);
}

const require = createRequire(join(root, 'apps/server/package.json'));
const { chromium } = require('playwright');
if (!existsSync(chromium.executablePath())) {
  step('Installing Playwright Chromium (first run only)');
  run(npx, ['playwright', 'install', 'chromium']);
}

/** Newest modification time of any file under `dir` (skipping build output). */
function newestMtime(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const path = join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestMtime(path) : statSync(path).mtimeMs);
  }
  return newest;
}

const builtMarkers = [
  join(root, 'apps/web/dist/index.html'),
  join(root, 'apps/server/dist/index.js'),
];
const builtAt = Math.min(...builtMarkers.map((p) => (existsSync(p) ? statSync(p).mtimeMs : 0)));
const sourcesAt = Math.max(
  ...['apps/web', 'apps/server', 'packages/shared'].map((d) => newestMtime(join(root, d))),
);
if (builtAt < sourcesAt || process.argv.includes('--rebuild')) {
  step('Building web app and server');
  run(npm, ['run', 'build']);
}

step(`Starting server on http://localhost:${process.env.PORT ?? 3000}`);
const server = spawn(process.execPath, [join(root, 'apps/server/dist/index.js')], {
  cwd: root,
  stdio: 'inherit',
  env: { NODE_ENV: 'production', ...process.env },
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('exit', (code) => process.exit(code ?? 0));
