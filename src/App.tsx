/** App shell: passphrase gate → workspace (toolbar, tree canvas, person card,
 *  panels, live backup status, conflict dialog). Spec §9. */

import { useState } from 'react';
import { TreeProvider, useTree } from './app/TreeContext';
import { BusyProvider } from './app/BusyContext';
import { useSync } from './app/useSync';
import { backupEnabled, getStoredPassphrase } from './app/config';
import { hasRenderableData } from './render/adapter';
import { Toolbar } from './ui/Toolbar';
import { TreeCanvas, type FocusRequest } from './ui/TreeCanvas';
import { OverviewList } from './ui/OverviewList';
import { loadLastMainId } from './render/viewPrefs';

type ViewMode = 'focus' | 'overview';
import { PersonCard } from './ui/PersonCard';
import { EmptyState } from './ui/EmptyState';
import { HistoryPanel } from './ui/HistoryPanel';
import { BinPanel } from './ui/BinPanel';
import { HelpPanel } from './ui/HelpPanel';
import { StatusBar } from './ui/StatusBar';
import { PassphraseGate } from './ui/PassphraseGate';
import { ConflictDialog } from './ui/ConflictDialog';
import { t } from './i18n';

type Panel = 'none' | 'history' | 'bin' | 'help';

function Workspace() {
  const tree = useTree();
  const { status, conflict, resolveConflict, retry } = useSync();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | undefined>(undefined);
  const [viewMode, setViewMode] = useState<ViewMode>('focus');
  const [panel, setPanel] = useState<Panel>('none');

  // Center on a person in focus mode (a new request even for the same id, so
  // tapping the current person re-centers).
  const focusOn = (id: string) => {
    setViewMode('focus');
    setFocusRequest((r) => ({ id, n: (r?.n ?? 0) + 1 }));
  };

  const select = (id: string) => {
    setSelectedId(id);
    focusOn(id);
  };

  // Toggle focus <-> whole-tree overview. Entering overview closes the card.
  const toggleOverview = () => {
    if (viewMode === 'focus') {
      setSelectedId(null);
      setViewMode('overview');
    } else {
      setViewMode('focus');
    }
  };

  return (
    <div className="app">
      <Toolbar
        onPick={select}
        onOpenHistory={() => setPanel('history')}
        onOpenBin={() => setPanel('bin')}
        onOpenHelp={() => setPanel('help')}
      />

      <main className="workspace">
        {hasRenderableData(tree) ? (
          <>
            <TreeCanvas onSelect={select} focusRequest={focusRequest} />
            {viewMode === 'overview' && (
              <OverviewList
                currentId={focusRequest?.id ?? loadLastMainId() ?? undefined}
                onPick={focusOn}
              />
            )}
            <button
              className="whole-tree-btn"
              onClick={toggleOverview}
              aria-label={viewMode === 'focus' ? t.wholeTreeAria : t.backToFocusAria}
            >
              {viewMode === 'focus' ? t.wholeTree : t.backToFocus}
            </button>
          </>
        ) : (
          <EmptyState onCreated={select} />
        )}
      </main>

      {selectedId && (
        <PersonCard
          personId={selectedId}
          onSelect={select}
          onClose={() => setSelectedId(null)}
        />
      )}

      {panel === 'history' && <HistoryPanel onClose={() => setPanel('none')} />}
      {panel === 'bin' && <BinPanel onClose={() => setPanel('none')} />}
      {panel === 'help' && <HelpPanel onClose={() => setPanel('none')} />}

      {conflict && (
        <ConflictDialog conflict={conflict} onResolve={resolveConflict} />
      )}

      <StatusBar status={status} onRetry={retry} />
    </div>
  );
}

export function App() {
  // Gate: if backup is configured, require the passphrase before entering.
  const [unlocked, setUnlocked] = useState(
    () => !backupEnabled() || getStoredPassphrase() !== null,
  );

  if (!unlocked) {
    return <PassphraseGate onUnlock={() => setUnlocked(true)} />;
  }

  return (
    <TreeProvider>
      <BusyProvider>
        <Workspace />
      </BusyProvider>
    </TreeProvider>
  );
}
