import { HttpError } from '../errors.ts';
import type { SeriesRow, State } from '../state.ts';
import { pausedOr, putStandings } from '../status.ts';
import { type Matcher, waiting } from './match.ts';
import type { Notes } from './notes.ts';
import type { Order } from './order.ts';
import type { Before, Placed, Wish } from './types.ts';

/** Starting and pausing by hand: one status for each series, the same as in the library. */
export function createWishes(state: State, { entry, everyStory }: Order, { look }: Matcher, { note, setNote, noted }: Notes) {
  const { db } = state;
  const setSeries = (s: SeriesRow, hold: string | null) => void db.prepare('UPDATE series SET hold = ?, in_library = 1, updated_at = ? WHERE id = ?').run(hold, Date.now(), s.id);
  /**
   * No reading is numbered above this, and no story was put aside after a higher one. The database gives the number of an
   * unmarked reading out again, so new ones are numbered from here: what you read after a pause counts as after it.
   */
  const lastRead = () => Math.max(Number(db.prepare('SELECT MAX(id) AS n FROM reads').get()!.n ?? 0), ...[...noted<Wish>('reading').values()].map((w) => w.after));
  /** What puts everything back as it was. */
  const before = (id: string, list: Placed[]): Before => ({
    id, wish: note<Wish>(`reading:${id}`), passed: Boolean(note(`passed:${id}`)),
    series: [...new Set(list.flatMap((i) => i.series ?? []))].map((s) => ({ id: s.id, hold: s.hold, inLibrary: s.mine, updatedAt: s.updatedAt })),
  });
  const started = (s: SeriesRow) => state.started(s.id);
  /** The series of the next issue joins the library as being read. The others follow when their turn comes. */
  function begin(list: Placed[]) {
    const left = waiting(list);
    const next = left.find((i) => i.series?.hold !== 'dropped') ?? left[0];
    if (next?.series && !(next.series.mine && next.series.hold === 'reading')) setSeries(next.series, 'reading');
  }
  /** Nothing read yet means it goes back to the ones to read. */
  const pause = (s: SeriesRow) => setSeries(s, pausedOr(started(s)));
  function startOrPause(id: string, on: boolean) {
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
      if (hold !== 'dropped') followSeries(key, hold === 'reading');
      if (hold === 'reading') { setNote(`passed:${id}`, null); setNote(`reading:${id}`, { on: true, after: lastRead() } satisfies Wish); }
    });
    return { undo };
  }
  /** Every series of a story joins the library. None of them starts by that, and a status one still had stays. */
  function collect(id: string) {
    const { list } = look().items(entry(id));
    const undo = before(id, list);
    db.transaction(() => { for (const s of new Set(list.flatMap((i) => i.series ?? []))) if (!s.mine) setSeries(s, s.hold); });
    return { undo };
  }
  /** A series got another status: the stories you started or put aside by hand go along. */
  function followSeries(key: number, on: boolean) {
    const { items, byId } = look();
    const s = byId.get(key);
    if (!s || (!on && started(s))) return;
    for (const e of everyStory()) {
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
    for (const e of everyStory()) {
      const { list } = items(e);
      if (!list.some((i) => i.issue === issue)) continue;
      const s = note(`passed:${e.id}`) ? null : waiting(list)[0]?.series;
      if (!s || s.mine || s.hold || started(s)) return [];
      setSeries(s, 'reading');
      return [{ id: s.id, hold: s.hold, inLibrary: s.mine, updatedAt: s.updatedAt }];
    }
    return [];
  }
  function putBack(b: Before) {
    entry(b.id);
    db.transaction(() => {
      setNote(`reading:${b.id}`, b.wish && { on: Boolean(b.wish.on), after: Number(b.wish.after) || 0 });
      setNote(`passed:${b.id}`, b.passed ? 1 : null);
      putStandings(db, b.series);
    });
  }
  return { begin, started, lastRead, startOrPause, status, collect, followSeries, advance, putBack };
}
export type Wishes = ReturnType<typeof createWishes>;
