import { useCallback, useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type { DocumentDetail } from '@mse/shared';
import { docToMarkdown, markdownToDoc } from '@mse/shared/markdown';
import { ApiError } from './api/client';
import { documentsApi } from './api/documents';
import { Icon } from './components/Icon';
import { SaveIndicator } from './components/SaveIndicator';
import { toast } from './components/toasts';
import { DocumentEditor } from './editor/DocumentEditor';
import { TitleField } from './components/TitleField';
import { upsertDocument } from './lib/documentsStore';
import { getImageRecord } from './lib/imageStore';
import { ScreenshotEditor } from './screenshot/ScreenshotEditor';
import { startExport } from './exports/exportStore';
import { shortcut } from './lib/platform';
import { useStore } from './lib/store';
import { DocumentSync } from './persistence/documentSync';
import { clearWal, readWal, type WalEntry } from './persistence/wal';
import './document-page.css';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; doc: DocumentDetail; initialMarkdown: string; recovery: Recovery };

type Recovery = { kind: 'none' } | { kind: 'resumed' } | { kind: 'stale'; draft: WalEntry };

/** Decide what to show given the server copy and any locally buffered edits. */
function reconcile(doc: DocumentDetail, wal: WalEntry | null): { initialMarkdown: string; recovery: Recovery } {
  if (!wal || wal.markdown === doc.markdown) {
    if (wal) clearWal(doc.id);
    return { initialMarkdown: doc.markdown, recovery: { kind: 'none' } };
  }
  if (wal.baseRevision === doc.revision) return { initialMarkdown: wal.markdown, recovery: { kind: 'resumed' } };
  return { initialMarkdown: doc.markdown, recovery: { kind: 'stale', draft: wal } };
}

export function DocumentPage({ documentId }: { documentId: string }) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    documentsApi
      .get(documentId)
      .then((doc) => {
        if (cancelled) return;
        setLoad({ kind: 'ready', doc, ...reconcile(doc, readWal(documentId)) });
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

  if (load.kind === 'loading') return <PageSkeleton />;
  if (load.kind === 'missing') return <Message title="This document does not exist." body="It may have been deleted." />;
  if (load.kind === 'error') return <Message title="Could not open this document." body={load.message} />;
  return <LoadedDocument doc={load.doc} initialMarkdown={load.initialMarkdown} recovery={load.recovery} />;
}

function LoadedDocument({ doc, initialMarkdown, recovery }: { doc: DocumentDetail; initialMarkdown: string; recovery: Recovery }) {
  const editorRef = useRef<Editor | null>(null);
  const [meta, setMeta] = useState(doc);
  const [staleDraft, setStaleDraft] = useState(recovery.kind === 'stale' ? recovery.draft : null);
  const [sync] = useState(
    () =>
      new DocumentSync({
        documentId: doc.id,
        revision: doc.revision,
        savedMarkdown: doc.markdown,
        updatedAt: doc.updatedAt,
        getMarkdown: () => (editorRef.current ? docToMarkdown(editorRef.current.getJSON()) : initialMarkdown),
        onSaved: (saved) => {
          setMeta(saved);
          upsertDocument(saved);
        },
        onRemoteChange: (remote) => {
          editorRef.current?.commands.setContent(markdownToDoc(remote.markdown), { emitUpdate: false });
          setMeta(remote);
          upsertDocument(remote);
        },
      }),
  );
  const status = useStore(sync.status);
  const [editingImageId, setEditingImageId] = useState<string | null>(null);
  const editingRecord = editingImageId ? getImageRecord(editingImageId) : null;
  const openImageEditor = useCallback((imageId: string) => {
    editorRef.current?.commands.blur();
    setEditingImageId(imageId);
  }, []);

  useEffect(() => () => sync.destroy(), [sync]);

  const onReady = useCallback(
    (editor: Editor) => {
      editorRef.current = editor;
      if (recovery.kind === 'resumed') {
        sync.markDirty();
        toast('Restored changes that had not reached the server yet.', { tone: 'success' });
      }
    },
    [recovery, sync],
  );

  const exportPdf = useCallback(() => {
    // Hand focus straight back to the document: exporting never interrupts writing.
    editorRef.current?.commands.focus();
    void startExport(doc.id, () => sync.flush());
  }, [doc.id, sync]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        sync.flush().catch((err: Error) => toast(err.message, { tone: 'error' }));
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        exportPdf();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sync, exportPdf]);

  const rename = async (title: string) => {
    try {
      const renamed = await documentsApi.rename(doc.id, title);
      setMeta(renamed);
      upsertDocument(renamed);
    } catch (err) {
      toast(`Could not rename: ${(err as Error).message}`, { tone: 'error' });
    }
  };

  const restoreDraft = () => {
    if (!staleDraft || !editorRef.current) return;
    editorRef.current.commands.setContent(markdownToDoc(staleDraft.markdown), { emitUpdate: false });
    setStaleDraft(null);
    sync.markDirty();
  };

  return (
    <div className="doc-page">
      <header className="topbar">
        <TitleField title={meta.title} onRename={rename} />
        <SaveIndicator status={status} />
        <div className="topbar-spacer" />
        <button className="btn btn-primary" onClick={exportPdf} title={`Export as PDF (${shortcut('Mod+Shift+E')})`}>
          <Icon name="download" /> Export PDF
        </button>
      </header>

      {status.kind === 'conflict' && (
        <div className="banner banner-warn" role="alert">
          <Icon name="alert" />
          <span>This document was changed in another tab or window while you were editing.</span>
          <button className="btn btn-sm btn-outline" onClick={() => void sync.keepMine()}>
            Keep my version
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => sync.takeTheirs()}>
            Load the other version
          </button>
        </div>
      )}
      {staleDraft && (
        <div className="banner banner-warn" role="alert">
          <Icon name="alert" />
          <span>
            This device has unsaved changes from {new Date(staleDraft.savedAt).toLocaleString()} that were made before a
            newer version was saved elsewhere.
          </span>
          <button className="btn btn-sm btn-outline" onClick={restoreDraft}>
            Restore my draft
          </button>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => {
              clearWal(doc.id);
              setStaleDraft(null);
            }}
          >
            Discard
          </button>
        </div>
      )}

      <div className="doc-scroll">
        <article className="doc-paper">
          <DocumentEditor
            documentId={doc.id}
            initialMarkdown={initialMarkdown}
            onChange={() => sync.markDirty()}
            onReady={onReady}
            openImageEditor={openImageEditor}
          />
        </article>
      </div>
      {editingRecord && (
        <ScreenshotEditor
          record={editingRecord}
          documentId={doc.id}
          onClose={() => {
            setEditingImageId(null);
            editorRef.current?.commands.focus();
          }}
        />
      )}
    </div>
  );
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
            <div key={i} className="skeleton" style={{ width: `${w}%`, height: 12, marginBottom: 14 }} />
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
