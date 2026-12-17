import type { Extensions } from '@tiptap/core';
import { ReactNodeViewRenderer } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { Table, TableRow } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import { Placeholder } from '@tiptap/extensions';
import { lowlight } from '../languages';
import { CodeBlockView } from '../nodes/CodeBlockView';
import { ImageNode } from '../nodes/ImageNode';
import { UploadNode } from '../nodes/UploadNode';
import { FileDrop } from './fileDrop';
import { ImageCopies } from './imageCopies';
import { LinkShortcut } from './linkShortcut';
import { MarkdownLinkInput } from './markdownLink';
import { MarkdownPaste } from './markdownPaste';
import { SlashCommand } from './slashCommand';
import { AlignedTableCell, AlignedTableHeader } from './tableAlign';
import { TaskShortcut } from './taskShortcut';

export interface ExtensionOptions {
  documentId: string;
  onOpenLink: () => void;
}

/**
 * The editor schema. Node and mark names must match `@mse/shared/markdown`
 * (see NODE in pm.ts), which converts this schema to and from markdown.
 */
export function createExtensions({ documentId, onOpenLink }: ExtensionOptions): Extensions {
  return [
    StarterKit.configure({
      codeBlock: false,
      underline: false,
      heading: { levels: [1, 2, 3, 4, 5, 6] },
      dropcursor: { color: '#4C5D44', width: 2 },
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        defaultProtocol: 'https',
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      },
    }),
    CodeBlockLowlight.extend({
      addNodeView() {
        return ReactNodeViewRenderer(CodeBlockView);
      },
    }).configure({ lowlight, defaultLanguage: null, enableTabIndentation: true }),
    Table.configure({ resizable: false, HTMLAttributes: { class: 'doc-table' } }),
    TableRow,
    AlignedTableHeader,
    AlignedTableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({
      includeChildren: false,
      placeholder: ({ node, editor }) => {
        if (node.type.name === 'heading') return `Heading ${node.attrs.level}`;
        if (editor.state.doc.childCount <= 1)
          return 'Start writing, or type / for blocks. Markdown works as you type.';
        return 'Type / for blocks';
      },
    }),
    ImageNode,
    UploadNode,
    MarkdownLinkInput,
    TaskShortcut,
    MarkdownPaste,
    LinkShortcut.configure({ onOpen: onOpenLink }),
    FileDrop.configure({ documentId }),
    ImageCopies.configure({ documentId }),
    SlashCommand.configure({ documentId }),
  ];
}
