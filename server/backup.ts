import type { Restored } from './contract.ts';
import { HttpError } from './errors.ts';
import type { State } from './state.ts';
import { HOLD } from './status.ts';
import { isPublisher } from './timelines.ts';

type Item = Record<string, unknown>;
const wrong = () => new HttpError(400, 'That is not a Floppies export.');
const list = (value: unknown): Item[] => {
  if (!Array.isArray(value) || value.some((x) => !x || typeof x !== 'object')) throw wrong();
  return value as Item[];
};
const whole = (value: unknown) => {
  if (!Number.isSafeInteger(value) || (value as number) < 1) throw wrong();
  return value as number;
};
const word = (value: unknown) => (typeof value === 'string' ? value : null);
const count = (value: unknown) => (Number.isSafeInteger(value) ? (value as number) : null);
/** The series of an own story: each a name, a year, a series number and its issue numbers. One bad part would stop the timeline from opening. */
const readable = (parts: unknown) => Array.isArray(parts) && parts.length > 0 && parts.every((p) => Array.isArray(p) && typeof p[0] === 'string' && (p[1] === null || typeof p[1] === 'number') && Number.isSafeInteger(p[2]) && typeof p[3] === 'string');
/** The notes that are yours. The others say what this copy of the app has done. */
const NOTES = /^(series|passed|reading|edit|was|gone|moved|unrecommended):/;

/** SELECT list for an issue. `reads` counts its readings. */
const ISSUE_COLUMNS = `i.id, i.series_id AS seriesId, i.number, i.title, i.cover_date AS coverDate, i.store_date AS storeDate, i.skipped, i.image IS NOT NULL AS hasCover,
  (SELECT COUNT(*) FROM reads r WHERE r.kind = 'issue' AND r.ref = CAST(i.id AS TEXT)) AS reads`;

/** Everything you recorded, as one file, and back again. */
export function createBackup(state: State) {
  const { db } = state;

  /** Every series in your library, and every one you read or skipped something of, even when you removed it since. */
  function save(timeline: unknown) {
    const kept = `s.in_library = 1 OR s.id IN (SELECT i.series_id FROM issues i JOIN reads r ON r.kind = 'issue' AND r.ref = CAST(i.id AS TEXT)) OR s.id IN (SELECT series_id FROM issues WHERE skipped = 1)`;
    return {
      series: db.prepare(`SELECT s.id, s.name, s.year, s.year_end AS yearEnd, s.publisher, s.type, s.language, s.description, s.in_library AS inLibrary, s.hold, s.updated_at AS updatedAt FROM series s WHERE ${kept}`).all(),
      issues: db.prepare(`SELECT ${ISSUE_COLUMNS}, i.sort, i.image, s.name AS series, s.year FROM issues i JOIN series s ON s.id = i.series_id WHERE ${kept} ORDER BY s.name, i.sort`).all(),
      // With their numbers: a paused story knows by them whether you read on in it since.
      reads: db.prepare('SELECT id, kind, ref, date FROM reads ORDER BY id').all(),
      timeline,
    };
  }

  /** Adds what an export holds and you don't have. Nothing of yours is removed or overwritten, so twice does no harm. */
  function restore(file: unknown) {
    const { series, issues, reads, timeline } = (file ?? {}) as Item;
    const [allSeries, allIssues, allReads] = [list(series), list(issues), list(reads)];
    const [added, notes] = [list((timeline as Item | undefined)?.added), list((timeline as Item).notes)];
    const done: Restored = { series: 0, reads: 0, skips: 0, stories: 0 };
    db.transaction(() => {
      for (const s of allSeries) {
        const id = whole(s.id);
        // Old exports held your library only, and didn't say so.
        const mine = s.inLibrary === undefined || s.inLibrary ? 1 : 0;
        const hold = (s.hold ?? null) as string | null;
        if (!HOLD.includes(hold) || !word(s.name)) throw wrong();
        const known = state.series().get(id);
        if (!known) {
          // Never fetched here, which 0 says: a series you follow is then fetched again.
          db.prepare('INSERT INTO series (id, name, year, year_end, publisher, type, language, description, in_library, hold, synced_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)')
            .run(id, word(s.name), count(s.year), count(s.yearEnd), word(s.publisher), word(s.type), word(s.language), word(s.description), mine, hold, count(s.updatedAt) ?? Date.now());
        } else if (mine && !known.mine) db.prepare('UPDATE series SET in_library = 1, hold = ? WHERE id = ?').run(hold, id);
        else continue;
        if (mine) done.series++;
      }

      const exists = db.prepare('SELECT 1 FROM issues WHERE id = ?');
      const places = new Map<number, number>();
      const changed = new Set<number>();
      for (const i of allIssues) {
        const [id, of] = [whole(i.id), whole(i.seriesId)];
        // Old exports give the order only by how they list the issues.
        const place = places.get(of) ?? 0;
        places.set(of, place + 1);
        if (exists.get(id) || !state.series().has(of)) continue;
        db.prepare('INSERT INTO issues (id, series_id, number, title, sort, cover_date, store_date, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, of, word(i.number) ?? '[nn]', word(i.title) ?? '', count(i.sort) ?? place, word(i.coverDate), word(i.storeDate), word(i.image));
        changed.add(of);
      }
      for (const id of changed) state.forget(id);

      const wanted = new Map<string, { kind: string; ref: string; date: string | null; ids: (number | null)[] }>();
      for (const r of allReads) {
        const [kind, ref, date] = [word(r.kind), word(r.ref), word(r.date)];
        if ((kind !== 'issue' && kind !== 'book') || !ref || (date && !/^\d{4}-\d\d-\d\d$/.test(date))) throw wrong();
        const key = JSON.stringify([kind, ref, date]);
        if (!wanted.has(key)) wanted.set(key, { kind, ref, date, ids: [] });
        wanted.get(key)!.ids.push(count(r.id));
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
      const skip = db.prepare("UPDATE issues SET skipped = 1 WHERE id = ? AND NOT skipped AND NOT EXISTS (SELECT 1 FROM reads WHERE kind = 'issue' AND ref = ?)");
      for (const i of allIssues) if (i.skipped) done.skips += skip.run(whole(i.id), String(i.id)).changes;

      // Your own stories keep their number if it is free. Where it isn't, whatever pointed at the old one follows.
      const renamed = new Map<string, string>();
      const rows = added.map((row) => {
        const [id, publisher, after, lane, title, main, about, parts] = [whole(row.id), word(row.publisher), word(row.after) ?? '', word(row.lane), word(row.title), row.main ? 1 : 0, word(row.about) ?? '', word(row.parts)];
        if (!isPublisher(publisher) || !lane || !title || !parts || !readable(json(parts))) throw wrong();
        const same = db.prepare('SELECT id FROM timeline_added WHERE publisher = ? AND lane = ? AND title = ? AND about = ? AND parts = ?').get(publisher, lane, title, about, parts);
        let now = Number(same?.id ?? 0);
        if (!now) {
          const free = !db.prepare('SELECT 1 FROM timeline_added WHERE id = ?').get(id);
          now = db.prepare('INSERT INTO timeline_added (id, publisher, after, lane, title, main, about, parts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .run(free ? id : null, publisher, after, lane, title, main, about, parts).lastInsertRowid;
          done.stories++;
        }
        renamed.set(`own-${id}`, `own-${now}`);
        return { now, after, fresh: !same };
      });
      for (const { now, after, fresh } of rows) if (fresh && renamed.has(after)) db.prepare('UPDATE timeline_added SET after = ? WHERE id = ?').run(renamed.get(after)!, now);

      for (const note of notes) {
        const [key, value] = [word(note.key), word(note.value)];
        if (!key || value === null || !NOTES.test(key)) continue;
        const kind = key.slice(0, key.indexOf(':'));
        const at = kind === 'series' ? key : `${kind}:${renamed.get(key.slice(kind.length + 1)) ?? key.slice(kind.length + 1)}`;
        let data = json(value) as Item;
        if ((kind === 'edit' || kind === 'was') && renamed.has(String(data?.after))) data = { ...data, after: renamed.get(String(data.after)) };
        // A series chosen for a story counts over a search that found nothing here, and is fetched when the story comes up.
        if (kind === 'series') data = { series: count(data?.series), tried: 0 };
        const here = state.note(at);
        if (here === null || (kind === 'series' && data.series && !(json(here) as Item).series)) db.prepare('INSERT OR REPLACE INTO timeline_notes (key, value) VALUES (?, ?)').run(at, JSON.stringify(data));
      }
    });
    return done;
  }

  return { save, restore };
}

function json(text: string): unknown {
  try { return JSON.parse(text); } catch { throw wrong(); }
}
