import type { Publisher, TimelinePage, TimelineStory } from '../../../server/contract.ts';
import type { Show } from '../ui.tsx';

/** What the timeline list is narrowed down to: some words, or one universe whose name is shown in the field. */
export interface TimelineFind { text: string; lane: string | null; of?: Publisher }

export interface TimelineViewState {
  find: TimelineFind;
  only: Show;
  wide: boolean;
  open: Set<number> | null;
  shut: Set<number>;
  story: string | null;
}

export interface TimelineView {
  typed: string;
  on: boolean;
  sure: number;
  maybe: number;
  found: TimelineStory[];
  shown: TimelineStory[];
  flat: boolean;
  active: Set<string>;
  sections: Set<number>;
  isListed: (e: TimelineStory) => boolean;
  isSectionOpen: (n: number) => boolean;
}

/** Reads the `?story=<id>` query parameter from a URL search string. */
export const storyParam = (search: string): string | null => new URLSearchParams(search).get('story') || null;

/** Derives filtered entries, counts, and open sections for one publisher's timeline. */
export function computeTimelineView(page: TimelinePage | undefined, state: TimelineViewState, fits: number[] | null): TimelineView {
  const { find, only, wide, open, shut, story } = state;
  const typed = find.lane ? '' : find.text;
  const on = Boolean(find.lane || typed.trim());
  const sure = fits?.filter((n) => n === 2).length ?? 0;
  const maybe = fits?.filter((n) => n === 1).length ?? 0;
  const chosen = (e: TimelineStory, i: number) => (find.lane ? [e.lane, ...e.also].includes(find.lane) : !fits || fits[i]! >= (wide || !sure ? 1 : 2));
  const found = page?.entries.filter(chosen) ?? [];
  const isListed = (e: TimelineStory) => only === 'all' || (only === 'read' ? e.finished : !e.finished && !e.passed);
  // The story that is open stays visible, even when you have just read its last issue.
  const shown = found.filter((e) => isListed(e) || e.id === story);
  // Few enough to see them all at once.
  const flat = on || only === 'read';
  const active = new Set(page?.reading.map((n) => n.entry));
  const suggested = page?.entries.filter((e) => active.has(e.id) || e.id === page.direct?.entry) ?? [];
  const sections = open ?? new Set(suggested.length ? suggested.map((e) => e.section) : [0]);
  const isSectionOpen = (n: number) => (flat ? !shut.has(n) : sections.has(n));
  return { typed, on, sure, maybe, found, shown, flat, active, sections, isListed, isSectionOpen };
}

/** Transitions needed to reveal a target story: clears blocking filters, opens its section, and selects it. */
export function revealStory(page: TimelinePage | undefined, state: TimelineViewState, fits: number[] | null, id: string) {
  const entry = page?.entries.find((x) => x.id === id);
  if (!entry) return null;
  const view = computeTimelineView(page, state, fits);
  const clearFind = view.on && !view.found.includes(entry);
  const resetOnly = !view.isListed(entry);
  const shut = clearFind ? new Set<number>() : new Set([...state.shut].filter((n) => n !== entry.section));
  const open = new Set(view.sections).add(entry.section);
  return { clearFind, resetOnly, open, shut, story: id };
}

/** Toggles one section open or closed, respecting flat (filtered) vs normal mode. */
export function toggleSection(view: Pick<TimelineView, 'flat' | 'sections'>, shut: Set<number>, n: number): { open?: Set<number>; shut?: Set<number> } {
  if (view.flat) {
    const next = new Set(shut);
    if (!next.delete(n)) next.add(n);
    return { shut: next };
  }
  const next = new Set(view.sections);
  if (!next.delete(n)) next.add(n);
  return { open: next };
}
