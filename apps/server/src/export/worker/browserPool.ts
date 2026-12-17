import { chromium, type Browser } from 'playwright';

/**
 * One long-lived Chromium. If it crashes or disconnects it is relaunched on the
 * next request; jobs that were using it fail as transient and get retried.
 */
export class BrowserPool {
  private browser: Browser | null = null;
  private launching: Promise<Browser> | null = null;
  private closed = false;

  async get(): Promise<Browser> {
    if (this.browser?.isConnected()) return this.browser;
    if (!this.launching) {
      this.launching = chromium
        .launch({ args: ['--font-render-hinting=none', '--disable-gpu', '--no-first-run'] })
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
