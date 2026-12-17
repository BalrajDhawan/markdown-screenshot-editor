import { useEffect, useRef, useState } from 'react';
import type { DocumentSummary } from '@mse/shared';
import { documentsApi } from '../api/documents';
import { documentsStore, refreshDocuments, removeDocumentLocally, upsertDocument } from '../lib/documentsStore';
import { documentPath, navigate } from '../lib/router';
import { useStore } from '../lib/store';
import { relativeTime } from '../lib/time';
import { shortcut } from '../lib/platform';
import { Icon } from './Icon';
import { toast } from './toasts';
import './sidebar.css';

export function Sidebar({ activeId, onCreate }: { activeId: string | null; onCreate: () => void }) {
  const { items, query, error } = useStore(documentsStore);
  const [search, setSearch] = useState(query);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handle = setTimeout(() => void refreshDocuments(search), 150);
    return () => clearTimeout(handle);
  }, [search]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <aside className="sidebar" aria-label="Documents">
      <div className="sidebar-brand">
        <span className="brand-mark" aria-hidden="true" />
        <span className="brand-name">Pages</span>
      </div>
      <button className="btn btn-primary sidebar-new" onClick={onCreate} title={`New document (${shortcut('Mod+Alt+N')})`}>
        <Icon name="plus" /> New document
      </button>
      <label className="sidebar-search">
        <Icon name="search" />
        <span className="sr-only">Search documents</span>
        <input
          ref={searchRef}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
          placeholder="Search"
          type="search"
        />
        <span className="kbd">{shortcut('Mod+Shift+F')}</span>
      </label>
      <div className="sidebar-list" role="list">
        {items === null && !error && <ListSkeleton />}
        {error && <p className="sidebar-empty">Could not load documents. {error}</p>}
        {items?.length === 0 && (
          <p className="sidebar-empty">{query ? `No documents match “${query}”.` : 'No documents yet.'}</p>
        )}
        {items?.map((doc) => <DocumentRow key={doc.id} doc={doc} active={doc.id === activeId} />)}
      </div>
    </aside>
  );
}

function ListSkeleton() {
  return (
    <div className="sidebar-skeleton" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="sidebar-skeleton-row">
          <div className="skeleton" style={{ width: '70%', height: 12 }} />
          <div className="skeleton" style={{ width: '40%', height: 10, marginTop: 8 }} />
        </div>
      ))}
    </div>
  );
}

function DocumentRow({ doc, active }: { doc: DocumentSummary; active: boolean }) {
  const [renaming, setRenaming] = useState(false);

  const remove = async () => {
    removeDocumentLocally(doc.id);
    if (active) navigate('/');
    try {
      await documentsApi.remove(doc.id);
      toast(`Deleted “${doc.title}”`, {
        durationMs: 8000,
        action: {
          label: 'Undo',
          run: async () => {
            const restored = await documentsApi.restore(doc.id);
            upsertDocument(restored, doc.excerpt);
            navigate(documentPath(doc.id));
          },
        },
      });
    } catch (err) {
      toast(`Could not delete: ${(err as Error).message}`, { tone: 'error' });
      void refreshDocuments();
    }
  };

  const rename = async (title: string) => {
    setRenaming(false);
    const trimmed = title.trim();
    if (!trimmed || trimmed === doc.title) return;
    try {
      upsertDocument(await documentsApi.rename(doc.id, trimmed), doc.excerpt);
    } catch (err) {
      toast(`Could not rename: ${(err as Error).message}`, { tone: 'error' });
    }
  };

  return (
    <div role="listitem" className={`doc-row${active ? ' is-active' : ''}`}>
      {renaming ? (
        <input
          className="input doc-row-rename"
          defaultValue={doc.title}
          autoFocus
          aria-label="Document title"
          onFocus={(e) => e.target.select()}
          onBlur={(e) => void rename(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setRenaming(false);
          }}
        />
      ) : (
        <a
          className="doc-row-link"
          href={documentPath(doc.id)}
          aria-current={active ? 'page' : undefined}
          onClick={(e) => {
            e.preventDefault();
            navigate(documentPath(doc.id));
          }}
          onDoubleClick={() => setRenaming(true)}
        >
          <span className="doc-row-title">{doc.title}</span>
          <span className="doc-row-meta">{relativeTime(doc.updatedAt)}</span>
        </a>
      )}
      {!renaming && (
        <div className="doc-row-actions">
          <button className="icon-btn" title="Rename" aria-label={`Rename ${doc.title}`} onClick={() => setRenaming(true)}>
            <Icon name="pencil" size={14} />
          </button>
          <button className="icon-btn" title="Delete" aria-label={`Delete ${doc.title}`} onClick={() => void remove()}>
            <Icon name="trash" size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
