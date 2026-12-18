import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { CODE_LANGUAGES, languageLabel } from '../languages';

export function CodeBlockView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const language = (node.attrs.language as string | null) ?? '';
  const known = CODE_LANGUAGES.some((l) => l.id === language);
  return (
    <NodeViewWrapper className="code-block" data-language={language || undefined}>
      <div className="code-block-bar" contentEditable={false}>
        <select
          className="code-block-language"
          value={language}
          disabled={!editor.isEditable}
          aria-label="Code language"
          onChange={(e) => updateAttributes({ language: e.target.value || null })}
        >
          <option value="">Plain text</option>
          {!known && language && <option value={language}>{languageLabel(language)}</option>}
          {CODE_LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      <pre>
        <NodeViewContent<'code'>
          as="code"
          className={language ? `language-${language}` : undefined}
        />
      </pre>
    </NodeViewWrapper>
  );
}
