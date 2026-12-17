import { useId, useMemo, useState } from 'react';
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { imageIdFromSrc } from '@mse/shared/markdown';
import { renderEditedImage, visibleRect } from '@mse/shared/render';
import { Icon } from '../../components/Icon';
import { useImageEntry } from '../../lib/imageStore';
import { useMosaics } from '../../lib/mosaics';
import { SvgView } from '../../lib/SvgView';
import { useEditorHost } from '../editorContext';

export function ImageView({ node, selected }: ReactNodeViewProps) {
  const src = String(node.attrs.src ?? '');
  const alt = String(node.attrs.alt ?? '');
  const imageId = imageIdFromSrc(src);
  return (
    <NodeViewWrapper
      className={`doc-image${selected ? ' is-selected' : ''}`}
      data-image-id={imageId ?? undefined}
    >
      {imageId ? (
        <ManagedImage imageId={imageId} alt={alt} />
      ) : (
        <ExternalImage src={src} alt={alt} />
      )}
    </NodeViewWrapper>
  );
}

function ManagedImage({ imageId, alt }: { imageId: string; alt: string }) {
  const host = useEditorHost();
  const entry = useImageEntry(imageId);
  const instanceId = useId().replace(/:/g, '');
  const record = entry?.status === 'ready' ? entry.record : null;
  const mosaics = useMosaics(record, record?.edit ?? null);

  const tree = useMemo(() => {
    if (entry?.status !== 'ready') return null;
    const { record } = entry;
    return renderEditedImage({
      image: { width: record.width, height: record.height },
      edit: record.edit,
      mode: 'live',
      href: record.assetUrl,
      idPrefix: `${imageId}-${instanceId}`,
      title: alt,
      mosaics,
    });
  }, [entry, imageId, instanceId, alt, mosaics]);

  if (!entry || entry.status === 'loading') {
    return <div className="doc-image-skeleton skeleton" aria-label="Loading image" />;
  }
  if (entry.status === 'error') {
    return (
      <div className="doc-image-missing" role="img" aria-label={alt}>
        <Icon name="alert" /> Image unavailable ({entry.message})
      </div>
    );
  }

  const view = visibleRect(entry.record.edit, entry.record);
  const editable = !host.readOnly;
  return (
    <div className="doc-image-frame" data-drag-handle="">
      <button
        type="button"
        className="doc-image-button"
        disabled={!editable}
        onClick={() => editable && host.openImageEditor(imageId)}
        aria-label={editable ? `Edit screenshot: ${alt || 'image'}` : alt}
        title={editable ? 'Click to annotate, blur or crop' : undefined}
      >
        <SvgView
          tree={tree!}
          className="doc-image-svg"
          style={{ aspectRatio: `${view.width} / ${view.height}`, maxWidth: `${view.width}px` }}
        />
      </button>
      {editable && (
        <span className="doc-image-hint" aria-hidden="true">
          <Icon name="pencil" size={13} /> Edit
        </span>
      )}
    </div>
  );
}

function ExternalImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="doc-image-missing" role="img" aria-label={alt} data-drag-handle="">
        <Icon name="alert" /> Image not found: <code>{src}</code>
      </div>
    );
  }
  return (
    <div className="doc-image-frame is-external" data-drag-handle="">
      <img src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />
      <span className="doc-image-hint is-static" aria-hidden="true">
        External image
      </span>
    </div>
  );
}
