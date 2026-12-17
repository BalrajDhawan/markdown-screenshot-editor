import { useSyncExternalStore } from 'react';

/** Two routes are enough: the document list (`/`) and a document (`/d/:id`). */
export type Route = { name: 'home' } | { name: 'document'; id: string };

const listeners = new Set<() => void>();
window.addEventListener('popstate', () => listeners.forEach((l) => l()));

function parse(pathname: string): Route {
  const match = /^\/d\/([A-Za-z0-9_-]+)\/?$/.exec(pathname);
  return match ? { name: 'document', id: match[1]! } : { name: 'home' };
}

let current = parse(location.pathname);
let currentPath = location.pathname;

function snapshot(): Route {
  if (location.pathname !== currentPath) {
    currentPath = location.pathname;
    current = parse(currentPath);
  }
  return current;
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (path === location.pathname) return;
  if (options.replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  listeners.forEach((l) => l());
}

export const documentPath = (id: string) => `/d/${id}`;

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    snapshot,
    snapshot,
  );
}
