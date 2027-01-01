import { HttpError } from '../errors.ts';
import { plain } from '../ranking.ts';
import { clean, ranges } from '../ranges.ts';
import type { State } from '../state.ts';
import { isPublisher, TIMELINE } from '../timelines.ts';
import type { Edit, Entry, Link, OwnPart, OwnRow, Part, Publisher } from './types.ts';

/** Which series a part stands for. A year makes the name exact, so a correction then holds everywhere. */
export const seriesKey = (e: Pick<Entry, 'id' | 'sold'>, p: Pick<Part, 'name' | 'year'>) => `series:${p.year && !e.sold ? '' : `${e.id}|`}${plain(p.name)}|${p.year ?? ''}`;
export const linkKey = (e: Pick<Entry, 'id' | 'sold'>, p: Pick<Part, 'name' | 'year'>) => seriesKey(e, p).slice('series:'.length);
/** The number behind the id of one of your own entries. */
export const ownNumber = (id: string) => /^own-(\d+)$/.exec(id)?.[1];

/** The issues of a part as you would type them, with a plus when new ones join. */
export const written = (e: Entry, part: number, mine: { number: string }[]) => {
  const text = ranges(mine.map((i) => i.number));
  return e.parts[part]?.open ? text.replace(/(^|, )([^,–]+)(–[^,]+)?$/, '$1$2+') : text;
};

/** Which stories there are, and in what order: those that came with the app, your changes to them, and your own entries. */
export function createOrder(state: State) {
  const { db, noted } = state;
  const shipped = Object.fromEntries(Object.entries(TIMELINE).map(([key, t]) => [key, t.entries.map(({ open, parts, runs, ...e }): Entry => {
    const list = runs.flatMap(([part, numbers]) => String(numbers).split(' ').map((number) => ({ part: Number(part), number })));
    return {
      ...e, list, parts: parts.map(([name, year, began, writers], part) => ({ name: String(name), year: year as number | null, ...(began && { began: Number(began) }), ...(writers && { writers: String(writers) }), series: null, ...(open && part === list.at(-1)!.part && { open: true }) })),
    };
  })])) as Record<Publisher, Entry[]>;
  const edited = (e: Entry, { issues, after, ...rest }: Edit): Entry => ({
    ...e, ...rest, ...(rest.lane && { also: e.also?.filter((k) => k !== rest.lane) }), edited: true, ...(after !== undefined && { after }),
    ...(issues && { list: issues.list, when: '', parts: issues.parts.map((p, part) => (p.open === undefined && issues.open && part === issues.list.at(-1)?.part ? { ...p, open: true } : p)) }),
  });
  /** The whole order: what came with the app, with your changes, and your own entries. Those you placed go right after the one they follow. With `removed`, also the stories you took out. */
  function entriesOf(publisher: Publisher, removed = false): Entry[] {
    const edits = noted<Edit>('edit');
    const all = shipped[publisher].map((e) => { const edit = edits.get(e.id); return edit ? edited(e, edit) : e; });
    const mine: Entry[] = [];
    for (const row of db.prepare('SELECT * FROM timeline_added WHERE publisher = ? ORDER BY id').all(publisher) as unknown as OwnRow[]) {
      const parts = JSON.parse(row.parts) as OwnPart[];
      mine.push({
        id: `own-${row.id}`, section: 0, lane: row.lane, title: row.title, when: '', years: [0, 9999], by: '', about: row.about, main: row.main,
        parts: parts.map(([name, year, series, numbers, open, writers]) => ({ name, year, series, numbers, ...(writers && { writers }), ...(open && { open: true }) })), list: parts.flatMap(([, , , numbers], part) => numbers.split(' ').map((number) => ({ part, number }))),
        own: { id: row.id, after: row.after }, after: row.after,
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
    return !removed && gone.size ? list.filter((e) => !gone.has(e.id)) : list;
  }
  const publisherOf = (id: string): Publisher => {
    const own = ownNumber(id);
    const found = own ? db.prepare('SELECT publisher FROM timeline_added WHERE id = ?').get(Number(own))?.publisher : id.split('-')[0];
    if (!isPublisher(found)) throw new HttpError(404, 'That is not in the timeline.');
    return found;
  };
  const entry = (id: string) => {
    const found = entriesOf(publisherOf(id)).find((e) => e.id === id);
    if (!found) throw new HttpError(404, 'That is not in the timeline.');
    return found;
  };
  /** Every publisher, one after the other. A publisher's stories are only put together once the walk gets there. */
  function* everyStory() {
    for (const publisher of Object.keys(shipped) as Publisher[]) yield* entriesOf(publisher);
  }
  /** The numbers your stories list for a series you gave them: in your own entries, in stories you changed, and in stories where you corrected which series was meant. */
  function namedByStories(series: number): Set<string> {
    const numbers: string[] = [];
    const corrected = new Set<string>();
    for (const [key, link] of noted<Link>('series')) if (link.series === series) corrected.add(key);
    for (const kind of ['edit', 'was'] as const) {
      for (const { issues } of noted<Edit>(kind).values()) {
        for (const step of issues?.list ?? []) if (issues!.parts[step.part]?.series === series) numbers.push(step.number);
      }
    }
    // A correction holds for the parts of that name that have no series of their own.
    if (corrected.size) {
      const edits = noted<Edit>('edit');
      for (const base of Object.values(shipped).flat()) {
        const edit = edits.get(base.id);
        const e = edit ? edited(base, edit) : base;
        for (const step of e.list) {
          const p = e.parts[step.part];
          if (p && !p.series && corrected.has(linkKey(e, p))) numbers.push(step.number);
        }
      }
    }
    for (const row of db.prepare('SELECT parts FROM timeline_added').all()) {
      for (const part of JSON.parse(String(row.parts)) as OwnPart[]) if (part[2] === series) numbers.push(...part[3].split(' '));
    }
    return new Set(numbers.map(clean));
  }
  return { shipped, entriesOf, everyStory, publisherOf, entry, namedByStories };
}
export type Order = ReturnType<typeof createOrder>;
