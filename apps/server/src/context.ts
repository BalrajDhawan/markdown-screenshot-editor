import { join } from 'node:path';
import { FONT_FACES } from '@mse/shared';
import type { AppConfig } from './config.js';
import { openDatabase, type Db } from './db/connection.js';
import { DocumentRepository } from './db/documents.js';
import { AssetRepository, ImageRepository } from './db/images.js';
import { ExportJobRepository } from './db/exportJobs.js';
import { MetaRepository } from './db/meta.js';
import { VersionRepository } from './db/versions.js';
import { VersionScheduler } from './services/versionScheduler.js';
import { VersionService } from './services/versionService.js';
import { ExportQueue, type RenderBackend } from './export/exportQueue.js';
import { RateLimiter } from './export/rateLimit.js';
import { pipelineFingerprint } from './export/snapshot.js';
import { ExportWorkerClient } from './export/workerClient.js';
import { AssetStore } from './images/assetStore.js';
import { ImageFlattener } from './images/flatten.js';
import { DocumentService } from './services/documentService.js';
import { EventBus } from './services/events.js';
import { ImageService } from './services/imageService.js';
import { ImportService } from './services/importService.js';

/** Everything a request handler may need, wired once at startup. */
export interface AppContext {
  config: AppConfig;
  db: Db;
  events: EventBus;
  meta: MetaRepository;
  assets: AssetStore;
  documents: DocumentService;
  images: ImageService;
  imports: ImportService;
  flattener: ImageFlattener;
  exports: ExportQueue;
  versions: VersionService;
  /** Starts background machinery (export worker, queue recovery). */
  start(): void;
  /** Stops background machinery and closes the database. */
  stop(): Promise<void>;
}

export interface ContextOverrides {
  /** Replace the export worker process (tests). */
  renderBackend?: RenderBackend;
}

export function fontFiles(config: AppConfig): string[] {
  return FONT_FACES.filter((f) => f.family === 'Inter').map((f) => join(config.fontsDir, f.file));
}

export function createContext(config: AppConfig, overrides: ContextOverrides = {}): AppContext {
  const db = openDatabase(join(config.dataDir, 'app.db'));
  const events = new EventBus();
  const assets = new AssetStore(
    join(config.dataDir, 'assets'),
    new AssetRepository(db),
    config.maxImagePixels,
  );
  const documents = new DocumentService(new DocumentRepository(db), events);
  const images = new ImageService(new ImageRepository(db), assets, events);
  const versions = new VersionService(new VersionRepository(db), documents, images);
  const scheduler = new VersionScheduler(versions, config.versions);
  scheduler.attach(events);
  const worker = overrides.renderBackend
    ? null
    : new ExportWorkerClient(config.exportWorkerEntry, {
        assetsDir: join(config.dataDir, 'assets'),
        fontsDir: config.fontsDir,
        printCssPath: config.printCssPath,
        concurrency: config.export.concurrency,
        jobTimeoutMs: config.export.jobTimeoutMs,
        maxDpi: config.export.maxDpi,
        browserIdleMs: config.export.browserIdleMs,
        imageThreads: config.export.imageThreads,
      });
  const exports = new ExportQueue({
    repo: new ExportJobRepository(db),
    backend: overrides.renderBackend ?? worker!,
    cacheDir: join(config.dataDir, 'exports'),
    concurrency: config.export.concurrency,
    maxActive: config.export.maxQueued,
    limiter: new RateLimiter(config.export.rateBurst, config.export.rateRefillPerSec),
    pipelineFingerprint: pipelineFingerprint(config.printCssPath, { maxDpi: config.export.maxDpi }),
  });
  return {
    config,
    db,
    exports,
    versions,
    start() {
      scheduler.catchUp(documents.list().map((d) => d.id));
      worker?.start();
      exports.start();
    },
    async stop() {
      scheduler.stop();
      await worker?.stop();
      db.close();
    },
    events,
    meta: new MetaRepository(db),
    assets,
    documents,
    images,
    imports: new ImportService(documents, images),
    flattener: new ImageFlattener(join(config.dataDir, 'cache', 'flat'), fontFiles(config)),
  };
}
