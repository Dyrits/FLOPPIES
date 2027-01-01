/** Where you were in a stack of foldable cover rows when you opened a series, kept in browser history for going back. */
export interface ReturnSpot<Extra = Record<string, never>> {
  anchor: string;
  top: number;
  /** How far the row's rail was scrolled sideways. */
  along: number;
  open: string[];
  extra: Extra;
}

export interface SpotAdapter {
  readState(): Record<string, unknown> | null | undefined;
  replaceState(next: Record<string, unknown>): void;
  find(anchor: string): { top: number; setAlong(along: number): void } | null;
  scrollBy(dy: number): void;
  schedule(work: () => void): () => void;
}

export function readSpot<Extra>(adapter: SpotAdapter, key: string): ReturnSpot<Extra> | undefined {
  const raw = adapter.readState()?.[key];
  if (!raw || typeof raw !== 'object') return undefined;
  const spot = raw as Partial<ReturnSpot<Extra>>;
  if (typeof spot.anchor !== 'string' || typeof spot.top !== 'number' || typeof spot.along !== 'number' || !Array.isArray(spot.open)) return undefined;
  return spot as ReturnSpot<Extra>;
}

export function saveSpot<Extra>(adapter: SpotAdapter, key: string, spot: ReturnSpot<Extra>): void {
  const current = adapter.readState();
  adapter.replaceState({ ...(current && typeof current === 'object' ? current : {}), [key]: spot });
}

/** Restores sideways rail scroll and vertical position relative to the anchor once layout settles. */
export function restoreSpot(adapter: SpotAdapter, spot: Pick<ReturnSpot<unknown>, 'anchor' | 'top' | 'along'>, onRun?: () => void): () => void {
  return adapter.schedule(() => {
    onRun?.();
    const hit = adapter.find(spot.anchor);
    if (!hit) return;
    hit.setAlong(spot.along);
    adapter.scrollBy(hit.top - spot.top);
  });
}

export function toggleRow(open: Set<string>, id: string, isOpen: boolean): void {
  if (isOpen) open.add(id);
  else open.delete(id);
}

/** Reads vertical position and horizontal rail offset from a clicked anchor or its row section. */
export function measureAnchor(el: Element): { top: number; along: number } {
  const rail = el.closest('.rail') ?? el.querySelector('.rail');
  return { top: el.getBoundingClientRect().top, along: rail?.scrollLeft ?? 0 };
}

export function browserSpotAdapter(root?: () => ParentNode | null): SpotAdapter {
  return {
    readState: () => history.state as Record<string, unknown> | null | undefined,
    replaceState: (next) => history.replaceState(next, ''),
    find(anchor) {
      const container = root ? root() : document;
      const el = container?.querySelector(`[data-spot="${CSS.escape(anchor)}"]`);
      if (!el) return null;
      const rail = el.closest('.rail') ?? el.querySelector('.rail');
      return {
        top: el.getBoundingClientRect().top,
        setAlong(along) { if (rail) rail.scrollLeft = along; },
      };
    },
    scrollBy: (dy) => scrollBy(0, dy),
    schedule(work) {
      const frame = requestAnimationFrame(work);
      return () => cancelAnimationFrame(frame);
    },
  };
}
