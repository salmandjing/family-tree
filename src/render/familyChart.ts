/**
 * Thin, typed wrapper around the `family-chart` library so the rest of the app
 * touches exactly one integration point (spec §2: renderer swappable). The
 * library mutates the DOM directly; React only owns the container element.
 *
 * Two view modes:
 *  - focus:    one person plus close family (ancestry 3 / progeny 2, or 2 / 1
 *              on narrow screens), centered at scale 1. The default.
 *  - overview: the whole tree, horizontal (generations are columns, siblings
 *              stack vertically), compact name-only cards. The long axis is
 *              vertical, so it pans instead of shrinking to specks.
 *
 * Every camera move goes through `applyPosition`, which clamps the scale to
 * [MIN_SCALE, MAX_SCALE]. family-chart's own "fit" (which happily goes to
 * 0.018 on a big family) is never used.
 */

import * as d3 from 'd3';
import { createChart } from 'family-chart';
import 'family-chart/styles/family-chart.css';
import type { RenderDatum } from './adapter';

export type ViewMode = 'focus' | 'overview';

/** Never render below this zoom: text stops being legible. */
export const MIN_SCALE = 0.35;
export const MAX_SCALE = 2;
/** Below this viewport width, focus mode shows fewer generations and compact cards. */
export const MOBILE_BREAKPOINT = 600;

export function clampScale(k: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, k));
}

export function isNarrowViewport(width: number = window.innerWidth): boolean {
  return width < MOBILE_BREAKPOINT;
}

/** Layout knobs per mode, kept as data so they are easy to test and tune. */
export interface LayoutConfig {
  orientation: 'vertical' | 'horizontal';
  /** undefined = unlimited */
  ancestryDepth: number | undefined;
  progenyDepth: number | undefined;
  /** Horizontal spacing on screen (siblings when vertical, generations when horizontal). */
  cardXSpacing: number;
  /** Vertical spacing on screen (generations when vertical, siblings when horizontal). */
  cardYSpacing: number;
  compact: boolean;
}

/** Compact card size (name only). */
export const COMPACT_CARD = { w: 150, h: 36 };

export function layoutFor(mode: ViewMode, narrow: boolean): LayoutConfig {
  if (mode === 'overview') {
    // Horizontal: generations are columns (x spacing), siblings stack
    // vertically (y spacing). Card is 150x36, so 190/48 leaves clear gaps.
    return {
      orientation: 'horizontal',
      ancestryDepth: undefined,
      progenyDepth: undefined,
      cardXSpacing: 190,
      cardYSpacing: 48,
      compact: true,
    };
  }
  if (narrow) {
    return {
      orientation: 'vertical',
      ancestryDepth: 2,
      progenyDepth: 1,
      cardXSpacing: 170,
      cardYSpacing: 90,
      compact: true,
    };
  }
  return {
    orientation: 'vertical',
    ancestryDepth: 3,
    progenyDepth: 2,
    cardXSpacing: 250,
    cardYSpacing: 150,
    compact: false,
  };
}

export interface ChartHandle {
  /** Push new data, keeping the current camera. */
  update(data: RenderDatum[]): void;
  /** Focus mode on `id`: make them main and center at scale 1. */
  focus(id: string): void;
  /**
   * Overview mode: lay out the whole tree from `rootId` (a top ancestor so
   * every branch is drawn) and center vertically on `centerId`.
   */
  overview(rootId: string, centerId?: string): void;
  getMode(): ViewMode;
  destroy(): void;
}

export interface ChartCallbacks {
  /** Called when the user taps a card. */
  onSelect: (id: string) => void;
}

/**
 * The subset of family-chart's TreeDatum we read. `d.data` is the full datum
 * (our RenderDatum), which is where family-chart stamps its synthetic flags.
 */
interface TreeDatumLike {
  x: number;
  y: number;
  data?: RenderDatum & {
    main?: boolean;
    to_add?: boolean;
    _new_rel_data?: unknown;
  };
}

interface TreeLike {
  data: TreeDatumLike[];
  dim: { width: number; height: number; x_off: number; y_off: number };
}

type Position =
  | { kind: 'inherit' }
  | { kind: 'center'; id?: string }
  | { kind: 'overviewFit'; centerId?: string };

const TRANSITION_MS = 600;
const DEV = import.meta.env.DEV;

/**
 * Create a chart inside `container`. Returns a handle for updates/teardown.
 * `data` must be non-empty (family-chart needs at least one node).
 */
export function createFamilyChart(
  container: HTMLElement,
  initialData: RenderDatum[],
  callbacks: ChartCallbacks,
  initialMainId?: string,
): ChartHandle {
  let data = initialData;
  let mode: ViewMode = 'focus';
  let narrow = isNarrowViewport();
  // The person focus mode centers on (also what overview centers around).
  let focusId = initialMainId && has(initialMainId) ? initialMainId : data[0]?.id;
  let chart: ReturnType<typeof createChart> | null = null;
  let requested: Position | null = null;
  let pending: Position = { kind: 'inherit' };

  function has(id: string): boolean {
    return data.some((d) => d.id === id);
  }

  function svgEl(): SVGSVGElement | null {
    return container.querySelector('svg.main_svg');
  }

  /** family-chart puts the d3 zoom on the svg or its parent. */
  function zoomTarget(): (Element & { __zoomObj?: d3.ZoomBehavior<Element, unknown> }) | null {
    const svg = svgEl() as (SVGSVGElement & { __zoomObj?: d3.ZoomBehavior<Element, unknown> }) | null;
    if (!svg) return null;
    if (svg.__zoomObj) return svg;
    const parent = svg.parentElement as (Element & { __zoomObj?: d3.ZoomBehavior<Element, unknown> }) | null;
    return parent?.__zoomObj ? parent : null;
  }

  function setTransform(k: number, x: number, y: number, transition: number) {
    const target = zoomTarget();
    const zoom = target?.__zoomObj;
    if (!target || !zoom) return;
    const kk = clampScale(k);
    const t = d3.zoomIdentity.translate(x, y).scale(kk);
    const sel = d3.select(target);
    if (transition > 0) sel.transition().duration(transition).call(zoom.transform, t);
    else sel.call(zoom.transform, t);
  }

  function findCard(tree: TreeLike, id?: string): TreeDatumLike | undefined {
    if (id) {
      const hit = tree.data.find((d) => d.data?.id === id && !d.data?.to_add);
      if (hit) return hit;
    }
    return tree.data.find((d) => d.data?.main) ?? tree.data[0];
  }

  function applyPosition(pos: Position, transition: number) {
    if (!chart) return;
    const svg = svgEl();
    if (!svg) return;
    const tree = chart.store.getTree() as unknown as TreeLike;
    const { width: W, height: H } = svg.getBoundingClientRect();
    if (!W || !H) return;

    if (pos.kind === 'inherit') {
      // Keep the camera, but never leave it below the legible minimum.
      const target = zoomTarget();
      if (target) {
        const t = d3.zoomTransform(target);
        if (t.k < MIN_SCALE || t.k > MAX_SCALE) setTransform(t.k, t.x, t.y, 0);
      }
      return;
    }

    if (pos.kind === 'center') {
      const card = findCard(tree, pos.id);
      if (!card) return;
      const k = 1;
      setTransform(k, W / 2 - card.x * k, H / 2 - card.y * k, transition);
      return;
    }

    // overviewFit: fit the generation axis (width), clamp, center on a person.
    const { dim } = tree;
    const k = clampScale(Math.min(1, W / dim.width));
    const card = findCard(tree, pos.centerId);
    const contentLeft = -dim.x_off; // left edge of content in layout units
    const x =
      dim.width * k <= W
        ? (W - dim.width * k) / 2 - contentLeft * k // whole width fits: center it
        : W / 2 - (card ? card.x : 0) * k; // too wide even at min scale: center on person
    const y = H / 2 - (card ? card.y : 0) * k;
    setTransform(k, x, y, transition);
  }

  function build(nextMode: ViewMode, mainId: string, position: Position) {
    container.innerHTML = '';
    mode = nextMode;
    narrow = isNarrowViewport();
    const cfg = layoutFor(mode, narrow);
    container.dataset.viewMode = mode;
    container.classList.toggle('tree-compact', cfg.compact);
    container.classList.toggle('tree-overview', mode === 'overview');

    const f3Chart = createChart(container, data as never)
      .setTransitionTime(TRANSITION_MS)
      .setCardXSpacing(cfg.cardXSpacing)
      .setCardYSpacing(cfg.cardYSpacing)
      // We manage adding relatives through our own PersonCard, so suppress
      // family-chart's built-in empty "add" cards.
      .setSingleParentEmptyCard(false);
    if (cfg.orientation === 'horizontal') f3Chart.setOrientationHorizontal();
    else f3Chart.setOrientationVertical();
    f3Chart.setAncestryDepth(cfg.ancestryDepth as number);
    f3Chart.setProgenyDepth(cfg.progenyDepth as number);

    const f3Card = f3Chart.setCardHtml();
    if (cfg.compact) {
      f3Card
        .setCardDisplay([['first name', 'last name']])
        .setCardDim({ w: COMPACT_CARD.w, h: COMPACT_CARD.h })
        .setMiniTree(mode !== 'overview')
        .setStyle('rect');
    } else {
      f3Card
        .setCardDisplay([['first name', 'last name'], ['birthday']])
        .setCardDim({})
        .setMiniTree(true)
        .setStyle('imageRect');
    }

    // family-chart synthesizes placeholder nodes for layout: `to_add` spouse
    // cards (a co-parent stand-in when a child has one linked parent) and
    // `_new_rel_data` empty cards. These carry generated ids that are NOT real
    // people, so ignore clicks on them — otherwise the person card opens on a
    // non-existent id ("this person no longer exists").
    f3Card.setOnCardClick((_e: MouseEvent, d: TreeDatumLike) => {
      if (!d?.data || d.data.to_add || d.data._new_rel_data) return;
      if (typeof d.data.id === 'string') callbacks.onSelect(d.data.id);
    });

    // Route every camera move through applyPosition (clamped). Whatever
    // family-chart asks for (initial fit, 'fit', 'main_to_middle') is replaced
    // by our own positioning; family-chart itself only lays out the cards.
    f3Chart.setBeforeUpdate((props: { initial?: boolean; tree_position?: string }) => {
      pending =
        requested ??
        (props.tree_position === 'inherit' && !props.initial
          ? { kind: 'inherit' }
          : mode === 'overview'
            ? { kind: 'overviewFit', centerId: focusId }
            : { kind: 'center' });
      requested = null;
      props.initial = false;
      props.tree_position = 'inherit';
    });
    f3Chart.setAfterUpdate((props: { transition_time?: number }) => {
      applyPosition(pending, props.transition_time ?? TRANSITION_MS);
    });

    chart = f3Chart;

    const target = zoomTarget();
    const zoom = target?.__zoomObj;
    if (zoom) {
      zoom.scaleExtent([MIN_SCALE, MAX_SCALE]);
      zoom.on('zoom.legibility', (e: d3.D3ZoomEvent<Element, unknown>) => {
        container.dataset.zoomK = String(e.transform.k);
        if (DEV && e.transform.k < MIN_SCALE - 1e-6) {
          console.error(`[tree] zoom scale ${e.transform.k} is below MIN_SCALE ${MIN_SCALE}`);
        }
      });
    }

    f3Chart.updateMainId(mainId);
    requested = position;
    // First paint without card animation so the camera lands immediately.
    f3Chart.updateTree({ initial: false, transition_time: 0 } as never);
  }

  function render(position: Position, transition = TRANSITION_MS) {
    if (!chart) return;
    requested = position;
    chart.updateTree({ tree_position: 'inherit', transition_time: transition } as never);
  }

  // Re-lay out if the viewport crosses the mobile breakpoint (focus mode only;
  // overview looks the same at any width).
  function onResize() {
    if (mode === 'focus' && isNarrowViewport() !== narrow && focusId) {
      build('focus', focusId, { kind: 'center', id: focusId });
    }
  }
  window.addEventListener('resize', onResize);

  if (focusId) build('focus', focusId, { kind: 'center', id: focusId });

  return {
    update(next: RenderDatum[]) {
      data = next;
      if (!chart) return;
      const current = chart.store.getMainId?.() as string | undefined;
      chart.updateData(next as never);
      // The main person may have been deleted: fall back to someone present.
      if (current && !has(current)) {
        const fallback = focusId && has(focusId) ? focusId : next[0]?.id;
        if (fallback) {
          if (mode === 'focus') focusId = fallback;
          chart.updateMainId(fallback);
          render({ kind: 'center', id: fallback });
          return;
        }
      }
      if (focusId && !has(focusId)) focusId = next[0]?.id;
      render({ kind: 'inherit' });
    },
    focus(id: string) {
      if (!has(id)) return;
      focusId = id;
      if (mode !== 'focus' || !chart) {
        build('focus', id, { kind: 'center', id });
        return;
      }
      chart.updateMainId(id);
      render({ kind: 'center', id });
    },
    overview(rootId: string, centerId?: string) {
      if (centerId && has(centerId)) focusId = centerId;
      const root = has(rootId) ? rootId : focusId;
      if (!root) return;
      build('overview', root, { kind: 'overviewFit', centerId: focusId });
    },
    getMode: () => mode,
    destroy() {
      window.removeEventListener('resize', onResize);
      chart = null;
      container.innerHTML = '';
    },
  };
}
