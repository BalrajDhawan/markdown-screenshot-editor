import { useCallback, useEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type { DocumentDetail, ImageRecord, Version } from '@mse/shared';
import { docToMarkdown, markdownToDoc } from '@mse/shared/markdown';
import { documentsApi } from '../api/documents';
import { versionsApi } from '../api/versions';
import { toast } from '../components/toasts';
import { DocumentEditor } from '../editor/DocumentEditor';
import { startExport } from '../exports/exportStore';
import { HistoryPanel } from '../history/HistoryPanel';
import { VersionPreview } from '../history/VersionPreview';
import { upsertDocument } from '../lib/documentsStore';
import { getImageRecord, primeImageRecord } from '../lib/imageStore';
import { useStore } from '../lib/store';
import { DocumentSync } from '../persistence/documentSync';
import { clearWal } from '../persistence/wal';
import { ScreenshotEditor } from '../screenshot/ScreenshotEditor';
import { DocumentTopBar } from './DocumentTopBar';
import { ConflictBanner, StaleDraftBanner } from './RecoveryBanners';
import type { Recovery } from './reconcile';
import { useDocumentShortcuts } from './useDocumentShortcuts';

interface Props {
  doc: DocumentDetail;
  initialMarkdown: string;
  recovery: Recovery;
}

/**
 * One open document: editor, autosave, screenshot editor overlay, version
 * history and export. Owns the DocumentSync instance for the document.
 */
export function DocumentWorkspace({ doc, initialMarkdown, recovery }: Props) {
  const editorRef = useRef<Editor | null>(null);
  const [meta, setMeta] = useState(doc);
  const [staleDraft, setStaleDraft] = useState(recovery.kind === 'stale' ? recovery.draft : null);
  // The record is captured when the overlay opens, so cache refreshes can never unmount it mid-edit.
  const [editingRecord, setEditingRecord] = useState<ImageRecord | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [previewVersion, setPreviewVersion] = useState<Version | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const refreshHistory = useCallback(() => setHistoryRefresh((n) => n + 1), []);
  const currentMarkdown = () =>
    editorRef.current ? docToMarkdown(editorRef.current.getJSON()) : initialMarkdown;

  const [sync] = useState(
    () =>
      new DocumentSync({
        documentId: doc.id,
        revision: doc.revision,
        savedMarkdown: doc.markdown,
        updatedAt: doc.updatedAt,
        getMarkdown: currentMarkdown,
        onSaved: (saved) => {
          setMeta(saved);
          upsertDocument(saved);
        },
        onLocalBufferUnavailable: () =>
          toast(
            'Browser storage is full: changes still save to the server, but are not buffered on this device.',
            { tone: 'error', durationMs: 10_000 },
          ),
        onRemoteChange: (remote) => {
          editorRef.current?.commands.setContent(markdownToDoc(remote.markdown), {
            emitUpdate: false,
          });
          setMeta(remote);
          upsertDocument(remote);
        },
      }),
  );
  const status = useStore(sync.status);

  useEffect(() => () => sync.destroy(), [sync]);

  useEffect(() => {
    document.title = `${meta.title} · Pages`;
    return () => {
      document.title = 'Pages';
    };
  }, [meta.title]);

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

  const openImageEditor = useCallback((imageId: string) => {
    const record = getImageRecord(imageId);
    if (!record) return;
    // The document is read-only while the overlay is open: no keystroke can reach it.
    editorRef.current?.commands.blur();
    editorRef.current?.setEditable(false);
    setEditingRecord(record);
  }, []);

  const closeImageEditor = useCallback(() => {
    setEditingRecord(null);
    editorRef.current?.setEditable(true);
    editorRef.current?.commands.focus();
  }, []);

  const exportPdf = useCallback(() => {
    // Hand focus straight back to the document: exporting never interrupts writing.
    editorRef.current?.commands.focus();
    void startExport(doc.id, () => sync.flush());
  }, [doc.id, sync]);

  const toggleHistory = () => {
    setHistoryOpen((open) => !open);
    setPreviewVersion(null);
  };

  useDocumentShortcuts({
    save: () => sync.flush().catch((err: Error) => toast(err.message, { tone: 'error' })),
    exportPdf,
    toggleHistory,
    escape: () => {
      if (!previewVersion) return false;
      setPreviewVersion(null);
      return true;
    },
  });

  const restoreVersion = async (versionId: string) => {
    try {
      await sync.flush();
      const { document, images, previousVersionId } = await versionsApi.restore(versionId);
      images.forEach(primeImageRecord);
      sync.adoptRemote(document);
      setPreviewVersion(null);
      refreshHistory();
      toast('Version restored. The previous state is saved in history.', {
        tone: 'success',
        durationMs: 10_000,
        action: { label: 'Undo', run: () => void restoreVersion(previousVersionId) },
      });
    } catch (err) {
      toast(`Could not restore: ${(err as Error).message}`, { tone: 'error' });
    }
  };

  /** The losing side of a conflict is saved as a version first, so nothing is discarded. */
  const loadOtherVersion = async () => {
    try {
      await versionsApi.create(doc.id, {
        markdown: currentMarkdown(),
        label: 'Your unsaved changes',
      });
      sync.takeTheirs();
      refreshHistory();
      toast('Loaded the other version. Your changes are kept in history.', { tone: 'success' });
    } catch (err) {
      toast(`Could not load the other version: ${(err as Error).message}`, { tone: 'error' });
    }
  };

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
    editorRef.current.commands.setContent(markdownToDoc(staleDraft.markdown), {
      emitUpdate: false,
    });
    setStaleDraft(null);
    sync.markDirty();
  };

  return (
    <div className="doc-page">
      <DocumentTopBar
        title={meta.title}
        status={status}
        historyOpen={historyOpen}
        onRename={(title) => void rename(title)}
        onToggleHistory={toggleHistory}
        onExport={exportPdf}
      />
      {status.kind === 'conflict' && (
        <ConflictBanner
          onKeepMine={() => void sync.keepMine()}
          onLoadOther={() => void loadOtherVersion()}
        />
      )}
      {staleDraft && (
        <StaleDraftBanner
          draft={staleDraft}
          onRestore={restoreDraft}
          onDiscard={() => {
            clearWal(doc.id);
            setStaleDraft(null);
          }}
        />
      )}

      <div className="doc-body">
        <div className="doc-main">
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
          {previewVersion && (
            <VersionPreview
              version={previewVersion}
              onRestore={(version) => restoreVersion(version.id)}
              onClose={() => setPreviewVersion(null)}
            />
          )}
        </div>
        {historyOpen && (
          <HistoryPanel
            documentId={doc.id}
            selectedId={previewVersion?.id ?? null}
            refreshKey={historyRefresh}
            onSelect={setPreviewVersion}
            onClose={() => {
              setHistoryOpen(false);
              setPreviewVersion(null);
            }}
            flush={() => sync.flush()}
          />
        )}
      </div>
      {editingRecord && (
        <ScreenshotEditor
          record={editingRecord}
          documentId={doc.id}
          onClose={closeImageEditor}
          onSaved={refreshHistory}
          beforeSave={() => sync.flush()}
        />
      )}
    </div>
  );
}
