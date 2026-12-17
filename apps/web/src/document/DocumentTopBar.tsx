import { Icon } from '../components/Icon';
import { SaveIndicator } from '../components/SaveIndicator';
import { TitleField } from '../components/TitleField';
import { shortcut } from '../lib/platform';
import type { SaveStatus } from '../persistence/documentSync';

interface Props {
  title: string;
  status: SaveStatus;
  historyOpen: boolean;
  onRename: (title: string) => void;
  onToggleHistory: () => void;
  onExport: () => void;
}

export function DocumentTopBar({
  title,
  status,
  historyOpen,
  onRename,
  onToggleHistory,
  onExport,
}: Props) {
  return (
    <header className="topbar">
      <TitleField title={title} onRename={onRename} />
      <SaveIndicator status={status} />
      <div className="topbar-spacer" />
      <button
        className="btn btn-ghost"
        aria-pressed={historyOpen}
        onClick={onToggleHistory}
        title={`Version history (${shortcut('Mod+Alt+H')})`}
      >
        <Icon name="history" /> History
      </button>
      <button
        className="btn btn-primary"
        onClick={onExport}
        title={`Export as PDF (${shortcut('Mod+Shift+E')})`}
      >
        <Icon name="download" /> Export PDF
      </button>
    </header>
  );
}
