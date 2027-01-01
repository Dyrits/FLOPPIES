import type { State } from './state.ts';

/**
 * What failed, and when it may be tried again. Kept in the database: Cloudflare drops the app from memory within minutes,
 * and what always fails would otherwise be asked for over and over, ahead of everything else.
 */
export function createRetries(state: State) {
  return {
    /** When `name` may be tried again. 0 when nothing holds it back. */
    at: (name: string) => state.retries().get(name) ?? 0,
    hold(name: string, ms: number) {
      state.db.prepare('INSERT OR REPLACE INTO retries (name, until) VALUES (?, ?)').run(name, Date.now() + ms);
    },
    clear(name: string) {
      if (state.retries().has(name)) state.db.prepare('DELETE FROM retries WHERE name = ?').run(name);
    },
  };
}
export type Retries = ReturnType<typeof createRetries>;
