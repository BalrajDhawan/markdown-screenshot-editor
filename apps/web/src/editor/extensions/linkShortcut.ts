import { Extension } from '@tiptap/core';

/** Mod-K opens the link popover owned by the React layer. */
export const LinkShortcut = Extension.create<{ onOpen: () => void }>({
  name: 'linkShortcut',
  addOptions() {
    return { onOpen: () => {} };
  },
  addKeyboardShortcuts() {
    return {
      'Mod-k': () => {
        this.options.onOpen();
        return true;
      },
    };
  },
});
