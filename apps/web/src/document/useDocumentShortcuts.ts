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
      // The screenshot editor owns the keyboard while it is open.
      if (document.querySelector('.shot-overlay')) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      let handled = true;
      if (mod && !e.shiftKey && key === 's') ref.current.save();
      else if (mod && e.shiftKey && key === 'e') ref.current.exportPdf();
      else if (mod && e.altKey && e.code === 'KeyH') ref.current.toggleHistory();
      else if (e.key === 'Escape' && !document.querySelector('[role="alertdialog"]'))
        handled = ref.current.escape();
      else handled = false;
      if (handled) {
        // Captured and stopped so the editor never also applies its own binding
        // (e.g. Mod-e for inline code when Shift is reported with a lowercase key).
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
