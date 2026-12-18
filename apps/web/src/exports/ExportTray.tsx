import type { ExportJob } from '@mse/shared';
import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { useStore } from '../lib/store';
import { relativeTime } from '../lib/time';
import { dismissExport, download, exportStore, restoreExports, startExport } from './exportStore';
import './export-tray.css';

/** Bottom-right tray: exports run in the background while the user keeps writing. */
export function ExportTray() {
  const jobs = useStore(exportStore);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => void restoreExports(), []);
  if (!jobs.length) return null;

  const active = jobs.filter((j) => j.status === 'queued' || j.status === 'running').length;
  return (
    <section className={`export-tray${collapsed ? ' is-collapsed' : ''}`} aria-label="PDF exports">
      <header className="export-tray-header">
        <button
          className="export-tray-toggle"
          onClick={() => setCollapsed((c) => !c)}
          aria-expanded={!collapsed}
        >
          <Icon name="download" size={14} />
          <span>{active ? `Exporting ${active} PDF${active > 1 ? 's' : ''}…` : 'Exports'}</span>
          <Icon name="chevronDown" size={14} className="export-tray-chevron" />
        </button>
      </header>
      {!collapsed && (
        <ul className="export-list">
          {jobs.map((job) => (
            <ExportRow key={job.id} job={job} />
          ))}
        </ul>
      )}
    </section>
  );
}

function statusText(job: ExportJob): string {
  switch (job.status) {
    case 'queued':
      return job.queuePosition ? `Queued · position ${job.queuePosition}` : 'Queued';
    case 'running':
      return `Rendering · ${Math.round(job.progress * 100)}%`;
    case 'done':
      return job.fromCache
        ? 'Ready · unchanged since last export'
        : `Ready · ${relativeTime(job.finishedAt ?? job.createdAt)}`;
    case 'failed':
      return job.error ?? 'Failed';
  }
}

function ExportRow({ job }: { job: ExportJob }) {
  const busy = job.status === 'queued' || job.status === 'running';
  return (
    <li className={`export-row is-${job.status}`} data-export-id={job.id}>
      <div className="export-row-main">
        <span className="export-row-title" title={job.documentTitle}>
          {job.documentTitle}
        </span>
        <span className="export-row-status" role="status">
          {statusText(job)}
        </span>
        {busy && (
          <div
            className="export-progress"
            role="progressbar"
            aria-valuenow={Math.round(job.progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              style={{ width: `${Math.max(job.status === 'queued' ? 2 : 6, job.progress * 100)}%` }}
            />
          </div>
        )}
      </div>
      {job.status === 'done' && (
        <button className="btn btn-sm btn-secondary" onClick={() => download(job)}>
          Download
        </button>
      )}
      {job.status === 'failed' && (
        <button
          className="btn btn-sm btn-outline"
          onClick={() => void startExport(job.documentId, async () => {})}
        >
          Retry
        </button>
      )}
      {!busy && (
        <button
          className="icon-btn"
          aria-label="Dismiss"
          title="Dismiss"
          onClick={() => dismissExport(job.id)}
        >
          <Icon name="close" size={14} />
        </button>
      )}
    </li>
  );
}
