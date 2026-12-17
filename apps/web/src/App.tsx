import { useCallback, useEffect } from 'react';
import { documentsApi } from './api/documents';
import { Sidebar } from './components/Sidebar';
import { Toasts, toast } from './components/toasts';
import { DocumentPage } from './DocumentPage';
import { HomePage } from './HomePage';
import { ExportTray } from './exports/ExportTray';
import { refreshDocuments, upsertDocument } from './lib/documentsStore';
import { documentPath, navigate, useRoute } from './lib/router';
import './app.css';

export function App() {
  const route = useRoute();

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
      if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === 'KeyN') {
        e.preventDefault();
        void createDocument();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [createDocument]);

  const activeId = route.name === 'document' ? route.id : null;

  return (
    <div className="app">
      <Sidebar activeId={activeId} onCreate={() => void createDocument()} />
      <main className="app-main">
        {route.name === 'document' ? (
          <DocumentPage key={route.id} documentId={route.id} />
        ) : (
          <HomePage onCreate={() => void createDocument()} />
        )}
      </main>
      <ExportTray />
      <Toasts />
    </div>
  );
}
