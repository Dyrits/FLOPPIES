import type { Db } from './db.ts';
import { HttpError } from './errors.ts';

/** What you decided about a series. Without a decision (null), its status follows from the issues read. */
export const HOLD = [null, 'reading', 'paused', 'wrapped', 'dropped'];
/** Where a series stood before a change, so that undoing puts it back. */
export interface Standing { id: number; hold: string | null; inLibrary: number; /** When it last had a change of yours, which orders the library. */ updatedAt?: number }

/** Refuses a status that doesn't exist. Run it on everything that comes back from the browser. */
export function checkStandings(list: Standing[]) {
  if (list.some((s) => !HOLD.includes(s.hold))) throw new HttpError(400, 'That status is not valid.');
}
export const standingOf = (s: { id: number; hold: string | null; mine: number; updatedAt: number }): Standing => ({ id: s.id, hold: s.hold, inLibrary: s.mine, updatedAt: s.updatedAt });
export function putStandings(db: Db, list: Standing[]) {
  for (const s of list) db.prepare('UPDATE series SET hold = ?, in_library = ?, updated_at = COALESCE(?, updated_at) WHERE id = ?').run(s.hold, s.inLibrary, s.updatedAt ?? null, s.id);
}

/** Pausing what was never begun leaves it to read. */
export const pausedOr = (started: boolean) => (started ? 'paused' : null);

/** How much of a series is read, and how much skipped without being read. */
export function tally(issues: { id: number }[], reads: { has(id: number): boolean }, skipped: { has(id: number): boolean }) {
  return { total: issues.length, done: issues.filter((i) => reads.has(i.id)).length, skipped: issues.filter((i) => skipped.has(i.id) && !reads.has(i.id)).length };
}
