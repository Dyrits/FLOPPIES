import type { Db, Row, Statement } from './db.ts';

/**
 * Cloudflare counts every row a query reads: 5 million a day are free, and only one copy of the app ever runs. So what nearly
 * every page needs is read once, kept in memory, and follows each write from there. `db` is the only way in: a write that goes
 * through it answers with the rows it changed (RETURNING), so nothing here can be forgotten.
 */
export interface SeriesRow { id: number; name: string; year: number | null; yearEnd: number | null; publisher: string | null; mine: number; hold: string | null; syncedAt: number; updatedAt: number }
/** An issue as every list needs it. Whether it was read or skipped is kept apart. */
export interface Listed { id: number; number: string; title: string; hasCover: boolean; date: string | null; store: string | null }
export interface Person { characters: string[]; writers: string[]; artists: string[]; at: number }

const KEPT = ['series', 'issues', 'reads', 'timeline_notes', 'people'];
const names = (v: unknown) => JSON.parse(String(v)) as string[];

export function createState(base: Db) {
  let series: Map<number, SeriesRow> | null = null;
  /** Each reading, and the readings of each issue. */
  let reads: { byId: Map<number, number>; byIssue: Map<number, number[]> } | null = null;
  let skipped: Set<number> | null = null;
  let notes: Map<string, string> | null = null;
  let people: Map<number, Person> | null = null;
  let lists = new Map<number, { syncedAt: number; issues: Listed[] }>();
  let owners = new Map<number, number>();
  const reset = () => { series = reads = skipped = notes = people = null; lists = new Map(); owners = new Map(); };

  // ---- following the writes
  const putSeries = (r: Row) => void series!.set(Number(r.id), {
    id: Number(r.id), name: String(r.name), year: r.year as number | null, yearEnd: r.year_end as number | null, publisher: r.publisher as string | null,
    mine: Number(r.in_library), hold: r.hold as string | null, syncedAt: Number(r.synced_at), updatedAt: Number(r.updated_at),
  });
  const dropRead = (id: number) => {
    const issue = reads!.byId.get(id);
    if (issue === undefined) return;
    reads!.byId.delete(id);
    const left = reads!.byIssue.get(issue)!.filter((x) => x !== id);
    if (left.length) reads!.byIssue.set(issue, left); else reads!.byIssue.delete(issue);
  };
  const putRead = (r: Row) => {
    const id = Number(r.id);
    dropRead(id);
    if (r.kind !== 'issue') return;
    const issue = Number(r.ref);
    reads!.byId.set(id, issue);
    reads!.byIssue.set(issue, [...(reads!.byIssue.get(issue) ?? []), id].sort((a, b) => a - b));
  };
  const putPerson = (r: Row) => void people!.set(Number(r.issue), { characters: names(r.characters), writers: names(r.writers), artists: names(r.artists), at: Number(r.at) });
  function follow(table: string, gone: boolean, rows: Row[]) {
    for (const r of rows) {
      if (table === 'series' && series) { if (gone) series.delete(Number(r.id)); else putSeries(r); }
      if (table === 'reads' && reads) { if (gone) dropRead(Number(r.id)); else putRead(r); }
      if (table === 'timeline_notes' && notes) { if (gone) notes.delete(String(r.key)); else notes.set(String(r.key), String(r.value)); }
      if (table === 'people' && people) { if (gone) people.delete(Number(r.issue)); else putPerson(r); }
      if (table === 'issues') {
        const id = Number(r.id);
        if (gone) owners.delete(id); else owners.set(id, Number(r.series_id));
        if (skipped) { if (!gone && r.skipped) skipped.add(id); else skipped.delete(id); }
      }
    }
  }
  const db: Db = {
    transaction(work) {
      // What was followed so far never happened.
      try { base.transaction(work); } catch (error) { reset(); throw error; }
    },
    prepare(sql): Statement {
      const [, verb, table = ''] = /^\s*(INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM)\s+(\w+)/i.exec(sql) ?? [];
      if (!verb || !KEPT.includes(table)) return base.prepare(sql);
      const gone = /^delete/i.test(verb);
      if (/\bRETURNING\b(?!\s+\*)/i.test(sql)) throw new Error('A write to this table has to return whole rows.');
      const statement = base.prepare(/\bRETURNING\b/i.test(sql) ? sql : `${sql} RETURNING *`);
      const all: Statement['all'] = (...values) => { const rows = statement.all(...values); follow(table, gone, rows); return rows; };
      return { all, get: (...values) => all(...values)[0], run: (...values) => { const rows = all(...values); return { changes: rows.length, lastInsertRowid: Number(rows.at(-1)?.id ?? 0) }; } };
    },
  };

  // ---- reading it
  const allSeries = () => {
    if (!series) { series = new Map(); for (const r of base.prepare('SELECT id, name, year, year_end, publisher, in_library, hold, synced_at, updated_at FROM series').all()) putSeries(r); }
    return series;
  };
  const allReads = () => {
    if (!reads) { reads = { byId: new Map(), byIssue: new Map() }; for (const r of base.prepare('SELECT id, kind, ref FROM reads').all()) putRead(r); }
    return reads.byIssue;
  };
  const allSkipped = () => (skipped ??= new Set(base.prepare('SELECT id FROM issues WHERE skipped = 1').all().map((r) => Number(r.id))));
  const allNotes = () => (notes ??= new Map(base.prepare('SELECT key, value FROM timeline_notes').all().map((r) => [String(r.key), String(r.value)])));
  const allPeople = () => {
    if (!people) { people = new Map(); for (const r of base.prepare('SELECT * FROM people').all()) putPerson(r); }
    return people;
  };
  /** One value, without reading them all for it. */
  const note = (key: string) => (notes ? notes.get(key) : (base.prepare('SELECT value FROM timeline_notes WHERE key = ?').get(key)?.value as string | undefined)) ?? null;

  /** The issues of a series, in order. The table `lists` holds them in a single row, good for as long as the series isn't fetched again. */
  function list(id: number): Listed[] {
    const s = allSeries().get(id);
    if (!s) return [];
    const hit = lists.get(id);
    if (hit?.syncedAt === s.syncedAt) return hit.issues;
    const row = base.prepare('SELECT synced_at, body FROM lists WHERE series = ?').get(id);
    type Packed = [number, string, string, 0 | 1, string | null, string | null];
    let packed = row && row.synced_at === s.syncedAt ? (JSON.parse(String(row.body)) as Packed[]) : null;
    if (!packed) {
      packed = base.prepare('SELECT id, number, title, image IS NOT NULL AS cover, cover_date, store_date FROM issues WHERE series_id = ? ORDER BY sort').all(id)
        .map((r) => [r.id, r.number, r.title, r.cover, r.cover_date, r.store_date] as Packed);
      base.prepare('INSERT OR REPLACE INTO lists (series, synced_at, body) VALUES (?, ?, ?)').run(id, s.syncedAt, JSON.stringify(packed));
    }
    const issues = packed.map(([id, number, title, cover, date, store]): Listed => ({ id, number, title, hasCover: Boolean(cover), date, store }));
    for (const i of issues) owners.set(i.id, id);
    lists.set(id, { syncedAt: s.syncedAt, issues });
    return issues;
  }
  /** An issue moved to another series, so what is kept of the one it was in is wrong. */
  const forget = (id: number) => { lists.delete(id); base.prepare('DELETE FROM lists WHERE series = ?').run(id); };
  /** The series each issue you read is in. */
  function ownersOfReads() {
    const read = allReads();
    for (const s of allSeries().values()) if (s.mine) list(s.id);
    const left = [...read.keys()].filter((i) => !owners.has(i));
    if (left.length) for (const r of base.prepare('SELECT id, series_id FROM issues WHERE id IN (SELECT value FROM json_each(?))').all(JSON.stringify(left))) owners.set(Number(r.id), Number(r.series_id));
    return owners;
  }
  return { db, series: allSeries, reads: allReads, skipped: allSkipped, notes: allNotes, people: allPeople, note, list, forget, ownersOfReads, started: (id: number) => list(id).some((i) => allReads().has(i.id)) };
}
export type State = ReturnType<typeof createState>;
