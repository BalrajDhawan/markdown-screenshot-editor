import { Extension, InputRule } from '@tiptap/core';

/** Typing `[label](https://url)` turns into a link, like Typora. */
export const MarkdownLinkInput = Extension.create({
  name: 'markdownLinkInput',
  addInputRules() {
    return [
      new InputRule({
        find: /(?:^|[^!])\[([^\]]+)\]\(([^)\s]+)\)$/,
        handler: ({ state, range, match }) => {
          const [full, label, href] = match;
          if (!label || !href) return;
          const start = range.from + (full!.startsWith('[') ? 0 : 1);
          const linkMark = state.schema.marks.link;
          if (!linkMark) return;
          state.tr.replaceWith(
            start,
            range.to,
            state.schema.text(label, [linkMark.create({ href })]),
          );
          state.tr.removeStoredMark(linkMark);
        },
      }),
    ];
  },
});
