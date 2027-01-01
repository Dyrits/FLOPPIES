import type { Db } from './db.ts';

/**
 * What failed, and when it may be tried again. Kept in the database: Cloudflare drops the app from memory within minutes,
 * and what always fails would otherwise be asked for over and over, ahead of everything else.
 */
export function createRetries(db: Db) {
  let kept: Map<string, number> | undefined;
  const all = () => (kept ??= new Map(db.prepare('SELECT name, until FROM retries').all().map((r) => [String(r.name), Number(r.until)])));
  return {
    /** When `name` may be tried again. 0 when nothing holds it back. */
    at: (name: string) => all().get(name) ?? 0,
    hold(name: string, ms: number) {
      const until = Date.now() + ms;
      db.prepare('INSERT OR REPLACE INTO retries (name, until) VALUES (?, ?)').run(name, until);
      all().set(name, until);
    },
    clear(name: string) {
      if (all().delete(name)) db.prepare('DELETE FROM retries WHERE name = ?').run(name);
    },
  };
}
export type Retries = ReturnType<typeof createRetries>;
