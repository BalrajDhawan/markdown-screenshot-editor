import { createContext, useContext } from 'react';

export interface EditorHost {
  documentId: string;
  /** Opens the screenshot editor overlay for an image record. */
  openImageEditor: (imageId: string) => void;
  readOnly: boolean;
}

export const EditorHostContext = createContext<EditorHost | null>(null);

export function useEditorHost(): EditorHost {
  const host = useContext(EditorHostContext);
  if (!host) throw new Error('EditorHostContext missing');
  return host;
}
