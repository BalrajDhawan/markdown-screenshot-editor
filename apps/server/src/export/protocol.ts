import type { ExportSnapshot } from './snapshot.js';

/** Messages between the API process and the export worker process (Node IPC). */

export interface WorkerSettings {
  assetsDir: string;
  fontsDir: string;
  printCssPath: string;
  concurrency: number;
  jobTimeoutMs: number;
  maxDpi: number;
  browserIdleMs: number;
  imageThreads: number;
}

export interface RenderRequest {
  type: 'render';
  jobId: string;
  cacheKey: string;
  snapshot: ExportSnapshot;
  outputPath: string;
}

export type ToWorker = RenderRequest | { type: 'shutdown' };

export type FromWorker =
  | { type: 'ready' }
  | { type: 'progress'; jobId: string; progress: number }
  | { type: 'done'; jobId: string; pageCount: number; bytes: number }
  | { type: 'failed'; jobId: string; error: string; transient: boolean };
