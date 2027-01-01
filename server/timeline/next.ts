import type { NextIssue, ReadingCard } from '../contract.ts';
import type { Listed, SeriesRow } from '../state.ts';
import { seriesStatus, tally } from '../status.ts';
import { lately, waiting, waits } from './match.ts';
import { linkKey } from './order.ts';
import type { Entry, Link, Placed } from './types.ts';

/** A story of the timeline as far as your log goes. `wish` is your word on it, while that still holds. */
export interface Story { e: Entry; list: Placed[]; last: number; read: number; passed: boolean; finished: boolean; wish: boolean | null }
interface Log { reads: ReadonlyMap<number, number>; skipped: ReadonlySet<number>; links: Map<string, Link>; indexed: (s: SeriesRow) => { inOrder: Listed[] } }

/**
 * What to read: a card for each thing you are reading, one for the first unread issue of the whole order when no other card
 * shows it, and, with a single card, what comes after it.
 */
export function suggest<S extends Story>(all: S[], { reads, skipped, links, indexed }: Log): { reading: ReadingCard[]; direct: ReadingCard | null; then: NextIssue[] } {
  const status = new Map<SeriesRow, 'reading' | 'aside' | ''>();
  /** As on the shelf: reading, set aside (paused, dropped, wrapped or removed), or neither. */
  const statusOf = (s: SeriesRow) => {
    let known = status.get(s);
    if (known === undefined) {
      const counts = tally(indexed(s).inOrder, reads, skipped);
      const st = seriesStatus({ hold: s.hold, ...counts });
      known = st === 'paused' || st === 'dropped' || s.hold === 'wrapped' || (!s.mine && counts.done > 0) ? 'aside' : s.mine && st === 'reading' ? 'reading' : '';
      status.set(s, known);
    }
    return known;
  };
  const ready = (i: Placed) => i.out && waits(i) && (!i.series || statusOf(i.series) !== 'aside');
  /** What is left of a story: what follows the furthest issue read, then gaps before it. */
  const left = (x: Story) => waiting(x.list).filter(ready);
  const show = (x: Story, i: Placed) => {
    const p = x.e.parts[i.part]!;
    return { entry: x.e.id, title: x.e.title, name: p.name, part: i.part, number: i.number, issue: i.issue, hasCover: i.hasCover, tried: lately(links.get(linkKey(x.e, p))) };
  };

  // Stories can share issues. Such an issue counts for the first one it is in.
  const home = new Map<number, Story>();
  const timeline: { x: Story; i: Placed }[] = [];
  for (const x of all) for (const i of x.list) if (i.issue && !home.has(i.issue)) { home.set(i.issue, x); timeline.push({ x, i }); }
  const picked = new Set<Story>();
  for (const x of all) {
    const latest = x.list.find((i) => i.read && i.read === x.last);
    if (x.wish || (latest && !x.finished && home.get(latest.issue!) === x && statusOf(latest.series!) !== 'aside')) picked.add(x);
  }
  // A series you are reading goes on in a later story once the one before is done.
  const follow: { x: Story; series: SeriesRow }[] = [];
  for (const [series, list] of Map.groupBy(timeline, ({ i }) => i.series!)) {
    if (statusOf(series) !== 'reading' || (series.hold !== 'reading' && !list.some(({ i }) => i.read))) continue;
    const next = list.slice(list.findLastIndex(({ i }) => i.read) + 1).find(({ x, i }) => !x.passed && ready(i));
    if (next) follow.push({ x: next.x, series });
  }
  for (const { x, series } of follow) if (![...picked].some((o) => o !== x && o.wish !== false && o.list.some((i) => i.series === series && ready(i)))) picked.add(x);

  const keyOf = (x: Story, i: Placed) => `${i.issue ?? `${x.e.id}/${i.part}/${i.number}`}`;
  const offered = new Set<string>();
  const reading = all.filter((x) => picked.has(x) && !x.passed && x.wish !== false).flatMap((x) => {
    const [first] = left(x);
    const key = first && keyOf(x, first);
    if (!first || offered.has(key!)) return [];
    offered.add(key!);
    return [{ x, card: { ...show(x, first), read: x.read, total: x.list.length } }];
  });
  // Always the first unread issue of the whole order, gaps included. Left out when a card shows that very issue.
  // Pausing takes a story or a series off the top, not out of the order: a long series can hold many stories. Skipping a story or dropping a series is what passes one over.
  const unread = (i: Placed) => i.out && waits(i) && i.series?.hold !== 'dropped';
  const direct = all.find((x) => !x.passed && x.list.some(unread));
  const first = direct && direct.list.find(unread)!;
  const apart = first && !offered.has(keyOf(direct, first));
  const cards = [...reading.map(({ card }) => card), ...(apart ? [{ ...show(direct, first), read: direct.read, total: direct.list.length }] : [])];
  // With a single card there is room for what comes after it.
  const only = cards.length === 1 ? all.findIndex((x) => x.e.id === cards[0]!.entry) : -1;
  const then: ReturnType<typeof show>[] = [];
  const shown = new Set(apart ? [...offered, keyOf(direct, first)] : offered);
  if (only >= 0) for (const x of all.slice(only)) {
    if (then.length >= 11) break;
    if (!x.passed && (apart || x.wish !== false)) for (const i of apart ? x.list.filter(unread) : left(x)) {
      if (then.length >= 11 || shown.has(keyOf(x, i))) continue;
      shown.add(keyOf(x, i));
      then.push(show(x, i));
    }
  }
  return { reading: reading.map(({ card }) => card), direct: apart ? cards.at(-1)! : null, then };
}
