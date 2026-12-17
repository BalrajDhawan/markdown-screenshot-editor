#!/usr/bin/env node
/** Starts the built server on a fresh, temporary data directory (used by Playwright). */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = process.argv[2] ?? '3456';
const dataDir = mkdtempSync(join(tmpdir(), 'mse-e2e-'));
const server = spawn(process.execPath, ['apps/server/dist/index.js'], {
  env: {
    ...process.env,
    PORT: port,
    HOST: '127.0.0.1',
    DATA_DIR: dataDir,
    VERSION_IDLE_MS: '1500',
    LOG_LEVEL: 'warn',
  },
  stdio: 'inherit',
});
const cleanup = () => {
  server.kill('SIGTERM');
  setTimeout(() => rmSync(dataDir, { recursive: true, force: true }), 500);
};
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
server.on('exit', (code) => process.exit(code ?? 0));
