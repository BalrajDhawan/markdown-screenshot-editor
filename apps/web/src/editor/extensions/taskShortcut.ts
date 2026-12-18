import { Extension, InputRule } from '@tiptap/core';

/**
 * `- [ ] ` and `- [x] ` create task items, like Typora and Notion. TipTap's own
 * rule only fires outside lists, but `- ` has already made a bullet list by the
 * time `[ ] ` is typed, so convert that bullet item into a task item here.
 */
export const TaskShortcut = Extension.create({
  name: 'taskShortcut',
  addInputRules() {
    return [
      new InputRule({
        find: /^\[([ xX]?)\]\s$/,
        handler: ({ range, match, chain }) => {
          if (!this.editor.isActive('bulletList')) return null;
          const checked = match[1]?.toLowerCase() === 'x';
          chain()
            .deleteRange(range)
            .toggleTaskList()
            .updateAttributes('taskItem', { checked })
            .run();
        },
      }),
    ];
  },
});
