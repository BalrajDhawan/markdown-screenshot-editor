import { EventEmitter } from 'node:events';

export interface AppEvents {
  'document:saved': { documentId: string };
  'image:edited': { imageId: string; documentId: string | null };
}

/** Small typed wrapper so services can react to each other without direct coupling. */
export class EventBus {
  private readonly emitter = new EventEmitter();

  on<K extends keyof AppEvents>(event: K, listener: (payload: AppEvents[K]) => void): void {
    this.emitter.on(event, listener);
  }

  emit<K extends keyof AppEvents>(event: K, payload: AppEvents[K]): void {
    this.emitter.emit(event, payload);
  }
}
