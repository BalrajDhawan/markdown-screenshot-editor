import { useCallback, useEffect, useState } from 'react';
import { documentsApi } from './api/documents';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { Sidebar } from './components/Sidebar';
import { Toasts, toast } from './components/toasts';
import { DocumentPage } from './document/DocumentPage';
import { HomePage } from './HomePage';
import { ExportTray } from './exports/ExportTray';
import { refreshDocuments, upsertDocument } from './lib/documentsStore';
import { documentPath, navigate, useRoute } from './lib/router';
import { Icon } from './components/Icon';
import { shortcut } from './lib/platform';
import './app.css';

const SIDEBAR_KEY = 'mse.sidebarCollapsed';

export function App() {
  const route = useRoute();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem(SIDEBAR_KEY) === '1' || window.innerWidth < 900,
  );
  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((collapsed) => {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? '0' : '1');
      return !collapsed;
    });
  }, []);

  const createDocument = useCallback(async () => {
    try {
      const doc = await documentsApi.create();
      upsertDocument(doc);
      navigate(documentPath(doc.id));
    } catch (err) {
      toast(`Could not create a document: ${(err as Error).message}`, { tone: 'error' });
    }
  }, []);

  useEffect(() => {
    void refreshDocuments();
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.altKey && e.code === 'KeyN') {
        e.preventDefault();
        void createDocument();
      } else if (mod && e.key === '/') {
        e.preventDefault();
        setShowShortcuts((open) => !open);
      } else if (mod && e.key === '\\') {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [createDocument, toggleSidebar]);

  const activeId = route.name === 'document' ? route.id : null;

  // On narrow screens the sidebar overlays the page: close it when a document is picked
  // (even the one already open) or when the page behind it is tapped.
  const isNarrow = () => window.matchMedia('(max-width: 700px)').matches;
  useEffect(() => {
    if (activeId && isNarrow()) setSidebarCollapsed(true);
  }, [activeId]);

  return (
    <div className={`app${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      {!sidebarCollapsed && (
        <>
          <div
            className="sidebar-overlay-host"
            onClick={(e) => {
              if (isNarrow() && (e.target as Element).closest('.doc-row-link'))
                setSidebarCollapsed(true);
            }}
          >
            <Sidebar
              activeId={activeId}
              onCreate={() => void createDocument()}
              onShowShortcuts={() => setShowShortcuts(true)}
            />
          </div>
          <div
            className="sidebar-backdrop"
            aria-hidden="true"
            onClick={() => setSidebarCollapsed(true)}
          />
        </>
      )}
      <button
        className="sidebar-toggle icon-btn"
        onClick={toggleSidebar}
        aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
        title={`${sidebarCollapsed ? 'Show' : 'Hide'} sidebar (${shortcut('Mod+\\')})`}
      >
        <Icon name="sidebar" />
      </button>
      <main className="app-main">
        {route.name === 'document' ? (
          <DocumentPage key={route.id} documentId={route.id} />
        ) : (
          <HomePage onCreate={() => void createDocument()} />
        )}
      </main>
      {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}
      <ExportTray />
      <Toasts />
    </div>
  );
}
