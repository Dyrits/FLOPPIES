import { DAY } from '../client.ts';
import { fromMetron } from '../metron.ts';
import { annual, plain } from '../ranking.ts';
import { clean, fromFurthestRead, numberOf } from '../ranges.ts';
import type { Listed, SeriesRow, State } from '../state.ts';
import type { Notes } from './notes.ts';
import { linkKey, type Order } from './order.ts';
import type { Entry, Link, Part, Placed } from './types.ts';

export const today = () => new Date().toISOString().slice(0, 10);
/** Whether a series was looked for within the last day. */
export const lately = (link: Link | null | undefined) => Boolean(link && Date.now() - link.tried < DAY);
/** Out, not read, and still to be expected. A wrapped series counts as read, and an issue nobody has can't be waited for. */
export const waits = (i: Placed) => !i.read && !i.skipped && !i.lost && i.series?.hold !== 'wrapped';
/** What is waiting in a story: what follows the furthest issue read, then gaps before it. */
export const waiting = (list: Placed[]) => fromFurthestRead(list, (i) => i.read).filter((i) => i.out && waits(i));

/** From names and numbers to the issues in your log. */
export function createMatcher(state: State, { shipped }: Order, { noted }: Notes) {
  const lists = new Map<number, { byNumber: Map<string, Listed>; inOrder: Listed[] }>();
  function issuesOf(s: SeriesRow) {
    const inOrder = state.list(s.id);
    const hit = lists.get(s.id);
    if (hit?.inOrder === inOrder) return hit;
    const byNumber = new Map<string, Listed>();
    for (const i of inOrder) { const n = numberOf(i); if (!byNumber.has(n)) byNumber.set(n, i); }
    const list = { byNumber, inOrder };
    lists.set(s.id, list);
    return list;
  }

  /** The series of each name that the timeline knows, with the year each began and the numbers used. */
  const namesakes = new Map<string, Map<number, Set<string>>>();
  for (const e of Object.values(shipped).flat()) for (const i of e.list) {
    const p = e.parts[i.part]!, year = p.year ?? p.began;
    if (!year) continue;
    const years = namesakes.get(plain(p.name)) ?? new Map<number, Set<string>>();
    namesakes.set(plain(p.name), years);
    years.set(year, (years.get(year) ?? new Set()).add(clean(i.number)));
  }
  /** Whether a series is another one of the same name: Hickman's New Avengers #12 is not Ewing's, though they are a year apart. */
  function another(p: Part, s: SeriesRow) {
    const own = p.year ?? p.began, years = namesakes.get(plain(p.name));
    if (!own || !s.year || !years || years.size < 2) return false;
    const apart = Math.min(...[...years.keys()].map((y) => Math.abs(y - s.year!)));
    // A run that went on under old numbers can be filed under any year, so the numbers have to fit as well.
    return Math.abs(own - s.year) > apart && [...years].some(([y, numbers]) => Math.abs(y - s.year!) === apart && [...numbers].some((n) => issuesOf(s).byNumber.has(n)));
  }

  /** Everything one request needs to know about the log. */
  function look() {
    // A copy: what is looked at stays as it was, whatever is written meanwhile.
    const series = [...state.series().values()];
    const byId = new Map(series.map((s) => [s.id, s]));
    const byName = Map.groupBy(series, (s) => plain(s.name));
    const reads = new Map([...state.reads()].map(([issue, ids]) => [issue, ids.at(-1)!]));
    const skipped = new Set(state.skipped());
    const links = noted<Link>('series');
    const moved = noted<number>('moved');

    const known = new Map<Part, Set<SeriesRow>>();
    const strangers = (p: Part) => { let set = known.get(p); if (!set) known.set(p, set = new Set((byName.get(plain(p.name)) ?? []).filter((s) => another(p, s)))); return set; };
    const chosen = (e: Entry, p: Part) => {
      const id = p.series ?? links.get(linkKey(e, p))?.series ?? 0;
      return byId.get(moved.get(String(id)) ?? id) ?? byId.get(id);
    };
    /** The issue meant by a number: from the series you chose, or the one of that name with that number out in the right years. */
    const find = (e: Entry, p: Part, number: string, added = false): { issue: Listed; series: SeriesRow } | null => {
      const wanted = clean(number);
      const pick = chosen(e, p);
      const inside = pick && issuesOf(pick);
      // A one-shot you chose is meant whatever its number: "Annual 2001" may be a series with one #1.
      const direct = inside && (inside.byNumber.get(wanted) ?? (inside.inOrder.length === 1 && e.list.filter((i) => e.parts[i.part] === p).length === 1 ? inside.inOrder[0] : undefined));
      if (direct) return { issue: direct, series: pick };
      let best: { issue: Listed; series: SeriesRow; score: number[] } | null = null;
      const others = strangers(p);
      for (const s of byName.get(plain(p.name)) ?? []) {
        const issue = issuesOf(s).byNumber.get(wanted);
        if (!issue || (!added && others.has(s))) continue;
        const year = Number((issue.date ?? issue.store)?.slice(0, 4)) || s.year || 0;
        const [from, to] = e.years as [number, number];
        // An issue you added can be from any year.
        if (!added && (year < from - 1 || year > to + 1)) continue;
        // Two series of one name can begin the same year. A cover is dated two months late.
        if (!added && e.sold) {
          const sold = issue.store ?? (issue.date && new Date(Date.parse(issue.date.replaceAll('-00', '-01')) - 61 * DAY).toISOString().slice(0, 10));
          if (sold && ((e.sold[0] && sold < e.sold[0]) || (e.sold[1] && sold >= e.sold[1]))) continue;
        }
        const score = [p.year && s.year ? Math.min(2, Math.abs(p.year - s.year)) : 0, year < from ? from - year : year > to ? year - to : 0, s.mine ? 0 : 1, fromMetron(s.id) ? 0 : 1, -(s.year ?? 0)];
        const first = best ? score.findIndex((n, i) => n !== best!.score[i]) : 0;
        if (first >= 0 && (!best || score[first]! < best.score[first]!)) best = { issue, series: s, score };
      }
      if (best || pick) return best;
      const yearly = annual(p.name, number);
      for (const s of yearly ? series : []) {
        const fit = yearly!.fits(s);
        const issue = fit && (issuesOf(s).byNumber.get(String(yearly!.year)) ?? (fit.dated ? issuesOf(s).byNumber.get('1') ?? (issuesOf(s).inOrder.length === 1 ? issuesOf(s).inOrder[0] : undefined) : undefined));
        if (issue) return { issue, series: s };
      }
      return null;
    };
    const isOut = (e: Entry, number: string, issue: Listed | null) => {
      const now = today();
      if (issue?.store) return issue.store <= now;
      if (e.out && e.out > now) return false;
      const ahead = e.next ? Number(number) - Number(e.next[0]) : -1;
      // Monthly from the one with a known date.
      return !(ahead >= 0) || new Date(Date.parse(e.next![1]!) + ahead * 28 * DAY).toISOString().slice(0, 10) <= now;
    };
    const item = (e: Entry, part: number, number: string, issue: Listed | null, series: SeriesRow | null): Placed => ({
      series, lost: false, sold: issue?.store ?? issue?.date ?? null,
      part, number, issue: issue?.id ?? null, read: issue ? (reads.get(issue.id) ?? 0) : 0, skipped: Boolean(issue && skipped.has(issue.id)), hasCover: Boolean(issue?.hasCover), date: issue?.date ?? null, out: isOut(e, number, issue),
    });
    /** A series that is still running grows on its own: its new issues follow the last one of its part. */
    function grow(e: Entry, list: Placed[]) {
      const open = e.parts.flatMap((p, part) => (p.open ? [{ part, last: list.findLastIndex((i) => i.part === part) }] : []));
      if (!open.length) return;
      const listed = new Set(list.map((i) => i.issue));
      // From the back, so that what is put in doesn't move the places still to come.
      for (const { part, last } of open.sort((a, b) => b.last - a.last)) {
        const end = list[last];
        // Where the story takes the same series up again later, new issues belong there.
        if (!end?.series || !end.issue || list.slice(last + 1).some((i) => i.series === end.series)) continue;
        const all = issuesOf(end.series).inOrder;
        const place = new Map(all.map((i, n) => [i.id, n]));
        if (!place.has(end.issue)) continue;
        const more = all.slice(place.get(end.issue)! + 1).filter((i) => !listed.has(i.id));
        list.splice(last + 1, 0, ...more.map((i) => item(e, part, clean(i.number), i, end.series)));
      }
    }
    const items = (e: Entry) => {
      const used = new Map<number, SeriesRow>();
      const list = e.list.map(({ part, number, added }) => {
        const hit = find(e, e.parts[part]!, number, Boolean(added));
        if (hit && !used.has(part)) used.set(part, hit.series);
        return item(e, part, number, hit?.issue ?? null, hit?.series ?? null);
      });
      grow(e, list);
      if (used.size) for (const i of list) i.lost = !i.issue && i.out && lately(links.get(linkKey(e, e.parts[i.part]!)));
      return { list, used };
    };
    return { items, find, links, byId, reads, skipped };
  }
  return { issuesOf, look };
}
export type Matcher = ReturnType<typeof createMatcher>;
