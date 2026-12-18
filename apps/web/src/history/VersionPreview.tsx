import { useState } from 'react';
import type { Version } from '@mse/shared';
import { versionsApi } from '../api/versions';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Icon } from '../components/Icon';
import { absoluteTime } from '../lib/time';
import { versionTitle } from './HistoryPanel';

interface Props {
  version: Version;
  onRestore: (version: Version) => Promise<void>;
  onClose: () => void;
}

/**
 * Read-only rendering of a version, produced by the same pipeline as the PDF
 * (in screen mode), so text, screenshots and their edits appear exactly as saved.
 */
export function VersionPreview({ version, onRestore, onClose }: Props) {
  const [confirming, setConfirming] = useState(false);
  const [restoring, setRestoring] = useState(false);
  return (
    <div className="version-preview" role="region" aria-label="Version preview">
      <div className="version-preview-bar">
        <Icon name="eye" />
        <span>
          <strong>{versionTitle(version)}</strong> · {absoluteTime(version.createdAt)} · read-only
          preview
        </span>
        <div className="topbar-spacer" />
        <button className="btn btn-outline btn-sm" onClick={onClose}>
          Back to editing
        </button>
        <button
          className="btn btn-primary btn-sm"
          disabled={restoring}
          onClick={() => setConfirming(true)}
        >
          <Icon name="restore" size={14} /> {restoring ? 'Restoring…' : 'Restore this version'}
        </button>
      </div>
      <iframe
        className="version-preview-frame"
        title={`Preview of version from ${absoluteTime(version.createdAt)}`}
        src={versionsApi.previewUrl(version.id, version.summary.changedImageIds[0])}
        sandbox=""
      />
      {confirming && (
        <ConfirmDialog
          title="Restore this version?"
          body="The document's text and screenshot edits go back to this version. The current state is saved in history first, so this can be undone."
          confirmLabel="Restore"
          onCancel={() => setConfirming(false)}
          onConfirm={async () => {
            setConfirming(false);
            setRestoring(true);
            try {
              await onRestore(version);
            } finally {
              setRestoring(false);
            }
          }}
        />
      )}
    </div>
  );
}
