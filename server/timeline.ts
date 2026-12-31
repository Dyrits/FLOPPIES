import { DAY } from './client.ts';
import type { createComics } from './comics.ts';
import { HttpError } from './errors.ts';
import { around } from './chains.ts';
import { fromMetron } from './metron.ts';
import { WRITER } from './people.ts';
import { annual, plain } from './ranking.ts';
import { expand, ranges, rearrange, type Step } from './ranges.ts';
import type { Listed, SeriesRow, State } from './state.ts';
import { TIMELINE } from './timeline-data.ts';

/** `parts` are [series, first year if it's needed to tell it apart, first year to show until the series is known, writers]. `runs` are [part, issue numbers], in reading order. `of` is the longer story this one was cut from. */
export interface TimelineEntry {
  id: string; section: number; lane: string; also?: string[]; title: string; when: string; years: number[]; by: string; about: string; how?: string; main?: number;
  parts: (string | number | null)[][]; runs: (string | number)[][]; open?: number; out?: string; next?: string[]; of?: string;
  /** [on sale from, on sale before], where another series of the same name began the same year. */
  sold?: (string | null)[];
}
export interface TimelineData {
  name: string; lanes: { key: string; name: string; color: string; x: number }[]; map: unknown; sections: { title: string; lead: string; lanes: string[] }[]; entries: TimelineEntry[]; sources: string[][];
}
export type Publisher = keyof typeof TIMELINE;
/** One of your own entries, as stored. A part is [series name, year, series id, issue numbers, 1 when new issues join it, writers]. */
type OwnPart = [name: string, year: number | null, series: number, numbers: string, open: 0 | 1, writers?: string];
interface OwnRow { id: number; publisher: Publisher; after: string; lane: string; title: string; main: number; about: string; parts: string }

interface Part { name: string; year: number | null; began?: number; writers?: string; series: number | null; numbers?: string }
interface Entry extends Omit<TimelineEntry, 'parts' | 'runs'> { parts: Part[]; list: Step[]; own?: { id: number; after: string }; edited?: boolean; /** What it was put after, if that was your choice. */ after?: string }
/** What you changed in a story that came with the app. The rest still follows the app. */
interface Edit { title?: string; about?: string; how?: string; lane?: string; after?: string; issues?: { parts: Part[]; list: Step[]; open: boolean } }
interface Item { part: number; number: string; issue: number | null; read: number; skipped: boolean; hasCover: boolean; date: string | null; out: boolean }
/** `series` is null while nothing is found. `lost` means looked for in vain, though the rest of the story was found. */
interface Placed extends Item { /** When it went on sale, or else its cover date. */ sold: string | null; series: SeriesRow | null; lost: boolean }

/** One way of writing each number: GCD has "30 [471]", others "1/2" and "1,000,000". */
const clean = (n: string) => {
  const t = n.trim().toLowerCase().replace(/(?<=.)\s*[[(].*$/, '').replace(/,/g, '').replace(/^0+(?=\d)/, '');
  return t === '1/2' || t === '0.5' || t === '.5' ? '½' : t;
};
const today = () => new Date().toISOString().slice(0, 10);

/** The reading order of two universes. It holds issues, never editions, and what you have read of it follows from your log. */
export function createTimeline(state: State, comics: ReturnType<typeof createComics>) {
  const { db } = state;
  const shipped = Object.fromEntries(Object.entries(TIMELINE).map(([key, t]) => [key, t.entries.map((e): Entry => ({
    ...e, parts: e.parts.map(([name, year, began, writers]) => ({ name: String(name), year: year as number | null, ...(began && { began: Number(began) }), ...(writers && { writers: String(writers) }), series: null })),
    list: e.runs.flatMap(([part, numbers]) => String(numbers).split(' ').map((number) => ({ part: Number(part), number }))),
  }))])) as Record<Publisher, Entry[]>;

  // ---- what is stored
  const note = <T,>(key: string) => { const value = state.note(key); return value === null ? null : (JSON.parse(value) as T); };
  const setNote = (key: string, value: unknown) => void (value === null ? db.prepare('DELETE FROM timeline_notes WHERE key = ?').run(key) : db.prepare('INSERT OR REPLACE INTO timeline_notes (key, value) VALUES (?, ?)').run(key, JSON.stringify(value)));
  /** Which series a part stands for. A year makes the name exact, so a correction then holds everywhere. */
  const seriesKey = (e: Entry, p: Part) => `series:${p.year && !e.sold ? '' : `${e.id}|`}${plain(p.name)}|${p.year ?? ''}`;
  const linkKey = (e: Entry, p: Part) => seriesKey(e, p).slice('series:'.length);
  interface Link { series: number | null; tried: number }

  /** Every note of one kind, by what follows "kind:". */
  const noted = <T,>(kind: string) => new Map([...state.notes()].flatMap(([key, value]) => (key.startsWith(`${kind}:`) ? [[key.slice(kind.length + 1), JSON.parse(value) as T] as const] : [])));
  const edited = (e: Entry, { issues, after, ...rest }: Edit): Entry => ({
    ...e, ...rest, ...(rest.lane && { also: e.also?.filter((k) => k !== rest.lane) }), edited: true, ...(after !== undefined && { after }),
    ...(issues && { parts: issues.parts, list: issues.list, when: '', open: issues.open ? 1 : undefined }),
  });
  /** The whole order: what came with the app, with your changes, and your own entries. Those you placed go right after the one they follow. */
  function entriesOf(publisher: Publisher): Entry[] {
    const edits = noted<Edit>('edit');
    const all = shipped[publisher].map((e) => { const edit = edits.get(e.id); return edit ? edited(e, edit) : e; });
    const mine: Entry[] = [];
    for (const row of db.prepare('SELECT * FROM timeline_added WHERE publisher = ? ORDER BY id').all(publisher) as unknown as OwnRow[]) {
      const parts = JSON.parse(row.parts) as OwnPart[];
      mine.push({
        id: `own-${row.id}`, section: 0, lane: row.lane, title: row.title, when: '', years: [0, 9999], by: '', about: row.about, main: row.main,
        parts: parts.map(([name, year, series, numbers, , writers]) => ({ name, year, series, numbers, ...(writers && { writers }) })), list: parts.flatMap(([, , , numbers], part) => numbers.split(' ').map((number) => ({ part, number }))),
        ...(parts.at(-1)![4] && { open: 1 }), own: { id: row.id, after: row.after }, after: row.after,
      });
    }
    // Something moved behind a story that is gone stays where it was.
    const ids = new Set([...all, ...mine].map((e) => e.id));
    const moved = (e: Entry) => e.after !== undefined && (!e.after || ids.has(e.after));
    const list = all.filter((e) => !moved(e));
    let waiting = [...mine, ...all.filter(moved)];
    while (waiting.length) {
      const later = waiting.filter((e) => {
        const at = e.after ? list.findIndex((o) => o.id === e.after) : -1;
        if (e.after && at < 0) return true;
        list.splice(at + 1, 0, { ...e, section: (list[at] ?? list[0] ?? e).section });
        return false;
      });
      if (later.length === waiting.length) { const last = list.at(-1)!.section; list.push(...later.map((e) => ({ ...e, section: last }))); break; }
      waiting = later;
    }
    // Only now, so that what follows a story you removed stays in its place.
    const gone = noted<1>('gone');
    return gone.size ? list.filter((e) => !gone.has(e.id)) : list;
  }
  const publisherOf = (id: string): Publisher => {
    const own = /^own-(\d+)$/.exec(id);
    const found = own ? db.prepare('SELECT publisher FROM timeline_added WHERE id = ?').get(Number(own[1]))?.publisher : id.split('-')[0];
    if (found !== 'marvel' && found !== 'dc') throw new HttpError(404, 'That is not in the timeline.');
    return found;
  };
  const entry = (id: string) => {
    const found = entriesOf(publisherOf(id)).find((e) => e.id === id);
    if (!found) throw new HttpError(404, 'That is not in the timeline.');
    return found;
  };

  // ---- from names and numbers to the issues in the log
  const lists = new Map<number, { byNumber: Map<string, Listed>; inOrder: Listed[] }>();
  function issuesOf(s: SeriesRow) {
    const inOrder = state.list(s.id);
    const hit = lists.get(s.id);
    if (hit?.inOrder === inOrder) return hit;
    const byNumber = new Map<string, Listed>();
    for (const i of inOrder) { const n = i.number === '[nn]' ? '1' : clean(i.number); if (!byNumber.has(n)) byNumber.set(n, i); }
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

    const known = new Map<Part, Set<SeriesRow>>();
    const strangers = (p: Part) => { let set = known.get(p); if (!set) known.set(p, set = new Set((byName.get(plain(p.name)) ?? []).filter((s) => another(p, s)))); return set; };
    const chosen = (e: Entry, p: Part) => byId.get(p.series ?? links.get(linkKey(e, p))?.series ?? 0);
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
    const items = (e: Entry) => {
      const used = new Map<number, SeriesRow>();
      const item = (part: number, number: string, issue: Listed | null, series: SeriesRow | null): Placed => ({
        series, lost: false, sold: issue?.store ?? issue?.date ?? null,
        part, number, issue: issue?.id ?? null, read: issue ? (reads.get(issue.id) ?? 0) : 0, skipped: Boolean(issue && skipped.has(issue.id)), hasCover: Boolean(issue?.hasCover), date: issue?.date ?? null, out: isOut(e, number, issue),
      });
      const list = e.list.map(({ part, number, added }) => {
        const hit = find(e, e.parts[part]!, number, Boolean(added));
        if (hit && !used.has(part)) used.set(part, hit.series);
        return item(part, number, hit?.issue ?? null, hit?.series ?? null);
      });
      // A series that is still running grows on its own.
      const end = e.list.at(-1);
      const running = e.open && end && list.at(-1)!.series;
      if (running) {
        const all = issuesOf(running).inOrder;
        const at = all.findIndex((i) => i.id === list.at(-1)!.issue);
        if (at >= 0) for (const i of all.slice(at + 1)) list.push(item(end.part, clean(i.number), i, running));
      }
      if (used.size) for (const i of list) i.lost = !i.issue && i.out && lately(links.get(linkKey(e, e.parts[i.part]!)));
      return { list, used };
    };
    return { items, find, links, byId, reads, skipped };
  }

  // ---- the page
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

  /** Your word on a story: suggest it, or leave it alone. Reading an issue of it afterwards makes up for a pause. */
  /** A story started or put aside by hand, until something in it is read. Everything else follows from the status of its series. */
  interface Wish { on: boolean; after: number }
  // A wrapped series counts as read, and an issue nobody has can't be waited for.
  const waits = (i: Placed) => !i.read && !i.skipped && !i.lost && i.series?.hold !== 'wrapped';
  /** What is waiting in a story: what follows the furthest issue read, then gaps before it. */
  const waiting = (list: Placed[]) => {
    const cut = list.findLastIndex((i) => i.read) + 1;
    return [...list.slice(cut), ...list.slice(0, cut)].filter((i) => i.out && waits(i));
  };

  function page(publisher: Publisher) {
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

    // ---- what to read
    const status = new Map<SeriesRow, 'reading' | 'aside' | ''>();
    /** As on the shelf: reading, set aside (paused, dropped, wrapped or removed), or neither. */
    const statusOf = (s: SeriesRow) => {
      let known = status.get(s);
      if (known === undefined) {
        const list = issuesOf(s).inOrder;
        const done = list.filter((i) => reads.has(i.id)).length;
        known = (s.hold && s.hold !== 'reading') || (!s.mine && done) ? 'aside' : s.mine && (s.hold || (done && list.some((i) => !reads.has(i.id) && !skipped.has(i.id)))) ? 'reading' : '';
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

    return {
      name, lanes, map, sections, sources, gone: shipped[publisher].filter((e) => note(`gone:${e.id}`)).map((e) => ({ id: e.id, title: note<Edit>(`edit:${e.id}`)?.title ?? e.title })), reading: reading.map(({ card }) => card), direct: apart ? cards.at(-1)! : null, then,
      entries: all.map(({ e, list, used, read, passed, finished }) => ({
        id: e.id, section: e.section, lane: e.lane, also: e.also ?? [], title: e.title, by: e.by, about: e.about, how: e.how ?? '', year: e.years[0] || Number(span(list).slice(0, 4)) || null,
        issues: described(e, list, used), total: list.length, read, finished, passed, out: list.some((i) => i.out), sale: e.out && e.out > today() ? e.out : null,
      })),
    };
  }

  /** The issues of a part as you would type them, with a plus when new ones join. */
  const written = (e: Entry, part: number, mine: { number: string }[]) => {
    const text = ranges(mine.map((i) => i.number));
    return e.open && e.list.at(-1)?.part === part ? text.replace(/(^|, )([^,–]+)(–[^,]+)?$/, '$1$2+') : text;
  };
  function story(id: string) {
    const e = entry(id);
    const { items, links, reads, skipped } = look();
    const { list, used } = items(e);
    const counts = (s: SeriesRow) => {
      const all = issuesOf(s).inOrder;
      return { hold: s.hold, inLibrary: s.mine, total: all.length, done: all.filter((i) => reads.has(i.id)).length, skipped: all.filter((i) => skipped.has(i.id) && !reads.has(i.id)).length };
    };
    return {
      id, publisher: publisherOf(id), title: e.title, when: e.when || span(list), by: e.by, about: e.about, how: e.how ?? '', main: Boolean(e.main), lane: e.lane, passed: Boolean(note(`passed:${id}`)),
      out: e.out ?? null, coming: e.next && e.next[1]! > today() ? e.next : null, own: e.own ?? null, edited: Boolean(e.edited), ...around(id, (other) => Boolean(note(`gone:${other}`))),
      parts: e.parts.map((p, part) => {
        const s = used.get(part);
        const mine = list.filter((i) => i.part === part);
        const link = links.get(linkKey(e, p));
        return { name: p.name, year: p.year, numbers: ranges(mine.map((i) => i.number)), written: written(e, part, mine), fixed: Boolean(p.series), series: s ? { id: s.id, name: s.name, year: s.year, ...counts(s) } : null, missing: mine.filter((i) => !i.issue && i.out).length, tried: lately(link), corrected: Boolean(link?.series) };
      }),
      items: list.map(({ series: _, lost: __, sold: ___, ...i }) => i),
    };
  }

  // ---- starting and pausing: one status for each series, the same as in the library
  interface Before { id: string; wish: Wish | null; passed: boolean; series: { id: number; hold: string | null; inLibrary: number }[] }
  const setSeries = (s: SeriesRow, hold: string | null) => void db.prepare('UPDATE series SET hold = ?, in_library = 1, updated_at = ? WHERE id = ?').run(hold, Date.now(), s.id);
  const lastRead = () => Number(db.prepare('SELECT MAX(id) AS n FROM reads').get()!.n ?? 0);
  /** What puts everything back as it was. */
  const before = (id: string, list: Placed[]): Before => ({
    id, wish: note<Wish>(`reading:${id}`), passed: Boolean(note(`passed:${id}`)),
    series: [...new Set(list.flatMap((i) => i.series ?? []))].map((s) => ({ id: s.id, hold: s.hold, inLibrary: s.mine })),
  });
  const started = (s: SeriesRow) => state.started(s.id);
  /** The series of the next issue joins the library as being read. The others follow when their turn comes. */
  function begin(list: Placed[]) {
    const left = waiting(list);
    const next = left.find((i) => i.series?.hold !== 'dropped') ?? left[0];
    if (next?.series && !(next.series.mine && next.series.hold === 'reading')) setSeries(next.series, 'reading');
  }
  /** Nothing read yet means it goes back to the ones to read. */
  const pause = (s: SeriesRow) => setSeries(s, started(s) ? 'paused' : null);
  function read(id: string, on: boolean) {
    const { list } = look().items(entry(id));
    const undo = before(id, list);
    const series = new Set(waiting(list).flatMap((i) => i.series ?? []));
    db.transaction(() => {
      if (on) {
        setNote(`passed:${id}`, null);
        for (const s of series) if (s.hold === 'paused' || (!s.mine && started(s))) setSeries(s, 'reading');
        begin(list);
      } else for (const s of series) if (s.mine && (s.hold === 'reading' || (!s.hold && started(s)))) pause(s);
      setNote(`reading:${id}`, { on, after: lastRead() } satisfies Wish);
    });
    return { undo };
  }
  /** Starts, pauses or drops one series of a story. */
  function status(id: string, key: number, hold: 'reading' | 'paused' | 'dropped') {
    const { list } = look().items(entry(id));
    const s = list.find((i) => i.series?.id === key)?.series;
    if (!s) throw new HttpError(404, 'That series is not in this story.');
    const undo = before(id, list);
    db.transaction(() => {
      if (hold === 'paused') pause(s); else setSeries(s, hold);
      // The rest of a story goes on without a dropped series.
      if (hold !== 'dropped') changed(key, hold === 'reading');
      if (hold === 'reading') { setNote(`passed:${id}`, null); setNote(`reading:${id}`, { on: true, after: lastRead() } satisfies Wish); }
    });
    return { undo };
  }
  /** A series got another status: the stories you started or put aside by hand go along. */
  function changed(key: number, on: boolean) {
    const { items, byId } = look();
    const s = byId.get(key);
    if (!s || (!on && started(s))) return;
    for (const publisher of Object.keys(shipped) as Publisher[]) for (const e of entriesOf(publisher)) {
      const wish = note<Wish>(`reading:${e.id}`);
      if (on && wish?.on !== false) continue;
      const { list } = items(e);
      if (on) { if (list.some((i) => i.series === s)) setNote(`reading:${e.id}`, null); continue; }
      if (waiting(list)[0]?.series !== s) continue;
      // Without anything read, the series can't say that it was paused. A story already on its way has to.
      if (list.some((i) => i.read)) setNote(`reading:${e.id}`, { on: false, after: lastRead() } satisfies Wish);
      else if (wish) setNote(`reading:${e.id}`, null);
    }
  }
  /** What is next in a story you read on in is in the library as well. Gives what that series was before. */
  function advance(issue: number): Before['series'] {
    const { items } = look();
    for (const publisher of Object.keys(shipped) as Publisher[]) for (const e of entriesOf(publisher)) {
      const { list } = items(e);
      if (!list.some((i) => i.issue === issue)) continue;
      const s = note(`passed:${e.id}`) ? null : waiting(list)[0]?.series;
      if (!s || s.mine || s.hold || started(s)) return [];
      setSeries(s, 'reading');
      return [{ id: s.id, hold: s.hold, inLibrary: s.mine }];
    }
    return [];
  }
  function putBack(b: Before) {
    entry(b.id);
    db.transaction(() => {
      setNote(`reading:${b.id}`, b.wish && { on: Boolean(b.wish.on), after: Number(b.wish.after) || 0 });
      setNote(`passed:${b.id}`, b.passed ? 1 : null);
      for (const s of b.series) db.prepare('UPDATE series SET hold = ?, in_library = ? WHERE id = ?').run(s.hold, s.inLibrary, s.id);
    });
  }

  // ---- looking series up
  const lately = (link: Link | null | undefined) => Boolean(link && Date.now() - link.tried < DAY);
  /** Finds the series behind one part and copies its issues, so they can be ticked. Tries a few series of that name until every number is there. */
  async function match(id: string, index: number, again: boolean) {
    const e = entry(id);
    const p = e.parts[index];
    if (!p) throw new HttpError(404, 'That is not in the timeline.');
    const missing = () => look().items(e).list.filter((i) => i.part === index && !i.issue && i.out).length;
    const key = seriesKey(e, p);
    const link = note<Link>(key);
    if (!missing() || (lately(link) && !again)) return { missing: missing() };
    const chosen = p.series ?? link?.series;
    const [from, to] = e.years as [number, number];
    let tried = Date.now();
    const seen = new Set<number>();
    const fetch = async (list: { id: number }[]) => {
      for (const s of list) if (missing() && !seen.has(s.id)) { seen.add(s.id); await comics.getSeries(s.id, Boolean(look().byId.get(s.id))); }
    };
    const lost = () => look().items(e).list.find((i) => i.part === index && !i.issue && i.out)!.number;
    if (chosen) await comics.getSeries(chosen, true);
    else {
      // A renumbered series goes on under another year, so a year is where to begin, not the only place to look.
      for (const begun of p.year ? [p.year, undefined] : [undefined]) if (missing()) await fetch(await comics.named(p.name, p.year, from, to, begun));
      if (missing()) await fetch(await comics.annuals(p.name, lost()));
      if (missing() && comics.second) try {
        await fetch(await comics.annuals(p.name, lost(), comics.second));
        if (missing()) await fetch(await comics.named(p.name, p.year, from, to, undefined, comics.second));
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        tried += 60 * 60_000 - DAY; // Its hourly limit is used up, or it is down: again in an hour.
      }
    }
    setNote(key, { series: link?.series ?? null, tried } satisfies Link);
    // Started before its series was known.
    if (note<Wish>(`reading:${id}`)?.on) begin(look().items(entry(id)).list);
    return { missing: missing() };
  }
  /** Your correction of a match, or null to go back to the automatic one. */
  async function correct(id: string, index: number, series: number | null) {
    const e = entry(id);
    const p = e.parts[index];
    if (!p || p.series) throw new HttpError(400, 'That can’t be changed here.');
    if (series) await comics.getSeries(series);
    setNote(seriesKey(e, p), series ? { series, tried: Date.now() } satisfies Link : null);
  }

  // ---- your own entries
  /** "1-6, 8, 12+" as the numbers of a series. Nothing means all of them. A plus, or nothing, keeps up with new issues. */
  function numbersFrom(wanted: string, s: { name: string; issues: { number: string }[] }): [string, 0 | 1] {
    const all = s.issues.map((i) => (i.number === '[nn]' ? '1' : clean(i.number)));
    const place = (n: string) => {
      const at = all.indexOf(clean(n));
      if (at < 0) throw new HttpError(400, `${s.name} has no issue ${n}.`);
      return at;
    };
    if (!all.length) throw new HttpError(400, `${s.name} has no issues yet.`);
    if (!wanted.trim()) return [all.join(' '), 1];
    let open: 0 | 1 = 0;
    const out = wanted.replace(/(?<=\d),(?=\d{3}\b)/g, '').replace(/\s*[-–]\s*/g, '-').split(/[,;\s]+/).filter(Boolean).flatMap((bit) => {
      const range = /^#?([^-+#]+)(?:-#?([^-+#]+)|(\+))$/.exec(bit);
      open = range?.[3] ? 1 : 0;
      if (!range) return [all[place(bit.replace(/^#/, ''))]!];
      const [a, b] = [place(range[1]!), range[3] ? all.length - 1 : place(range[2]!)];
      if (b < a) throw new HttpError(400, `${bit} runs backwards.`);
      return all.slice(a, b + 1);
    });
    return [[...new Set(out)].join(' '), open];
  }
  /** `from` says which part of the story it was. */
  interface Wanted { title: string; about: string; how: string; lane: string; main: boolean; after: string; parts: { from: number | null; series: number; numbers: string }[] }
  /** Who wrote these issues, going by the first and the last. A story can be saved without. */
  async function writersOf(ids: number[]) {
    const names = new Set<string>();
    try {
      for (const id of new Set([ids[0]!, ids.at(-1)!])) for (const c of (await comics.issueDetails(id)).credits) if (c.roles.some((r) => WRITER.test(r))) names.add(c.name);
    } catch { /* over the limit, or offline */ }
    return names.size > 3 ? `${[...names].slice(0, 2).join(', ')} and others` : [...names].join(', ');
  }
  function check(publisher: Publisher, w: Wanted) {
    if (!w.title) throw new HttpError(400, 'Give it a title.');
    if (!TIMELINE[publisher].lanes.some((l) => l.key === w.lane)) throw new HttpError(400, 'Choose a universe.');
    if (!w.parts.length || w.parts.length > 30) throw new HttpError(400, 'Choose at least one series.');
  }
  /** After itself, or after something that follows it, would lose both. */
  function checkPlace(order: Entry[], after: string, id: string) {
    for (let up = after; up; ) {
      const e = order.find((o) => o.id === up);
      if (!e && up === after) throw new HttpError(400, 'Choose where it goes.');
      if (up === id) throw new HttpError(400, 'It can’t go after itself, or after a story placed behind it.');
      up = e?.after ?? '';
    }
  }
  /** One of your parts, from a series and what you typed. */
  async function partFrom(series: number, numbers: string, before: OwnPart[] = []): Promise<OwnPart> {
    const s = (await comics.getSeries(series)) as { id: number; name: string; year: number | null; issues: { id: number; number: string }[] };
    const [list, open] = numbersFrom(numbers, s);
    const chosen = new Set(list.split(' '));
    const known = before.find((p) => p[2] === s.id && p[3] === list)?.[5];
    return [s.name, s.year, s.id, list, open, known || (await writersOf(s.issues.filter((i) => chosen.has(i.number === '[nn]' ? '1' : clean(i.number))).map((i) => i.id)))];
  }
  async function save(publisher: Publisher, w: Wanted, own?: number) {
    check(publisher, w);
    checkPlace(entriesOf(publisher), w.after, `own-${own}`);
    const before = own ? (JSON.parse(String(db.prepare('SELECT parts FROM timeline_added WHERE id = ?').get(own)?.parts ?? '[]')) as OwnPart[]) : [];
    const parts: OwnPart[] = [];
    for (const { series, numbers } of w.parts) parts.push(await partFrom(series, numbers, before));
    const values = [publisher, w.after, w.lane, w.title, w.main ? 1 : 0, w.about, JSON.stringify(parts)] as const;
    if (!own) return `own-${db.prepare('INSERT INTO timeline_added (publisher, after, lane, title, main, about, parts) VALUES (?, ?, ?, ?, ?, ?, ?)').run(...values).lastInsertRowid}`;
    db.prepare('UPDATE timeline_added SET publisher = ?, after = ?, lane = ?, title = ?, main = ?, about = ?, parts = ? WHERE id = ?').run(...values, own);
    return `own-${own}`;
  }
  /** Changes a story that came with the app. Only what differs from it is kept. */
  async function change(publisher: Publisher, id: string, w: Wanted) {
    const e = entry(id);
    const base = shipped[publisher].find((o) => o.id === id)!;
    check(publisher, w);
    const same = (text: string) => text.replace(/\s*[-–]\s*/g, '-').replace(/[,;\s]+/g, ' ').trim();
    const { items } = look();
    const { list: now, used } = items(e);
    const parts: Part[] = [], wanted: { from: number | null; numbers: string[] | null }[] = [];
    const seen = new Set<number>();
    let open = false, touched = w.parts.length !== e.parts.length;
    for (const { from, series, numbers } of w.parts) {
      const old = from === null || seen.has(from) ? undefined : e.parts[from];
      if (!old) {
        if (!series) throw new HttpError(400, 'Say which series.');
        const [name, year, found, list, more, writers] = await partFrom(series, numbers);
        parts.push({ name, year, series: found, ...(writers && { writers }) });
        wanted.push({ from: null, numbers: list.split(' ') });
        [open, touched] = [Boolean(more), true];
        continue;
      }
      seen.add(from!);
      parts.push(old);
      const mine = now.filter((i) => i.part === from);
      const shown = written(e, from!, mine);
      if (same(shown) === same(numbers)) { wanted.push({ from, numbers: null }); open = Boolean(e.open) && e.list.at(-1)!.part === from; continue; }
      touched = true;
      const s = used.get(from!);
      if (s) await comics.getSeries(s.id).catch(() => null);
      const all = s ? issuesOf(look().byId.get(s.id) ?? s).inOrder.map((i) => (i.number === '[nn]' ? '1' : clean(i.number))) : [];
      if (!numbers.trim() && !all.length) throw new HttpError(400, `Say which issues of ${old.name}.`);
      const typed = numbers.trim() ? expand(numbers) : { numbers: all, from: all.at(-1) };
      if ('wrong' in typed) throw new HttpError(400, typed.wrong);
      const list = typed.numbers.map(clean);
      if (typed.from) {
        const known = all.length ? all : mine.map((i) => i.number);
        const at = known.indexOf(clean(typed.from));
        if (at >= 0) list.push(...known.slice(at + 1));
      }
      const { find } = look();
      const had = new Set(mine.map((i) => clean(i.number)));
      const wrong = s && list.find((n) => !had.has(n) && !find(e, old, n, true));
      if (wrong) throw new HttpError(400, `${old.name} has no issue ${wrong}.`);
      // Numbers keep the way the story writes them, so that what stays is recognised.
      const as = new Map(mine.map((i) => [clean(i.number), i.number]));
      wanted.push({ from, numbers: [...new Set(list)].map((n) => as.get(n) ?? n) });
      open = Boolean(typed.from);
    }
    const order = entriesOf(publisher);
    const before = order[order.findIndex((o) => o.id === id) - 1]?.id ?? '';
    const last = note<Edit>(`edit:${id}`);
    if (w.after !== before) checkPlace(order, w.after, id);
    const after = w.after !== before ? w.after : last?.after;
    // A story that keeps growing has issues that are not in its list yet.
    const list = touched ? rearrange(now.map(({ part, number }, i) => ({ part, number, ...(e.list[i]?.added && { added: 1 as const }) })), wanted) : [];
    if (touched && !list.length) throw new HttpError(400, 'Choose at least one issue.');
    const edit: Edit = {
      ...(w.title !== base.title && { title: w.title }), ...(w.about !== base.about && { about: w.about }), ...(w.how !== (base.how ?? '') && { how: w.how }), ...(w.lane !== base.lane && { lane: w.lane }),
      ...(after !== undefined && { after }), ...(touched ? { issues: { parts, list, open } } : last?.issues && { issues: last.issues }),
    };
    setNote(`edit:${id}`, Object.keys(edit).length ? edit : null);
    return id;
  }
  /** Back to how it came with the app. Your version is kept aside once, for undo. */
  function reset(id: string) {
    const edit = note<Edit>(`edit:${id}`);
    if (!edit) throw new HttpError(404, 'That is as it came.');
    db.transaction(() => { setNote(`was:${id}`, edit); setNote(`edit:${id}`, null); });
    return { id };
  }
  function redo(id: string) {
    const edit = note<Edit>(`was:${id}`);
    if (!edit) throw new HttpError(404, 'There is nothing to put back.');
    db.transaction(() => { setNote(`edit:${id}`, edit); setNote(`was:${id}`, null); });
  }
  /** Takes a story that came with the app out of the timeline, or puts it back where it was. What you read stays read. */
  function hide(id: string, on: boolean) {
    if (!shipped[publisherOf(id)].some((e) => e.id === id)) throw new HttpError(404, 'That is not in the timeline.');
    setNote(`gone:${id}`, on ? 1 : null);
  }
  /** Whatever followed it now follows what it followed. The answer puts it back. */
  function remove(id: string) {
    const own = Number(/^own-(\d+)$/.exec(id)?.[1] ?? 0);
    const row = db.prepare('SELECT * FROM timeline_added WHERE id = ?').get(own) as unknown as OwnRow | undefined;
    if (!row) throw new HttpError(404, 'That is not one of your entries.');
    const followers = (db.prepare('SELECT id FROM timeline_added WHERE after = ?').all(id) as { id: number }[]).map((r) => r.id);
    db.transaction(() => {
      db.prepare('UPDATE timeline_added SET after = ? WHERE after = ?').run(row.after, id);
      db.prepare('DELETE FROM timeline_added WHERE id = ?').run(own);
    });
    return { row, followers };
  }
  function restore({ row, followers }: { row: OwnRow; followers: number[] }) {
    const { id, publisher, after, lane, title, main, about, parts } = row;
    if (!TIMELINE[publisher] || !Array.isArray(JSON.parse(parts))) throw new HttpError(400, 'That can’t be put back.');
    db.transaction(() => {
      db.prepare('INSERT OR REPLACE INTO timeline_added (id, publisher, after, lane, title, main, about, parts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, publisher, after, lane, title, main, about, parts);
      for (const f of followers) db.prepare('UPDATE timeline_added SET after = ? WHERE id = ?').run(`own-${id}`, f);
    });
  }

  // Once: stories were started here without their series, and a series could be paused before it was begun.
  if (!note('synced')) db.transaction(() => {
    for (const s of state.series().values()) if (s.hold === 'paused' && !started(s)) db.prepare('UPDATE series SET hold = NULL WHERE id = ?').run(s.id);
    for (const publisher of Object.keys(shipped) as Publisher[]) for (const e of entriesOf(publisher)) if (note<Wish>(`reading:${e.id}`)?.on) begin(look().items(e).list);
    setNote('synced', 1);
  });

  // Once: what was not found before the search knew other spellings is looked for again.
  if (note<number>('synced') === 1) db.transaction(() => {
    for (const [key, link] of noted<Link>('series')) if (!link.series) setNote(`series:${key}`, null);
    setNote('synced', 2);
  });

  // Once: long stories were cut into their named parts, which are left out if the whole was.
  if (note<number>('synced') === 2) db.transaction(() => {
    for (const entries of Object.values(shipped)) for (const e of entries) if (e.of && note(`passed:${e.of}`)) setNote(`passed:${e.id}`, 1);
    setNote('synced', 3);
  });

  // Once: what Metron doesn't have is now looked for in the Grand Comics Database, and annuals under their other names.
  if (note<number>('synced')! < 5) db.transaction(() => {
    for (const [key, link] of noted<Link>('series')) if (!link.series) setNote(`series:${key}`, null);
    setNote('synced', 5);
  });

  return {
    page, story, match, correct, save, change, reset, redo, remove, hide, restore, publisherOf,
    pass: (id: string, on: boolean) => { entry(id); setNote(`passed:${id}`, on ? 1 : null); },
    read, status, changed, advance, putBack,
    exported: () => ({ added: db.prepare('SELECT * FROM timeline_added').all(), notes: db.prepare('SELECT * FROM timeline_notes').all() }),
  };
}
