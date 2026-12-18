import { Icon } from '../components/Icon';
import type { WalEntry } from '../persistence/wal';

/** Another tab saved while this one had unsaved edits. Both choices keep the other side. */
export function ConflictBanner({
  onKeepMine,
  onLoadOther,
}: {
  onKeepMine: () => void;
  onLoadOther: () => void;
}) {
  return (
    <div className="banner banner-warn" role="alert">
      <Icon name="alert" />
      <span>This document was changed in another tab or window while you were editing.</span>
      <button className="btn btn-sm btn-outline" onClick={onKeepMine}>
        Keep my version
      </button>
      <button className="btn btn-sm btn-ghost" onClick={onLoadOther}>
        Load the other version
      </button>
    </div>
  );
}

/** Local edits from an older revision were found on load; never applied silently. */
export function StaleDraftBanner({
  draft,
  onRestore,
  onDiscard,
}: {
  draft: WalEntry;
  onRestore: () => void;
  onDiscard: () => void;
}) {
  return (
    <div className="banner banner-warn" role="alert">
      <Icon name="alert" />
      <span>
        This device has unsaved changes from {new Date(draft.savedAt).toLocaleString()} that were
        made before a newer version was saved elsewhere.
      </span>
      <button className="btn btn-sm btn-outline" onClick={onRestore}>
        Restore my draft
      </button>
      <button className="btn btn-sm btn-ghost" onClick={onDiscard}>
        Discard
      </button>
    </div>
  );
}
