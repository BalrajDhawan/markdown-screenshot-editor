import { chromium, type Browser } from 'playwright';

/**
 * Flags that keep Chromium lean and container-friendly: /dev/shm is tiny in
 * many containers, and no zygote, GPU process or background services are needed
 * for printing. Site isolation is off because pages only ever load one trusted
 * in-memory origin (all other requests are blocked), which saves a process per page.
 */
const CHROMIUM_ARGS = [
  '--font-render-hinting=none',
  '--disable-gpu',
  '--in-process-gpu',
  '--disable-site-isolation-trials',
  '--disable-features=site-per-process,Translate,MediaRouter,OptimizationHints',
  '--no-first-run',
  '--disable-dev-shm-usage',
  '--no-zygote',
  '--disable-extensions',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-default-apps',
  '--disable-sync',
  '--metrics-recording-only',
  '--mute-audio',
];

/**
 * One long-lived Chromium. If it crashes or disconnects it is relaunched on the
 * next request; jobs that were using it fail as transient and get retried.
 * With `idleMs`, the browser is closed after that long without jobs, which
 * matters on small hosts where an idle Chromium is most of the memory in use.
 */
export class BrowserPool {
  private browser: Browser | null = null;
  private launching: Promise<Browser> | null = null;
  private closed = false;
  private active = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly idleMs = 0) {}

  /** Run `task` with the browser; idle shutdown never happens while a task runs. */
  async use<T>(task: (browser: Browser) => Promise<T>): Promise<T> {
    this.active++;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    try {
      return await task(await this.get());
    } finally {
      this.active--;
      if (this.active === 0 && this.idleMs > 0) {
        this.idleTimer = setTimeout(() => void this.closeIdle(), this.idleMs);
      }
    }
  }

  private async closeIdle(): Promise<void> {
    if (this.active > 0 || !this.browser) return;
    const browser = this.browser;
    this.browser = null;
    await browser.close().catch(() => {});
  }

  async get(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    if (!this.launching) {
      this.launching = chromium
        .launch({ args: CHROMIUM_ARGS })
        .then((browser) => {
          browser.on('disconnected', () => {
            if (this.browser === browser) this.browser = null;
          });
          this.browser = browser;
          return browser;
        })
        .finally(() => {
          this.launching = null;
        });
    }
    const browser = await this.launching;
    if (this.closed) await browser.close();
    return browser;
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.idleTimer) clearTimeout(this.idleTimer);
    await this.browser?.close().catch(() => {});
    this.browser = null;
  }
}

/** Counting semaphore bounding concurrently open pages. */
export class Semaphore {
  private active = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
    try {
      return await task();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}
