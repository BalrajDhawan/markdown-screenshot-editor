import { join } from 'node:path';
import type { AppConfig } from './config.js';
import { openDatabase, type Db } from './db/connection.js';
import { DocumentRepository } from './db/documents.js';
import { AssetRepository, ImageRepository } from './db/images.js';
import { MetaRepository } from './db/meta.js';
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
}

export function fontFiles(config: AppConfig): string[] {
  return ['Inter-Variable.ttf', 'Inter-Italic-Variable.ttf'].map((f) => join(config.fontsDir, f));
}

export function createContext(config: AppConfig): AppContext {
  const db = openDatabase(join(config.dataDir, 'app.db'));
  const events = new EventBus();
  const assets = new AssetStore(join(config.dataDir, 'assets'), new AssetRepository(db));
  const documents = new DocumentService(new DocumentRepository(db), events);
  const images = new ImageService(new ImageRepository(db), assets, events);
  return {
    config,
    db,
    events,
    meta: new MetaRepository(db),
    assets,
    documents,
    images,
    imports: new ImportService(documents, images),
    flattener: new ImageFlattener(join(config.dataDir, 'cache', 'flat'), fontFiles(config)),
  };
}
