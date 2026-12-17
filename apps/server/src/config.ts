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
 * Memory available to this process: the tightest cgroup limit on its own
 * cgroup or any ancestor (v2 or v1), otherwise physical memory. Containers
 * report the host's memory in os.totalmem(), so the cgroup is what matters.
 */
export function memoryLimitBytes(): number {
  const total = totalmem();
  const limits = cgroupMemoryFiles()
    .map(readLimit)
    .filter((v): v is number => v !== null && v < total);
  return Math.min(total, ...limits);
}

/** Candidate limit files: each ancestor of this process's cgroup, plus the mount roots. */
function cgroupMemoryFiles(): string[] {
  const files = ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes'];
  let lines: string[];
  try {
    lines = readFileSync('/proc/self/cgroup', 'utf8').split('\n');
  } catch {
    return files; // No /proc (macOS, Windows): only the roots, which will not exist either.
  }
  for (const line of lines) {
    const [, controllers, path] = line.split(':');
    if (path === undefined) continue;
    const v2 = controllers === '';
    if (!v2 && !controllers?.split(',').includes('memory')) continue;
    for (let dir = path; dir && dir !== '/'; dir = dir.slice(0, dir.lastIndexOf('/')) || '/') {
      files.push(
        v2
          ? join('/sys/fs/cgroup', dir, 'memory.max')
          : join('/sys/fs/cgroup/memory', dir, 'memory.limit_in_bytes'),
      );
    }
  }
  return files;
}

function readLimit(file: string): number | null {
  try {
    const value = Number(readFileSync(file, 'utf8').trim()); // "max" (unlimited) parses as NaN
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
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
