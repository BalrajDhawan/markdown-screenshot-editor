import { useEffect, useState } from 'react';
import type { DocumentDetail } from '@mse/shared';
import { documentsApi } from './api/documents';

export function DocumentPage({ documentId }: { documentId: string }) {
  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  useEffect(() => {
    void documentsApi.get(documentId).then(setDoc);
  }, [documentId]);
  return <pre style={{ padding: 24, whiteSpace: 'pre-wrap' }}>{doc?.markdown}</pre>;
}
