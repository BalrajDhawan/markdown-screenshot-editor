import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { loadConfig, type AppConfig } from '../src/config.js';
import { createContext, type AppContext, type ContextOverrides } from '../src/context.js';
import { buildApp } from '../src/app.js';
import { exportRoutes } from '../src/routes/exports.js';
import { importRoutes } from '../src/routes/imports.js';
import { versionRoutes } from '../src/routes/versions.js';

export async function createTestApp(
  overrides: Partial<AppConfig> = {},
  contextOverrides: ContextOverrides = {},
) {
  const dataDir = mkdtempSync(join(tmpdir(), 'mse-test-'));
  const config = { ...loadConfig(), dataDir, seedSamples: false, ...overrides };
  const ctx: AppContext = createContext(config, contextOverrides);
  const app = await buildApp(ctx, { routes: [exportRoutes, versionRoutes, importRoutes] });
  return {
    ctx,
    app,
    async close() {
      await app.close();
      await ctx.stop();
      rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export function pngBytes(width: number, height: number, color = '#4C5D44'): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: color } })
    .png()
    .toBuffer();
}

export function multipart(
  fields: Record<string, string>,
  file: { name: string; type: string; data: Buffer },
) {
  const boundary = '----mse-test-boundary';
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`),
    );
  }
  parts.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`,
    ),
    file.data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  );
  return {
    payload: Buffer.concat(parts),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}
