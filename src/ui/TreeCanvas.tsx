/**
 * TreeCanvas — mounts the family-chart renderer and keeps it in sync with the
 * live tree. React owns only the container div; the chart owns its DOM subtree.
 *
 * Focus mode (default) shows one person and close family at a readable scale;
 * overview mode shows everyone in a horizontal layout (see render/familyChart).
 */

import { useEffect, useRef } from 'react';
import { useTree, useTreeService } from '../app/TreeContext';
import {
  toRenderData,
  hasRenderableData,
  pickRoot,
} from '../render/adapter';
import {
  createFamilyChart,
  type ChartHandle,
  type ViewMode,
} from '../render/familyChart';
import { initialMainId, saveLastMainId } from '../render/viewPrefs';
import { activePersons } from '../core/operations';

/** A request to center on a person; `n` changes on every request. */
export interface FocusRequest {
  id: string;
  n: number;
}

interface TreeCanvasProps {
  /** Card tapped in focus mode (opens the person's card). */
  onSelect: (id: string) => void;
  /** Card tapped in overview mode (go back to focus on that person). */
  onOverviewPick: (id: string) => void;
  focusRequest?: FocusRequest;
  mode: ViewMode;
}

export function TreeCanvas({ onSelect, onOverviewPick, focusRequest, mode }: TreeCanvasProps) {
  const tree = useTree();
  const service = useTreeService();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<ChartHandle | null>(null);
  const focusIdRef = useRef<string | undefined>(undefined);
  const cbRef = useRef({ onSelect, onOverviewPick });
  cbRef.current = { onSelect, onOverviewPick };
  const treeRef = useRef(tree);
  treeRef.current = tree;

  const renderable = hasRenderableData(tree);

  // Create the chart once we have at least one person and a container.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !renderable || chartRef.current) return;
    let cancelled = false;
    (async () => {
      // Warm avatar URLs so photos appear on first paint.
      await Promise.all(
        tree.photos.map((p) => service.getAvatarUrl(p.id)),
      );
      if (cancelled || !containerRef.current) return;
      const current = treeRef.current;
      const activeIds = new Set(activePersons(current).map((p) => p.id));
      const mainId = initialMainId(activeIds, pickRoot(current));
      focusIdRef.current = mainId;
      if (mainId) saveLastMainId(mainId);
      chartRef.current = createFamilyChart(
        containerRef.current,
        toRenderData(current, service.avatarUrlMap()),
        {
          onSelect: (id) => {
            if (chartRef.current?.getMode() === 'overview') cbRef.current.onOverviewPick(id);
            else cbRef.current.onSelect(id);
          },
        },
        mainId,
      );
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderable]);

  // Push data updates whenever the tree changes.
  useEffect(() => {
    if (!chartRef.current || !renderable) return;
    chartRef.current.update(toRenderData(tree, service.avatarUrlMap()));
  }, [tree, service, renderable]);

  // Center on a requested person (card tap, search, navigation). Runs before
  // the mode effect so "pick in overview" lands directly in focus on them.
  useEffect(() => {
    if (!focusRequest) return;
    focusIdRef.current = focusRequest.id;
    saveLastMainId(focusRequest.id);
    chartRef.current?.focus(focusRequest.id);
  }, [focusRequest]);

  // Switch between focus and overview.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || chart.getMode() === mode) return;
    if (mode === 'overview') {
      const root = pickRoot(treeRef.current);
      if (root) chart.overview(root, focusIdRef.current);
    } else if (focusIdRef.current) {
      chart.focus(focusIdRef.current);
    }
  }, [mode]);

  // Tear down on unmount.
  useEffect(() => {
    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, []);

  if (!renderable) return null;
  return <div ref={containerRef} className="f3 tree-canvas" data-testid="tree-canvas" />;
}
