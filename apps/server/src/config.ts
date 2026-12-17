import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root, valid both for `src/` (tsx) and `dist/` (built) layouts. */
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const isBuilt = fileURLToPath(import.meta.url).includes(`${sep}dist${sep}`);

function intFromEnv(name: string, fallback: number, allowZero = false): number {
  const raw = process.env[name];
  const value = raw === undefined ? NaN : Number.parseInt(raw, 10);
  return Number.isFinite(value) && (value > 0 || (allowZero && value === 0)) ? value : fallback;
}

export interface AppConfig {
  port: number;
  host: string;
  dataDir: string;
  samplesDir: string;
  webDistDir: string;
  fontsDir: string;
  printCssPath: string;
  exportWorkerEntry: string;
  seedSamples: boolean;
  maxUploadBytes: number;
  /** Uploads above this many pixels are refused (bounds export memory). */
  maxImagePixels: number;
  export: {
    concurrency: number;
    jobTimeoutMs: number;
    maxQueued: number;
    /** Print resolution cap for screenshots (dpi at printed size). Lower it on small machines. */
    maxDpi: number;
    /** Close the idle browser after this long (0 = keep it running). Frees memory on small hosts. */
    browserIdleMs: number;
    /** libvips threads for image preparation in the worker (0 = library default). */
    imageThreads: number;
    /** Token bucket per client: burst size and refill per second. */
    rateBurst: number;
    rateRefillPerSec: number;
  };
  versions: {
    idleMs: number;
    maxIntervalMs: number;
  };
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    port: intFromEnv('PORT', 3000),
    host: process.env.HOST ?? '0.0.0.0',
    dataDir: resolve(process.env.DATA_DIR ?? resolve(repoRoot, 'data')),
    samplesDir: resolve(process.env.SAMPLES_DIR ?? resolve(repoRoot, 'samples')),
    webDistDir: resolve(repoRoot, 'apps/web/dist'),
    fontsDir: resolve(repoRoot, 'packages/shared/fonts'),
    printCssPath: resolve(repoRoot, 'apps/server/assets/print.css'),
    exportWorkerEntry: isBuilt
      ? resolve(repoRoot, 'apps/server/dist/export-worker.js')
      : resolve(repoRoot, 'apps/server/src/export/worker/main.ts'),
    seedSamples: process.env.SEED_SAMPLES !== '0',
    maxUploadBytes: intFromEnv('MAX_UPLOAD_MB', 25) * 1024 * 1024,
    maxImagePixels: intFromEnv('MAX_IMAGE_MEGAPIXELS', 50) * 1_000_000,
    export: {
      concurrency: intFromEnv('EXPORT_CONCURRENCY', 3),
      jobTimeoutMs: intFromEnv('EXPORT_TIMEOUT_MS', 90_000),
      maxQueued: intFromEnv('EXPORT_MAX_QUEUED', 200),
      maxDpi: intFromEnv('EXPORT_MAX_DPI', 600),
      browserIdleMs: intFromEnv('EXPORT_BROWSER_IDLE_MS', 5 * 60_000, true),
      imageThreads: intFromEnv('EXPORT_IMAGE_THREADS', 0, true),
      rateBurst: intFromEnv('EXPORT_RATE_BURST', 30),
      rateRefillPerSec: intFromEnv('EXPORT_RATE_PER_SEC', 1),
    },
    versions: {
      idleMs: intFromEnv('VERSION_IDLE_MS', 30_000),
      maxIntervalMs: intFromEnv('VERSION_MAX_INTERVAL_MS', 5 * 60_000),
    },
    ...overrides,
  };
}
