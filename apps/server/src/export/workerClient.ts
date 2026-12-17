import { fork, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import type { RenderBackend } from './exportQueue.js';
import type { FromWorker, RenderRequest, WorkerSettings } from './protocol.js';

/**
 * Supervises the export worker process: starts it, forwards render requests,
 * and restarts it (with backoff) if it exits unexpectedly. Listeners get
 * `message` events and a `crashed` event so in-flight jobs can be retried.
 */
export class ExportWorkerClient
  extends EventEmitter<{ message: [FromWorker]; crashed: [] }>
  implements RenderBackend
{
  private child: ChildProcess | null = null;
  private stopping = false;
  private restarts = 0;

  constructor(
    private readonly entry: string,
    private readonly settings: WorkerSettings,
  ) {
    super();
  }

  start(): void {
    this.stopping = false;
    const child = fork(this.entry, [], {
      env: { ...process.env, EXPORT_WORKER_SETTINGS: JSON.stringify(this.settings) },
      serialization: 'advanced',
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    child.on('message', (message: FromWorker) => {
      if (message.type === 'ready') this.restarts = 0;
      this.emit('message', message);
    });
    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      this.child = null;
      if (this.stopping) return;
      console.error(
        `Export worker exited (code ${code ?? '-'}, signal ${signal ?? '-'}); restarting`,
      );
      this.emit('crashed');
      const delay = Math.min(10_000, 500 * 2 ** this.restarts++);
      setTimeout(() => !this.stopping && this.start(), delay);
    });
    this.child = child;
  }

  onMessage(listener: (message: FromWorker) => void): void {
    this.on('message', listener);
  }

  onCrash(listener: () => void): void {
    this.on('crashed', listener);
  }

  get available(): boolean {
    return this.child?.connected === true;
  }

  render(request: RenderRequest): boolean {
    if (!this.child?.connected) return false;
    this.child.send(request);
    return true;
  }

  async stop(): Promise<void> {
    this.stopping = true;
    const child = this.child;
    if (!child) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 5000);
      child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      if (child.connected) child.send({ type: 'shutdown' });
      else child.kill();
    });
    this.child = null;
  }
}
