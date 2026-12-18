import type { SaveStatus } from '../persistence/documentSync';
import { absoluteTime } from '../lib/time';
import { Icon } from './Icon';

/** Always tells the truth about where the user's words are. */
export function SaveIndicator({ status }: { status: SaveStatus }) {
  switch (status.kind) {
    case 'saved':
      return (
        <span
          className="save-indicator is-saved"
          title={`Saved ${absoluteTime(status.at)}`}
          role="status"
        >
          <Icon name="check" size={14} /> Saved
        </span>
      );
    case 'dirty':
    case 'saving':
      return (
        <span className="save-indicator is-saving" role="status">
          <span className="save-dot" /> Saving…
        </span>
      );
    case 'offline':
      return (
        <span
          className="save-indicator is-offline"
          role="status"
          title="Your changes are stored on this device and will sync when the server is reachable."
        >
          <Icon name="cloudOff" size={14} /> Offline, changes kept locally
        </span>
      );
    case 'conflict':
      return (
        <span className="save-indicator is-conflict" role="status">
          <Icon name="alert" size={14} /> Conflict
        </span>
      );
    case 'error':
      return (
        <span className="save-indicator is-conflict" role="status" title={status.message}>
          <Icon name="alert" size={14} /> Not saved
        </span>
      );
  }
}
