import { around } from '../chains.ts';
import type { Hold, MapData, StoryDetails, TimelinePage } from '../contract.ts';
import { ranges } from '../ranges.ts';
import type { SeriesRow } from '../state.ts';
import { tally } from '../status.ts';
import { TIMELINE } from '../timeline-data.ts';
import { lately, type Matcher, today, waits } from './match.ts';
import { suggest } from './next.ts';
import type { Notes } from './notes.ts';
import { linkKey, type Order, written } from './order.ts';
import type { Edit, Entry, Placed, Publisher, Wish } from './types.ts';

/** A timeline, and a single story, as the screen shows them. */
export function createViews({ shipped, entriesOf, entry, publisherOf }: Order, { issuesOf, look }: Matcher, { note, noted }: Notes) {
  /** "2012–13", from when issues came out. */
  const span = (list: Placed[]) => {
    const years = list.map((i) => i.sold?.slice(0, 4)).filter(Boolean).sort() as string[];
    const [from, to] = [years[0], years.at(-1)];
    return !from ? '' : from === to ? from : `${from}–${from.slice(0, 2) === to!.slice(0, 2) ? to!.slice(2) : to}`;
  };
  /** One line for each series, with the year it began, its writers, and when these issues came out: "Avengers (2013) by Jonathan Hickman #1–17 (2012–13)". The story's own years do until every issue is known. */
  const described = (e: Entry, list: Placed[], used: Map<number, SeriesRow>) => e.parts.map((p, part) => {
    const mine = list.filter((i) => i.part === part);
    const years = e.when && (e.parts.length === 1 || mine.some((i) => !i.sold)) ? e.when.replace(/^[A-Z][a-z]/, (c) => c.toLowerCase()) : span(mine);
    const s = used.get(part);
    // A series is dated by its first cover, which can be a year after it went on sale. That would look odd beside this very issue.
    const first = s && issuesOf(s).inOrder[0];
    const sold = first?.store && mine.some((i) => i.issue === first.id) ? Number(first.store.slice(0, 4)) : 9999;
    const began = s?.year ? Math.min(s.year, sold) : (p.began ?? p.year);
    return `${p.name}${began ? ` (${began})` : ''}${p.writers ? ` by ${p.writers}` : ''} #${ranges(mine.map((i) => i.number))}${years ? ` (${years})` : ''}`;
  });

  function page(publisher: Publisher): TimelinePage {
    const { items, links, reads, skipped } = look();
    const { name, lanes, map, sections, sources } = TIMELINE[publisher];
    const passed = noted('passed');
    const wishes = noted<Wish>('reading');
    const all = entriesOf(publisher).map((e) => {
      const { list, used } = items(e);
      const last = Math.max(0, ...list.map((i) => i.read));
      const wish = wishes.get(e.id);
      return { e, list, used, last, read: list.filter((i) => i.read).length, passed: passed.has(e.id), finished: !list.some(waits), wish: wish && (wish.on || wish.after >= last) ? wish.on : null };
    });
    type Story = (typeof all)[number];
    return {
      name, lanes, map: map as MapData, sections, sources: sources as [string, string][], gone: shipped[publisher].filter((e) => note(`gone:${e.id}`)).map((e) => ({ id: e.id, title: note<Edit>(`edit:${e.id}`)?.title ?? e.title })), ...suggest(all, { reads, skipped, links, issuesOf }),
      entries: all.map(({ e, list, used, read, passed, finished }) => ({
        id: e.id, section: e.section, lane: e.lane, also: e.also ?? [], title: e.title, by: e.by, about: e.about, how: e.how ?? '', year: e.years[0] || Number(span(list).slice(0, 4)) || null,
        issues: described(e, list, used), total: list.length, read, finished, passed, out: list.some((i) => i.out), sale: e.out && e.out > today() ? e.out : null,
      })),
    };
  }
  function story(id: string): StoryDetails {
    const e = entry(id);
    const { items, links, reads, skipped } = look();
    const { list, used } = items(e);
    const counts = (s: SeriesRow) => {
      const all = issuesOf(s).inOrder;
      return { hold: s.hold as Hold, inLibrary: s.mine, ...tally(all, reads, skipped) };
    };
    return {
      id, publisher: publisherOf(id), title: e.title, when: e.when || span(list), by: e.by, about: e.about, how: e.how ?? '', main: Boolean(e.main), lane: e.lane, passed: Boolean(note(`passed:${id}`)),
      out: e.out ?? null, coming: e.next && e.next[1]! > today() ? (e.next as [string, string]) : null, own: e.own ?? null, edited: Boolean(e.edited), ...around(id, (other) => Boolean(note(`gone:${other}`))),
      parts: e.parts.map((p, part) => {
        const s = used.get(part);
        const mine = list.filter((i) => i.part === part);
        const link = links.get(linkKey(e, p));
        return { name: p.name, year: p.year, numbers: ranges(mine.map((i) => i.number)), written: written(e, part, mine), fixed: Boolean(p.series), series: s ? { id: s.id, name: s.name, year: s.year, ...counts(s) } : null, missing: mine.filter((i) => !i.issue && i.out).length, tried: lately(link), corrected: Boolean(link?.series) };
      }),
      items: list.map(({ series: _, lost: __, sold: ___, ...i }) => i),
    };
  }
  return { page, story };
}
