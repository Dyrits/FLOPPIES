import type { Db } from './db.ts';
import { HttpError } from './errors.ts';

export const MINUTE = 60_000;
export const DAY = 1440 * MINUTE;
const GAP = 400; // Be gentle: these are volunteer projects.
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Page<T> { next: string | null; results: T[] }
export interface ClientOptions {
  /** As in "The Grand Comics Database". */ name: string; base: string; authorization?: string;
  /** Goes before the address in the cache, so two services never share an entry. */ prefix: string;
  /** What to say at a limit, given how long it lasts. */ limited: (wait: string) => string;
}
export const basic = (username: string, password: string) => `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
export const query = (params: Record<string, string | number>) => new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();

/** One request at a time, spaced out, with retries, a cache, and respect for the limit. */
export function createClient(db: Db, { name, base, authorization, prefix, limited }: ClientOptions) {
  const root = new URL(base).pathname;
  let gate: Promise<unknown> = Promise.resolve();
  let blockedUntil = 0;

  async function clear() {
    const wait = blockedUntil - Date.now();
    if (wait <= 0) return;
    // A limit per minute is worth waiting for. An hourly or daily one is not.
    if (wait <= 25_000) return sleep(wait);
    // Not a clock time: the server may be in another time zone.
    const minutes = Math.ceil(wait / MINUTE);
    throw new HttpError(503, limited(minutes < 90 ? `${minutes} minute${minutes === 1 ? '' : 's'}` : `${Math.round(minutes / 60)} hours`));
  }

  async function send(url: string): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      await clear();
      let response: Response;
      try {
        response = await fetch(url, {
          signal: AbortSignal.timeout(45_000),
          headers: { Accept: 'application/json', 'User-Agent': 'Floppies/0.19 (personal reading log)', ...(authorization && { Authorization: authorization }) },
        });
      } catch {
        throw new HttpError(502, `${name} could not be reached. Check your connection and try again.`);
      }
      const spent = (window: string) => response.headers.get(`x-ratelimit-${window}-remaining`) === '0' ? Number(response.headers.get(`x-ratelimit-${window}-reset`)) * 1000 : 0;
      blockedUntil = Math.max(blockedUntil, spent('burst') || 0, spent('sustained') || 0);
      if (response.ok && response.headers.get('content-type')?.includes('json')) return response.text();
      if (response.status === 429) {
        blockedUntil = Math.max(blockedUntil, Date.now() + (Number(response.headers.get('retry-after')) || 60) * 1000);
        if (attempt < 2) continue;
        throw new HttpError(503, limited('a minute'));
      }
      if (response.status >= 500 && attempt < 2) {
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      if (response.status === 401) throw new HttpError(502, `${name} refused the login you gave Floppies.`);
      if (response.status === 404) throw new HttpError(404, `${name} has no record of that.`);
      if (response.ok || response.status === 403) throw new HttpError(502, `${name} sent a security check instead of data. Wait a few minutes and try again.`);
      throw new HttpError(502, `${name} answered with an error (${response.status}).`);
    }
  }
  function request(url: string): Promise<string> {
    const job = gate.then(() => send(url));
    gate = job.catch(() => {}).then(() => sleep(GAP));
    return job;
  }

  async function ask(path: string) {
    const body = await request(base + path);
    db.prepare('INSERT OR REPLACE INTO cache (url, body, at) VALUES (?, ?, ?)').run(prefix + path, body, Date.now());
    return body;
  }
  /** What is on its way, for whoever asks the same meanwhile. */
  const coming = new Map<string, Promise<string>>();
  async function get<T>(path: string, maxAge: number): Promise<T> {
    const hit = db.prepare('SELECT body, at FROM cache WHERE url = ?').get(prefix + path) as { body: string; at: number } | undefined;
    if (hit && Date.now() - hit.at < maxAge) return JSON.parse(hit.body) as T;
    // Asked for anew, it goes on its own: what is on its way may have left before the change you expect.
    if (!maxAge) return JSON.parse(await ask(path)) as T;
    let job = coming.get(path);
    if (!job) coming.set(path, job = ask(path).finally(() => coming.delete(path)));
    return JSON.parse(await job) as T;
  }
  /** With `partial`, a page after the first that fails ends the list there. */
  async function pages<T>(first: string, maxAge: number, limit = 30, partial = false): Promise<T[]> {
    const out: T[] = [];
    let path: string | null = first;
    for (let n = 0; path && n < limit; n++) {
      let page: Page<T>;
      try {
        page = await get<Page<T>>(path, maxAge);
      } catch (error) {
        if (partial && n && error instanceof HttpError) break;
        throw error;
      }
      out.push(...page.results);
      // Keep only the path and query of `next`, so a password never goes to another host.
      const next: URL | null = page.next ? new URL(page.next) : null;
      path = next?.pathname.startsWith(root) ? next.pathname.slice(root.length) + next.search : null;
    }
    return out;
  }
  /** Lists already fetched whose address starts this way, without asking again. */
  const kept = <T>(start: string) => db.prepare('SELECT body FROM cache WHERE url >= ? AND url < ?').all(prefix + start, `${prefix + start}\uffff`).flatMap((r) => (JSON.parse(String(r.body)) as Page<T>).results);
  return { get, pages, kept };
}
