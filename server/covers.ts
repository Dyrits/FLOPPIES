import type { Db } from './db.ts';
import { HttpError } from './errors.ts';

export interface Picture { type: string; body: Uint8Array }

/** Downloads each cover once and keeps it in the database after that. */
export function createCovers(db: Db) {
  const running = new Map<string, Promise<Picture>>();
  let active = 0;
  const waiting: (() => void)[] = [];

  async function download(url: string, name: string): Promise<Picture> {
    if (active >= 4) await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'Floppies/0.15 (personal reading log)' }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
      const type = response?.headers.get('content-type') ?? '';
      // Only plain pictures: an SVG can carry a script.
      if (!response?.ok || !/^image\/(jpeg|png|gif|webp|avif)\b/.test(type)) throw new HttpError(404, 'No cover');
      const body = new Uint8Array(await response.arrayBuffer());
      db.prepare('INSERT OR REPLACE INTO covers (name, type, body) VALUES (?, ?, ?)').run(name, type, body);
      return { type, body };
    } finally {
      active--;
      waiting.shift()?.();
    }
  }

  return (name: string, url: string): Promise<Picture> => {
    const kept = db.prepare('SELECT type, body FROM covers WHERE name = ?').get(name) as unknown as Picture | undefined;
    if (kept) return Promise.resolve(kept);
    const job = running.get(name) ?? download(url, name).finally(() => running.delete(name));
    running.set(name, job);
    return job;
  };
}
