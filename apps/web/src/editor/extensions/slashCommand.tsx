import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import { ReactRenderer } from '@tiptap/react';
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { filterCommands, type BlockCommand } from '../commands';

interface MenuProps {
  items: BlockCommand[];
  select: (item: BlockCommand) => void;
}

interface MenuHandle {
  onKeyDown: (event: KeyboardEvent) => boolean;
}

const SlashMenu = forwardRef<MenuHandle, MenuProps>(function SlashMenu({ items, select }, ref) {
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => setIndex(0), [items]);
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${index}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  useImperativeHandle(ref, () => ({
    onKeyDown(event) {
      if (!items.length) return false;
      if (event.key === 'ArrowDown') {
        setIndex((i) => (i + 1) % items.length);
        return true;
      }
      if (event.key === 'ArrowUp') {
        setIndex((i) => (i - 1 + items.length) % items.length);
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        select(items[index]!);
        return true;
      }
      return false;
    },
  }));

  if (!items.length) return <div className="slash-menu slash-empty">No matching blocks</div>;
  return (
    <div className="slash-menu" ref={listRef} role="listbox" aria-label="Insert block">
      {items.map((item, i) => (
        <button
          key={item.id}
          data-index={i}
          role="option"
          aria-selected={i === index}
          className={`slash-item${i === index ? ' is-active' : ''}`}
          onMouseEnter={() => setIndex(i)}
          onMouseDown={(e) => {
            e.preventDefault();
            select(item);
          }}
        >
          <span className="slash-icon">
            <Icon name={item.icon} />
          </span>
          <span className="slash-label">{item.label}</span>
          <span className="slash-hint">{item.hint}</span>
        </button>
      ))}
    </div>
  );
});

function position(element: HTMLElement, rect: DOMRect | null | undefined): void {
  if (!rect) return;
  const below = rect.bottom + 6;
  const fitsBelow = below + 320 < window.innerHeight;
  element.style.left = `${Math.min(rect.left, window.innerWidth - 300)}px`;
  element.style.top = fitsBelow ? `${below}px` : `${Math.max(8, rect.top - 326)}px`;
}

/** `/` opens a filterable block menu. Commands come from `BLOCK_COMMANDS`. */
export const SlashCommand = Extension.create<{ documentId: string }>({
  name: 'slashCommand',
  addOptions() {
    return { documentId: '' };
  },
  addProseMirrorPlugins() {
    const documentId = this.options.documentId;
    return [
      Suggestion<BlockCommand, BlockCommand>({
        editor: this.editor,
        pluginKey: new PluginKey('slashCommand'),
        char: '/',
        allow: ({ editor }) => !editor.isActive('codeBlock') && !editor.isActive('table'),
        items: ({ query }) => filterCommands(query),
        command: ({
          editor,
          range,
          props,
        }: {
          editor: Editor;
          range: Range;
          props: BlockCommand;
        }) => props.run(editor, range, documentId),
        render: () => {
          let renderer: ReactRenderer<MenuHandle, MenuProps> | null = null;
          let host: HTMLDivElement | null = null;
          return {
            onStart(props: SuggestionProps<BlockCommand, BlockCommand>) {
              host = document.createElement('div');
              host.className = 'slash-host';
              document.body.appendChild(host);
              renderer = new ReactRenderer(SlashMenu, {
                editor: props.editor,
                props: { items: props.items, select: (item: BlockCommand) => props.command(item) },
              });
              host.appendChild(renderer.element);
              position(host, props.clientRect?.());
            },
            onUpdate(props: SuggestionProps<BlockCommand, BlockCommand>) {
              renderer?.updateProps({
                items: props.items,
                select: (item: BlockCommand) => props.command(item),
              });
              if (host) position(host, props.clientRect?.());
            },
            onKeyDown(props: SuggestionKeyDownProps) {
              if (props.event.key === 'Escape') {
                host?.remove();
                return true;
              }
              return renderer?.ref?.onKeyDown(props.event) ?? false;
            },
            onExit() {
              renderer?.destroy();
              host?.remove();
              renderer = null;
              host = null;
            },
          };
        },
      }),
    ];
  },
});
