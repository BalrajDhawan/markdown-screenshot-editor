import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { markdownToDoc } from '@mse/shared/markdown';

/** Heuristic: does plain text look like markdown worth converting on paste? */
export function looksLikeMarkdown(text: string): boolean {
  return /^(#{1,6} |[-*+] |\d+\. |> |```|\|.*\|$|- \[[ x]\] )|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|`[^`]+`/m.test(
    text,
  );
}

/** Pasting markdown source (e.g. from a .md file or a terminal) inserts formatted content. */
export const MarkdownPaste = Extension.create({
  name: 'markdownPaste',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: new PluginKey('markdownPaste'),
        props: {
          handlePaste(_view, event) {
            const data = event.clipboardData;
            if (!data || data.files.length || data.getData('text/html')) return false;
            if (editor.isActive('codeBlock')) return false;
            const text = data.getData('text/plain');
            if (!text || !looksLikeMarkdown(text)) return false;
            const doc = markdownToDoc(text);
            editor
              .chain()
              .focus()
              .insertContent(doc.content ?? [])
              .run();
            return true;
          },
        },
      }),
    ];
  },
});
