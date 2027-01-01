import { DAY } from './client.ts';

/** Readings had a date once. Old ones keep it, so that undoing puts back exactly what was there. */
export interface Read { ref: string; date: string | null; /** The number it had, so that undoing an unmark gives it back. */ id?: number }

/** What Floppies needs from SQLite. `node.ts` provides it on a computer, `cloudflare.ts` inside a Durable Object. */
export type Value = string | number | null | Uint8Array;
export type Row = Record<string, Value>;
export interface Statement {
  get(...values: Value[]): Row | undefined;
  all(...values: Value[]): Row[];
  run(...values: Value[]): { changes: number; lastInsertRowid: number };
}
export interface Db {
  prepare(sql: string): Statement;
  /** Everything in `work` is kept, or nothing when it throws. */
  transaction(work: () => void): void;
}

/** `series` and `issues` mirror what Metron or the Grand Comics Database says. What you read lives only in `reads`: one row per reading, so rereads count. */
export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS series (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, year INTEGER, year_end INTEGER, publisher TEXT, type TEXT, language TEXT, description TEXT,
    in_library INTEGER NOT NULL DEFAULT 0, hold TEXT,
    synced_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS issues (
    id INTEGER PRIMARY KEY, series_id INTEGER NOT NULL REFERENCES series(id), number TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', sort INTEGER NOT NULL,
    cover_date TEXT, store_date TEXT, image TEXT, skipped INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS issues_series ON issues(series_id, sort);
  -- \`kind\` is always 'issue'. Floppies also kept books once, and theirs may still be here.
  CREATE TABLE IF NOT EXISTS reads (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('issue', 'book')), ref TEXT NOT NULL, date TEXT
  );
  CREATE INDEX IF NOT EXISTS reads_ref ON reads(kind, ref);
  CREATE INDEX IF NOT EXISTS issues_skipped ON issues(id) WHERE skipped = 1;
  -- Your own entries in the timeline, and what you decided about it: series:… (matches), passed:… (stories skipped), reading:… (stories started or paused).
  CREATE TABLE IF NOT EXISTS timeline_added (
    id INTEGER PRIMARY KEY AUTOINCREMENT, publisher TEXT NOT NULL, after TEXT NOT NULL, lane TEXT NOT NULL, title TEXT NOT NULL, main INTEGER NOT NULL, about TEXT NOT NULL DEFAULT '', parts TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS timeline_notes (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  -- Who is in an issue and who made it, as lists of names. See people.ts.
  CREATE TABLE IF NOT EXISTS people (issue INTEGER PRIMARY KEY, characters TEXT NOT NULL, writers TEXT NOT NULL, artists TEXT NOT NULL, at INTEGER NOT NULL);
  -- The issues of a series in one row, so that showing them reads one row and not hundreds. Made from \`issues\` when needed. See state.ts.
  CREATE TABLE IF NOT EXISTS lists (series INTEGER PRIMARY KEY, synced_at INTEGER NOT NULL, body TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS cache (url TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS covers (name TEXT PRIMARY KEY, type TEXT NOT NULL, body BLOB NOT NULL);
  -- What failed, and when it may be tried again. See retries.ts.
  CREATE TABLE IF NOT EXISTS retries (name TEXT PRIMARY KEY, until INTEGER NOT NULL);
`;

/** Columns that older versions didn't have. */
const ADDED = [['series', 'language', 'TEXT'], ['issues', 'title', "TEXT NOT NULL DEFAULT ''"], ['issues', 'skipped', 'INTEGER NOT NULL DEFAULT 0']] as const;

/** Makes the tables, and brings older ones up to date: the same on a computer and in a Durable Object. */
export function prepareDb(exec: (sql: string) => void, columns: (table: string) => string[]) {
  // Before the schema: one of its indexes needs a column that an older table doesn't have. A table that isn't there yet has none.
  for (const [table, column, type] of ADDED) {
    const have = columns(table);
    if (have.length && !have.includes(column)) exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
  exec(SCHEMA);
}
/** For `columns` above. */
export const COLUMNS = 'SELECT name FROM pragma_table_info(?)';

/** Throws out what is no longer used. Lists of issues are copied into the database, and nothing in the cache is used after 30 days. Looking reads the whole table, so once a day will do. */
export function sweep(db: Db, last: number | string | null) {
  if (Number(last ?? 0) >= Date.now() - DAY) return;
  db.prepare("DELETE FROM cache WHERE at < ? OR (at < ? AND (url LIKE '/issues/?%' OR url LIKE 'metron:%/issue_list/%' OR url LIKE 'metron:/issue/?store%'))").run(Date.now() - 30 * DAY, Date.now() - DAY);
  db.prepare('DELETE FROM retries WHERE until < ?').run(Date.now());
  db.prepare("INSERT OR REPLACE INTO timeline_notes (key, value) VALUES ('swept', ?)").run(String(Date.now()));
}
