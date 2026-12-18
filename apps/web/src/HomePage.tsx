import { useEffect } from 'react';
import { documentsStore } from './lib/documentsStore';
import { documentPath, navigate } from './lib/router';
import { useStore } from './lib/store';
import { shortcut } from './lib/platform';
import { Icon } from './components/Icon';

/** With documents, open the most recent one; without, show a calm empty state. */
export function HomePage({ onCreate }: { onCreate: () => void }) {
  const { items, query } = useStore(documentsStore);

  useEffect(() => {
    if (!query && items && items.length > 0)
      navigate(documentPath(items[0]!.id), { replace: true });
  }, [items, query]);

  if (!items || (items.length > 0 && !query)) return null;
  return (
    <div className="empty-state">
      <h1>Write something worth sharing.</h1>
      <p>
        Documents are written in markdown, screenshots are annotated in place, and every page
        exports to a clean PDF.
      </p>
      <button className="btn btn-primary" onClick={onCreate}>
        <Icon name="plus" /> New document{' '}
        <span className="kbd kbd-on-dark">{shortcut('Mod+Alt+N')}</span>
      </button>
    </div>
  );
}
