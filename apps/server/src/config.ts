import { readFileSync } from 'node:fs';
import { totalmem } from 'node:os';
import { join, resolve, sep } from 'node:path';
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
  /** True on small hosts (< 1.5 GB, detected or LOW_MEMORY=1): export defaults are scaled down. */
  lowMemory: boolean;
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

/**
 * Memory available to this process: its cgroup limit (v2 or v1) when it has
 * one, otherwise physical memory. Containers report the host's memory in
 * os.totalmem(), so the cgroup is the number that matters there.
 */
export function memoryLimitBytes(): number {
  const total = totalmem();
  try {
    for (const line of readFileSync('/proc/self/cgroup', 'utf8').split('\n')) {
      const [, controllers, path] = line.split(':');
      if (path === undefined) continue;
      const file =
        controllers === ''
          ? join('/sys/fs/cgroup', path, 'memory.max')
          : controllers?.split(',').includes('memory')
            ? join('/sys/fs/cgroup/memory', path, 'memory.limit_in_bytes')
            : null;
      if (!file) continue;
      const value = Number(readFileSync(file, 'utf8').trim());
      if (Number.isFinite(value) && value > 0 && value < total) return value;
    }
  } catch {
    // No cgroup information (macOS, Windows, or restricted /proc): use physical memory.
  }
  return total;
}

/** Below this, export defaults switch to the low-memory profile (one page, 300 dpi, ...). */
const LOW_MEMORY_BYTES = 1.5 * 1024 * 1024 * 1024;

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  // Small hosts (e.g. a 512 MB container) get safe defaults without any configuration;
  // explicit environment variables always win.
  const lowMemory =
    process.env.LOW_MEMORY === '1' ||
    (process.env.LOW_MEMORY !== '0' && memoryLimitBytes() < LOW_MEMORY_BYTES);
  return {
    lowMemory,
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
    maxImagePixels: intFromEnv('MAX_IMAGE_MEGAPIXELS', lowMemory ? 20 : 50) * 1_000_000,
    export: {
      concurrency: intFromEnv('EXPORT_CONCURRENCY', lowMemory ? 1 : 3),
      jobTimeoutMs: intFromEnv('EXPORT_TIMEOUT_MS', lowMemory ? 300_000 : 90_000),
      maxQueued: intFromEnv('EXPORT_MAX_QUEUED', lowMemory ? 100 : 200),
      maxDpi: intFromEnv('EXPORT_MAX_DPI', lowMemory ? 300 : 600),
      browserIdleMs: intFromEnv('EXPORT_BROWSER_IDLE_MS', lowMemory ? 120_000 : 5 * 60_000, true),
      imageThreads: intFromEnv('EXPORT_IMAGE_THREADS', lowMemory ? 1 : 0, true),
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
