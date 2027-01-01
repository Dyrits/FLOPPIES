import type { Hold, ShelfSeries } from './contract.ts';
import type { Read } from './db.ts';
import { HttpError } from './errors.ts';
import { fromFurthestRead } from './ranges.ts';
import type { State } from './state.ts';
import { HOLD, pausedOr, putStandings, type Standing, tally } from './status.ts';
import type { createTimeline } from './timeline.ts';

/** What puts things back exactly as they were before a change: readings, and the status they had an effect on. */
export interface Undo { drop: number[]; add: Read[]; series: Standing[]; skipped: number[] }

/** Your reading log, and what each change to it does to a series. */
export function createLog(state: State, timeline: Pick<ReturnType<typeof createTimeline>, 'advance' | 'followSeries' | 'lastRead'>) {
  const { db } = state;

  /** The series in your library, latest activity first, each with what comes next. */
  function shelf(): ShelfSeries[] {
    const series = [...state.series().values()].filter((s) => s.mine).sort((a, b) => b.updatedAt - a.updatedAt);
    const [reads, skips] = [state.reads(), state.skipped()];
    return series.map(({ mine: _, syncedAt: __, ...s }) => {
      const list = state.list(s.id);
      const waiting = (i: { id: number }) => !reads.has(i.id) && !skips.has(i.id);
      // Next is the first one waiting after the last one read, or else a gap left behind.
      const next = fromFurthestRead(list, (i) => reads.has(i.id)).find(waiting);
      return { ...s, hold: s.hold as Hold, ...tally(list, reads, skips), coverId: (list.find((i) => i.hasCover) ?? list[0])?.id ?? null, nextId: next?.id ?? null, nextNumber: next?.number ?? null };
    });
  }

  const before = (list: Read[]): Undo => {
    const issues = [...new Set(list.map((r) => Number(r.ref)))];
    const owner = db.prepare('SELECT s.id, s.hold, s.in_library AS inLibrary, s.updated_at AS updatedAt, i.skipped FROM issues i JOIN series s ON s.id = i.series_id WHERE i.id = ?');
    const rows = issues.map((i) => ({ issue: i, ...(owner.get(i) as unknown as Required<Standing> & { skipped: number }) }));
    return {
      drop: [], add: [], skipped: rows.filter((r) => r.skipped).map((r) => r.issue),
      series: [...new Map(rows.map((r) => [r.id, { id: r.id, hold: r.hold, inLibrary: r.inLibrary, updatedAt: r.updatedAt }])).values()],
    };
  };
  const exists = (list: Read[]) => {
    const known = db.prepare('SELECT 1 FROM issues WHERE id = ?');
    for (const r of list) if (!known.get(Number(r.ref))) throw new HttpError(404, 'That is not in Floppies yet. Open it first.');
  };

  /** Adds one reading per item. */
  function add(list: Read[]) {
    exists(list);
    const undo = before(list);
    db.transaction(() => {
      const insert = db.prepare("INSERT INTO reads (id, kind, ref) VALUES (?, 'issue', ?)");
      let last = timeline.lastRead();
      const touchSeries = db.prepare("UPDATE series SET in_library = 1, hold = CASE hold WHEN 'wrapped' THEN hold END, updated_at = ? WHERE id = (SELECT series_id FROM issues WHERE id = ?)");
      const unskip = db.prepare('UPDATE issues SET skipped = 0 WHERE id = ? AND skipped');
      for (const r of list) {
        insert.run(++last, r.ref);
        undo.drop.push(last);
        touchSeries.run(Date.now(), Number(r.ref));
        unskip.run(Number(r.ref));
      }
      undo.series.push(...timeline.advance(Number(list.at(-1)!.ref)));
    });
    return { added: undo.drop.length, undo };
  }

  /** Unmarks: removes every reading of the issues. */
  function remove(list: Read[]) {
    exists(list);
    const undo = before(list);
    db.transaction(() => {
      const every = db.prepare("DELETE FROM reads WHERE kind = 'issue' AND ref = ? RETURNING *");
      for (const r of list) undo.add.push(...every.all(r.ref).map((x) => ({ ref: String(x.ref), date: x.date as string | null, id: Number(x.id) })));
      // A series with nothing read any more starts over.
      for (const s of undo.series) if (!state.started(s.id)) db.prepare('UPDATE series SET hold = NULL WHERE id = ?').run(s.id);
    });
    return { removed: undo.add, undo };
  }

  function undo({ drop, add, series, skipped }: Undo) {
    db.transaction(() => {
      for (const n of drop) db.prepare('DELETE FROM reads WHERE id = ?').run(n);
      // Under its old number where that is free: whether a story was read on since a pause goes by it.
      const taken = db.prepare('SELECT 1 FROM reads WHERE id = ?');
      for (const r of add) db.prepare("INSERT INTO reads (id, kind, ref, date) VALUES (?, 'issue', ?, ?)").run(r.id && !taken.get(r.id) ? r.id : null, r.ref, r.date);
      putStandings(db, series);
      for (const n of skipped) db.prepare('UPDATE issues SET skipped = 1 WHERE id = ?').run(n);
    });
  }

  /** A skipped issue is neither read nor waiting: the series moves on without it. */
  function skip(issue: number, skipped: boolean) {
    db.prepare('UPDATE issues SET skipped = ? WHERE id = ?').run(Number(skipped), issue);
    db.prepare('UPDATE series SET updated_at = ? WHERE id = (SELECT series_id FROM issues WHERE id = ?)').run(Date.now(), issue);
  }

  /** Your word on a series: whether it is in the library, and its status. Only what is given changes. */
  function decide(series: number, b: { inLibrary?: unknown; hold?: string | null }) {
    if ('hold' in b && !HOLD.includes(b.hold as string | null)) throw new HttpError(400, 'That status is not valid.');
    db.transaction(() => {
      const set = (column: string, value: string | number | null) => db.prepare(`UPDATE series SET ${column} = ?, updated_at = ? WHERE id = ?`).run(value, Date.now(), series);
      if ('inLibrary' in b) set('in_library', b.inLibrary ? 1 : 0);
      if ('hold' in b) set('hold', b.hold === 'paused' ? pausedOr(state.started(series)) : b.hold!);
      // The stories of the timeline that have the series go along.
      if (b.hold === 'reading') timeline.followSeries(series, true);
      else if ('hold' in b ? b.hold === 'paused' || b.hold === null : b.inLibrary === false) timeline.followSeries(series, false);
    });
  }

  return { shelf, add, remove, undo, skip, decide };
}
