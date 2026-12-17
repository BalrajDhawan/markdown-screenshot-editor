import type { ExportJob } from '@mse/shared';
import { ApiError } from '../api/client';
import { exportsApi } from '../api/exports';
import { toast } from '../components/toasts';
import { createStore } from '../lib/store';

const STORAGE_KEY = 'mse.exports';
const KEEP = 8;

/** Export jobs started from this browser, newest first. Survives reloads. */
export const exportStore = createStore<ExportJob[]>([]);
let pollTimer: ReturnType<typeof setTimeout> | null = null;

const isActive = (job: ExportJob) => job.status === 'queued' || job.status === 'running';

function persist(jobs: ExportJob[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(jobs.map((j) => j.id)));
}

function setJobs(jobs: ExportJob[]): void {
  // Keep every job still in progress; only old finished ones fall off the list.
  const finished = jobs.filter((j) => !isActive(j));
  const keepFinished = new Set(
    finished.slice(0, Math.max(0, KEEP - (jobs.length - finished.length))),
  );
  const trimmed = jobs.filter((j) => isActive(j) || keepFinished.has(j));
  exportStore.set(trimmed);
  persist(trimmed);
  schedulePoll();
}

/** Restore jobs from a previous visit (e.g. an export still running after a reload). */
export async function restoreExports(): Promise<void> {
  try {
    const ids = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as string[];
    if (!ids.length) return;
    const jobs = await exportsApi.list(ids);
    setJobs(
      ids.map((id) => jobs.find((j) => j.id === id)).filter((j): j is ExportJob => Boolean(j)),
    );
  } catch {
    // Not critical; the tray simply starts empty.
  }
}

/**
 * Flush pending edits first so the export captures what the user sees, then
 * enqueue. Returns immediately; the tray tracks progress.
 */
export async function startExport(documentId: string, flush: () => Promise<void>): Promise<void> {
  try {
    await flush();
    const job = await exportsApi.start(documentId);
    setJobs([job, ...exportStore.get().filter((j) => j.id !== job.id)]);
    if (job.status === 'done') notifyReady(job);
  } catch (err) {
    const message = err instanceof ApiError ? err.message : (err as Error).message;
    toast(`Export not started: ${message}`, { tone: 'error' });
  }
}

export function dismissExport(id: string): void {
  setJobs(exportStore.get().filter((j) => j.id !== id));
}

function notifyReady(job: ExportJob): void {
  toast(`PDF ready: ${job.documentTitle}`, {
    tone: 'success',
    durationMs: 8000,
    action: { label: 'Download', run: () => download(job) },
  });
}

export function download(job: ExportJob): void {
  if (!job.downloadUrl) return;
  const a = document.createElement('a');
  a.href = job.downloadUrl;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function schedulePoll(): void {
  if (pollTimer || !exportStore.get().some(isActive)) return;
  pollTimer = setTimeout(() => void poll(), 700);
}

async function poll(): Promise<void> {
  pollTimer = null;
  const current = exportStore.get();
  const active = current.filter(isActive);
  if (!active.length) return;
  try {
    const updates = await exportsApi.list(active.map((j) => j.id));
    const byId = new Map(updates.map((j) => [j.id, j]));
    const finished = active
      .map((j) => byId.get(j.id))
      .filter((j): j is ExportJob => j?.status === 'done');
    const failed = active
      .map((j) => byId.get(j.id))
      .filter((j): j is ExportJob => j?.status === 'failed');
    if (finished.length === 1) notifyReady(finished[0]!);
    else if (finished.length > 1)
      toast(`${finished.length} PDFs are ready in the export tray.`, { tone: 'success' });
    if (failed.length)
      toast(`Export failed: ${failed[0]!.error ?? 'unknown error'}`, { tone: 'error' });
    setJobs(exportStore.get().map((j) => byId.get(j.id) ?? j));
  } catch {
    schedulePoll();
  }
}
