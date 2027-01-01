import type { Restored } from './contract.ts';
import { HttpError } from './errors.ts';
import type { State } from './state.ts';
import { HOLD, pausedOr } from './status.ts';
import type { createTimeline } from './timeline.ts';

export type ExportItem = Record<string, unknown>;
export const wrongExport = () => new HttpError(400, 'That is not a Floppies export.');
export const exportList = (value: unknown): ExportItem[] => {
  if (!Array.isArray(value) || value.some((x) => !x || typeof x !== 'object')) throw wrongExport();
  return value as ExportItem[];
};
export const exportWhole = (value: unknown) => {
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw wrongExport();
  return value as number;
};
export const exportWord = (value: unknown) => (typeof value === 'string' ? value : null);
export const exportCount = (value: unknown) => (Number.isSafeInteger(value) ? (value as number) : null);
export function exportJson(text: string): unknown {
  try { return JSON.parse(text); } catch { throw wrongExport(); }
}
/** Non-timeline user notes carried alongside the export. */
const OTHER_NOTES = /^(moved|unrecommended):/;

/** SELECT list for an issue. `reads` counts its readings. */
const ISSUE_COLUMNS = `i.id, i.series_id AS seriesId, i.number, i.title, i.cover_date AS coverDate, i.store_date AS storeDate, i.skipped, i.image IS NOT NULL AS hasCover,
  (SELECT COUNT(*) FROM reads r WHERE r.kind = 'issue' AND r.ref = CAST(i.id AS TEXT)) AS reads`;

/** Everything you recorded, as one file, and back again. */
export function createBackup(state: State, timeline: Pick<ReturnType<typeof createTimeline>, 'exported' | 'restoreExport'>) {
  const { db } = state;

  /** Every series in your library, and every one you read or skipped something of, even when you removed it since. */
  function save() {
    const kept = `s.in_library = 1 OR s.id IN (SELECT i.series_id FROM issues i JOIN reads r ON r.kind = 'issue' AND r.ref = CAST(i.id AS TEXT)) OR s.id IN (SELECT series_id FROM issues WHERE skipped = 1)`;
    return {
      series: db.prepare(`SELECT s.id, s.name, s.year, s.year_end AS yearEnd, s.publisher, s.type, s.language, s.description, s.in_library AS inLibrary, s.hold, s.updated_at AS updatedAt FROM series s WHERE ${kept}`).all(),
      issues: db.prepare(`SELECT ${ISSUE_COLUMNS}, i.sort, i.image, s.name AS series, s.year FROM issues i JOIN series s ON s.id = i.series_id WHERE ${kept} ORDER BY s.name, i.sort`).all(),
      // With their numbers: a paused story knows by them whether you read on in it since.
      reads: db.prepare('SELECT id, kind, ref, date FROM reads ORDER BY id').all(),
      timeline: timeline.exported(),
    };
  }

  /** Adds what an export holds and you don't have. Nothing of yours is removed or overwritten, so twice does no harm. */
  function restore(file: unknown) {
    const { series, issues, reads, timeline: timelineSlice } = (file ?? {}) as ExportItem;
    const [allSeries, allIssues, allReads] = [exportList(series), exportList(issues), exportList(reads)];
    const notes = exportList((timelineSlice as ExportItem | undefined)?.notes);
    const done: Restored = { series: 0, reads: 0, skips: 0, stories: 0 };
    db.transaction(() => {
      const pausedSeries: number[] = [];
      for (const s of allSeries) {
        const id = exportWhole(s.id);
        // Old exports held your library only, and didn't say so.
        const mine = s.inLibrary === undefined || s.inLibrary ? 1 : 0;
        const hold = (s.hold ?? null) as string | null;
        if (!HOLD.includes(hold) || !exportWord(s.name)) throw wrongExport();
        const known = state.series().get(id);
        if (!known) {
          // Never fetched here, which 0 says: a series you follow is then fetched again.
          db.prepare('INSERT INTO series (id, name, year, year_end, publisher, type, language, description, in_library, hold, synced_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)')
            .run(id, exportWord(s.name), exportCount(s.year), exportCount(s.yearEnd), exportWord(s.publisher), exportWord(s.type), exportWord(s.language), exportWord(s.description), mine, hold, exportCount(s.updatedAt) ?? Date.now());
        } else if (mine && !known.mine) db.prepare('UPDATE series SET in_library = 1, hold = ? WHERE id = ?').run(hold, id);
        else continue;
        if (hold === 'paused') pausedSeries.push(id);
        if (mine) done.series++;
      }

      const exists = db.prepare('SELECT 1 FROM issues WHERE id = ?');
      const places = new Map<number, number>();
      for (const i of allIssues) {
        const [id, of] = [exportWhole(i.id), exportWhole(i.seriesId)];
        // Old exports give the order only by how they list the issues.
        const place = places.get(of) ?? 0;
        places.set(of, place + 1);
        if (exists.get(id) || !state.series().has(of)) continue;
        db.prepare('INSERT INTO issues (id, series_id, number, title, sort, cover_date, store_date, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, of, exportWord(i.number) ?? '[nn]', exportWord(i.title) ?? '', exportCount(i.sort) ?? place, exportWord(i.coverDate), exportWord(i.storeDate), exportWord(i.image));
      }

      const wanted = new Map<string, { kind: string; ref: string; date: string | null; ids: (number | null)[] }>();
      for (const r of allReads) {
        const [kind, ref, date] = [exportWord(r.kind), exportWord(r.ref), exportWord(r.date)];
        if ((kind !== 'issue' && kind !== 'book') || !ref || (date && !/^\d{4}-\d\d-\d\d$/.test(date))) throw wrongExport();
        const key = JSON.stringify([kind, ref, date]);
        if (!wanted.has(key)) wanted.set(key, { kind, ref, date, ids: [] });
        wanted.get(key)!.ids.push(exportCount(r.id));
      }
      // As many readings of each issue as the file has, under their old numbers where those are free.
      const taken = db.prepare('SELECT 1 FROM reads WHERE id = ?');
      for (const { kind, ref, date, ids } of wanted.values()) {
        const have = Number(db.prepare('SELECT COUNT(*) AS n FROM reads WHERE kind = ? AND ref = ? AND date IS ?').get(kind, ref, date)!.n);
        for (const id of ids.slice(have)) {
          db.prepare('INSERT INTO reads (id, kind, ref, date) VALUES (?, ?, ?, ?)').run(id && !taken.get(id) ? id : null, kind, ref, date);
          done.reads++;
        }
      }
      // A series paused with nothing read is To read.
      for (const id of pausedSeries) {
        const normalized = pausedOr(state.started(id));
        if (normalized !== 'paused') db.prepare('UPDATE series SET hold = ? WHERE id = ?').run(normalized, id);
      }
      const skip = db.prepare("UPDATE issues SET skipped = 1 WHERE id = ? AND NOT skipped AND NOT EXISTS (SELECT 1 FROM reads WHERE kind = 'issue' AND ref = ?)");
      for (const i of allIssues) if (i.skipped) done.skips += skip.run(exportWhole(i.id), String(i.id)).changes;

      done.stories = timeline.restoreExport(timelineSlice);
      for (const note of notes) {
        const [key, value] = [exportWord(note.key), exportWord(note.value)];
        if (!key || value === null || !OTHER_NOTES.test(key)) continue;
        const data = exportJson(value);
        if (state.note(key) === null) state.setNote(key, data);
      }
    });
    return done;
  }

  return { save, restore };
}
