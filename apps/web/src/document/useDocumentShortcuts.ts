import { useEffect, useRef } from 'react';

interface Handlers {
  save: () => void;
  exportPdf: () => void;
  toggleHistory: () => void;
  /** Escape: close the version preview if one is open; returns true if it handled the key. */
  escape: () => boolean;
}

/** Document-level shortcuts: Mod+S, Mod+Shift+E, Mod+Alt+H, Escape. */
export function useDocumentShortcuts(handlers: Handlers): void {
  const ref = useRef(handlers);
  ref.current = handlers;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && !e.shiftKey && key === 's') {
        e.preventDefault();
        ref.current.save();
      } else if (mod && e.shiftKey && key === 'e') {
        e.preventDefault();
        ref.current.exportPdf();
      } else if (mod && e.altKey && e.code === 'KeyH') {
        e.preventDefault();
        ref.current.toggleHistory();
      } else if (e.key === 'Escape' && !document.querySelector('[role="alertdialog"]')) {
        if (ref.current.escape()) e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
