import { Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { Icon } from '../../components/Icon';
import { useStore } from '../../lib/store';
import { useEditorHost } from '../editorContext';
import { removeUpload, runUpload, uploadsStore } from '../uploads';

/** Placeholder shown at the insertion point while an image uploads. Not serialized to markdown. */
export const UploadNode = Node.create({
  name: 'imageUpload',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes() {
    return { uploadId: { default: null } };
  },
  parseHTML() {
    return [];
  },
  renderHTML() {
    return ['div', { 'data-upload': '' }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(UploadView);
  },
});

function UploadView({ node, editor }: ReactNodeViewProps) {
  const uploadId = String(node.attrs.uploadId);
  const state = useStore(uploadsStore)[uploadId];
  const { documentId } = useEditorHost();

  if (!state) {
    return (
      <NodeViewWrapper className="doc-upload is-error" contentEditable={false}>
        <span>Upload interrupted.</span>
        <button className="btn btn-sm btn-ghost" onClick={() => removeUpload(editor, uploadId)}>
          Remove
        </button>
      </NodeViewWrapper>
    );
  }
  return (
    <NodeViewWrapper
      className={`doc-upload${state.status === 'error' ? ' is-error' : ''}`}
      contentEditable={false}
    >
      <Icon name={state.status === 'error' ? 'alert' : 'image'} />
      <div className="doc-upload-body">
        <div className="doc-upload-label">
          {state.status === 'error'
            ? `Could not upload ${state.name}: ${state.message}`
            : `Uploading ${state.name}`}
        </div>
        {state.status === 'uploading' && (
          <div
            className="doc-upload-bar"
            role="progressbar"
            aria-valuenow={Math.round(state.progress * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div style={{ width: `${Math.max(4, state.progress * 100)}%` }} />
          </div>
        )}
      </div>
      {state.status === 'error' && (
        <>
          <button
            className="btn btn-sm btn-outline"
            onClick={() => void runUpload(editor, documentId, uploadId)}
          >
            Retry
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => removeUpload(editor, uploadId)}>
            Remove
          </button>
        </>
      )}
    </NodeViewWrapper>
  );
}
