#!/usr/bin/env node
/**
 * Load test: fire N concurrent export requests (half of them duplicates, to
 * exercise coalescing) while measuring the latency of document saves, which
 * stand in for "is the editor still responsive?". Every resulting PDF is
 * downloaded and checked for split images and orphaned headings.
 *
 *   npm run test:load                 # starts a temporary server (needs `npm run build`)
 *   BASE=http://localhost:3000 npm run test:load   # against a running server
 *   REQUESTS=12 TIMEOUT_MS=900000 ...              # fewer requests, longer wait (small hosts)
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkPdf } from './lib/pdfCheck.mjs';

const REQUESTS = Number(process.env.REQUESTS ?? 20);
const DISTINCT = Math.max(1, Math.floor(REQUESTS / 2));
const PORT = Number(process.env.PORT ?? 3399);
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS ?? 180_000);
let BASE = process.env.BASE;
let server;
let dataDir;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const percentile = (values, p) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
};
const ms = (n) => `${Math.round(n)} ms`;

async function json(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function startServer() {
  dataDir = mkdtempSync(join(tmpdir(), 'mse-load-'));
  BASE = `http://127.0.0.1:${PORT}`;
  server = spawn(process.execPath, ['apps/server/dist/index.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, LOG_LEVEL: 'warn' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 100; i++) {
    if (
      await fetch(`${BASE}/api/health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
    await sleep(200);
  }
  throw new Error('Server did not start (did you run `npm run build`?)');
}

/** Save the probe document repeatedly and record how long each save takes. */
function probeSaves(docId) {
  const latencies = [];
  let revision = 1;
  let running = true;
  const loop = (async () => {
    let n = 0;
    while (running) {
      const started = performance.now();
      const res = await json(`/api/documents/${docId}`, {
        method: 'PUT',
        body: JSON.stringify({ markdown: `# Probe\n\nEdit ${n++}\n`, baseRevision: revision }),
      });
      latencies.push(performance.now() - started);
      if (res.status === 200) revision = res.body.revision;
      await sleep(100);
    }
  })();
  return { latencies, stop: async () => ((running = false), await loop) };
}

async function main() {
  if (!BASE) await startServer();
  const { body: docs } = await json('/api/documents');
  const samples = await Promise.all(
    docs.slice(0, 3).map((d) => json(`/api/documents/${d.id}`).then((r) => r.body)),
  );
  if (!samples.length) throw new Error('No documents to export');

  // Distinct documents: the samples plus variants (same images, different text).
  const targets = [...samples];
  for (let i = targets.length; i < DISTINCT; i++) {
    const source = samples[i % samples.length];
    const { body } = await json('/api/documents', {
      method: 'POST',
      body: JSON.stringify({
        markdown: `${source.markdown}\n\nLoad test variant ${i} (${Date.now()}).\n`,
      }),
    });
    targets.push(body);
  }
  const probeDoc = (
    await json('/api/documents', {
      method: 'POST',
      body: JSON.stringify({ markdown: '# Probe\n' }),
    })
  ).body;

  const baseline = probeSaves(probeDoc.id);
  await sleep(2000);
  await baseline.stop();

  console.log(`Firing ${REQUESTS} concurrent exports over ${targets.length} distinct documents...`);
  const during = probeSaves(probeDoc.id);
  const t0 = performance.now();
  const submissions = await Promise.all(
    Array.from({ length: REQUESTS }, (_, i) =>
      json(`/api/documents/${targets[i % targets.length].id}/exports`, {
        method: 'POST',
        headers: { 'x-client-id': `load-client-${i % 4}` },
      }),
    ),
  );
  const accepted = submissions.filter((s) => s.status === 202).map((s) => s.body);
  const rejected = submissions.filter((s) => s.status !== 202);

  const finishedAt = new Map();
  let jobs = accepted;
  while (jobs.some((j) => j.status === 'queued' || j.status === 'running')) {
    if (performance.now() - t0 > TIMEOUT_MS) throw new Error('Timed out waiting for exports');
    await sleep(250);
    const ids = jobs.map((j) => j.id).join(',');
    jobs = (await json(`/api/exports?ids=${ids}`)).body;
    for (const j of jobs)
      if (j.status === 'done' && !finishedAt.has(j.id))
        finishedAt.set(j.id, performance.now() - t0);
  }
  const wall = performance.now() - t0;
  await during.stop();

  let checked = 0;
  const problems = [];
  for (const job of jobs.filter((j) => j.status === 'done')) {
    const res = await fetch(`${BASE}${job.downloadUrl}`);
    const report = await checkPdf(Buffer.from(await res.arrayBuffer()));
    checked++;
    if (!report.ok || report.pageCount < 1) problems.push({ job: job.id, report });
  }

  const done = jobs.filter((j) => j.status === 'done').length;
  const failed = jobs.filter((j) => j.status === 'failed');
  const completion = [...finishedAt.values()];
  const rows = [
    ['Export requests', String(REQUESTS)],
    ['Distinct documents', String(targets.length)],
    ['Accepted / rejected', `${accepted.length} / ${rejected.length}`],
    ['Completed / failed', `${done} / ${failed.length}`],
    [
      'PDFs checked (no split images, no orphaned headings)',
      `${checked - problems.length} / ${checked}`,
    ],
    ['Wall time for all exports', ms(wall)],
    [
      'Time to complete, p50 / p95',
      `${ms(percentile(completion, 50))} / ${ms(percentile(completion, 95))}`,
    ],
    [
      'Save latency before load, p50 / p95 / max',
      `${ms(percentile(baseline.latencies, 50))} / ${ms(percentile(baseline.latencies, 95))} / ${ms(Math.max(...baseline.latencies))}`,
    ],
    [
      'Save latency during load, p50 / p95 / max',
      `${ms(percentile(during.latencies, 50))} / ${ms(percentile(during.latencies, 95))} / ${ms(Math.max(...during.latencies))}`,
    ],
    ['Saves measured during load', String(during.latencies.length)],
  ];
  console.log('\n| Metric | Result |\n| --- | --- |');
  for (const [k, v] of rows) console.log(`| ${k} | ${v} |`);

  const ok =
    rejected.length === 0 && failed.length === 0 && problems.length === 0 && done === REQUESTS;
  if (!ok) {
    console.error(
      '\nLOAD TEST FAILED',
      JSON.stringify({ rejected, failed, problems }, null, 2).slice(0, 4000),
    );
  } else {
    console.log('\nAll exports completed and passed the PDF checks.');
  }
  return ok;
}

main()
  .then((ok) => (process.exitCode = ok ? 0 : 1))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    server?.kill('SIGTERM');
    if (dataDir) setTimeout(() => rmSync(dataDir, { recursive: true, force: true }), 500);
  });
