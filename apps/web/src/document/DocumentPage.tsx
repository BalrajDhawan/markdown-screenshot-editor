import { useEffect, useState } from 'react';
import type { DocumentDetail } from '@mse/shared';
import { ApiError } from '../api/client';
import { documentsApi } from '../api/documents';
import { readWal } from '../persistence/wal';
import { DocumentWorkspace } from './DocumentWorkspace';
import { reconcile, type Recovery } from './reconcile';
import './document-page.css';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; doc: DocumentDetail; initialMarkdown: string; recovery: Recovery };

/** Loads a document, reconciles it with any locally buffered edits, then shows the workspace. */
export function DocumentPage({ documentId }: { documentId: string }) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    documentsApi
      .get(documentId)
      .then((doc) => {
        if (!cancelled) setLoad({ kind: 'ready', doc, ...reconcile(doc, readWal(documentId)) });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof ApiError && err.status === 404) setLoad({ kind: 'missing' });
        else setLoad({ kind: 'error', message: (err as Error).message });
      });
    return () => {
      cancelled = true;
    };
  }, [documentId]);

  switch (load.kind) {
    case 'loading':
      return <PageSkeleton />;
    case 'missing':
      return <Message title="This document does not exist." body="It may have been deleted." />;
    case 'error':
      return <Message title="Could not open this document." body={load.message} />;
    case 'ready':
      return (
        <DocumentWorkspace
          doc={load.doc}
          initialMarkdown={load.initialMarkdown}
          recovery={load.recovery}
        />
      );
  }
}

function PageSkeleton() {
  return (
    <div className="doc-page" aria-busy="true">
      <header className="topbar">
        <div className="skeleton" style={{ width: 240, height: 14 }} />
      </header>
      <div className="doc-scroll">
        <div className="doc-paper">
          <div className="skeleton" style={{ width: '60%', height: 34, marginBottom: 28 }} />
          {[92, 100, 84, 96, 70].map((w, i) => (
            <div
              key={i}
              className="skeleton"
              style={{ width: `${w}%`, height: 12, marginBottom: 14 }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function Message({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty-state">
      <h1>{title}</h1>
      <p>{body}</p>
    </div>
  );
}
