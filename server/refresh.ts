import { DAY, MINUTE } from './client.ts';
import { HttpError } from './errors.ts';
import { fromMetron } from './metron.ts';
import type { SeriesRow, State } from './state.ts';

const HOUR = 60 * MINUTE;

/**
 * Fetches the series you follow again, one at a time, so that new issues arrive on their own: once a day while a series
 * runs, once a month when it ended. One you dropped or wrapped yourself is left as it is.
 */
export function createRefresh(state: State, { fetch, metron, pace }: { fetch: (id: number) => Promise<unknown>; metron: boolean; /** As for people.ts. */ pace: number }) {
  /** Series with an issue out that isn't stored. They don't wait their turn. */
  const asked = new Set<number>();
  /** When a series that failed may be tried again. */
  const failed = new Map<number, number>();
  let notBefore = 0;

  const followed = (s: SeriesRow | undefined): s is SeriesRow => Boolean(s?.mine && s.hold !== 'dropped' && s.hold !== 'wrapped' && (metron || !fromMetron(s.id)));
  const ended = (s: SeriesRow) => Boolean(s.yearEnd && s.yearEnd < new Date().getFullYear() - 1);
  const dueAt = (s: SeriesRow) => Math.max(failed.get(s.id) ?? 0, asked.has(s.id) ? 0 : s.syncedAt + (ended(s) ? 30 : 1) * DAY);

  async function again(id: number) {
    try {
      await fetch(id);
      failed.delete(id);
    } finally {
      asked.delete(id);
    }
  }

  /** Fetches the series that has waited longest. Answers how long until there is another, or null when you follow none. */
  async function step(): Promise<number | null> {
    const now = Date.now();
    if (now < notBefore) return notBefore - now;
    const all = [...state.series().values()].filter(followed).map((s) => ({ id: s.id, at: dueAt(s) })).sort((a, b) => a.at - b.at);
    const [first] = all;
    if (!first) return null;
    // Never more than a day: a timer can't wait a month.
    if (first.at > now) return Math.min(DAY, first.at - now);
    // The Grand Comics Database allows 30 requests an hour, and you need most of them.
    let wait = (fromMetron(first.id) ? 10 : 300) * pace;
    try {
      await again(first.id);
    } catch (error) {
      if (!(error instanceof HttpError)) console.error(error);
      const gone = error instanceof HttpError && error.status === 404;
      failed.set(first.id, now + (gone ? 30 * DAY : HOUR));
      // Over a limit, or down: leave the others for a while too.
      if (!gone) wait = 100 * pace;
    }
    notBefore = Date.now() + wait;
    return wait;
  }

  return {
    step,
    /** A followed series has an issue that isn't stored. Once an hour is enough, in case the database doesn't list it yet. */
    ask(id: number) {
      const s = state.series().get(id);
      if (followed(s) && Date.now() - s.syncedAt > HOUR) asked.add(id);
    },
    /** For the page of a series: what was asked for is fetched before it shows. If that fails, what is stored will do. */
    async catchUp(id: number) {
      if (asked.has(id)) await again(id).catch((e: unknown) => { if (!(e instanceof HttpError)) throw e; });
    },
  };
}

/** For a job that doesn't watch the clock itself: called early, it only says how long is left. */
export function patient(job: () => Promise<number | null>) {
  let until = 0;
  return async () => {
    const left = until - Date.now();
    if (left > 0) return left;
    const wait = await job();
    until = wait === null ? 0 : Date.now() + wait;
    return wait;
  };
}
