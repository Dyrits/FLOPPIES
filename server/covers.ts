import { DAY, MINUTE } from './client.ts';
import type { createComics } from './comics.ts';
import type { Db } from './db.ts';
import { HttpError } from './errors.ts';
import { COVERS, RECOMMENDATIONS } from './recommendations-data.ts';
import { createRetries } from './retries.ts';

export interface Picture { type: string; body: Uint8Array }

/** Downloads each cover once and keeps it in the database after that. A link that has expired is renewed. A refused one is left alone for a while. */
export function createCovers(db: Db, comics: Pick<ReturnType<typeof createComics>, 'coversLately' | 'renewCovers'>, retries = createRetries(db)) {
  const running = new Map<string, Promise<Picture>>();
  let active = 0;
  const waiting: (() => void)[] = [];
  const weekly = new Map<number, string>(); // Cover links for new and searched issues, whose series may not be stored.

  async function download(url: string, name: string, refusedFor: number): Promise<Picture> {
    if (active >= 4) await new Promise<void>((resolve) => waiting.push(resolve));
    active++;
    try {
      const response = await fetch(url, { headers: { 'User-Agent': 'Floppies/0.15 (personal reading log)' }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
      const type = response?.headers.get('content-type') ?? '';
      // Only plain pictures: an SVG can carry a script.
      if (!response?.ok || !/^image\/(jpeg|png|gif|webp|avif)\b/.test(type)) {
        // Without any answer, nothing reached it: the next look tries again.
        if (response) retries.hold(`picture:${url}`, refusedFor);
        throw new HttpError(404, 'No cover');
      }
      const body = new Uint8Array(await response.arrayBuffer());
      try {
        db.prepare('INSERT OR REPLACE INTO covers (name, type, body) VALUES (?, ?, ?)').run(name, type, body);
      } catch (error) {
        console.error(error); // Cloudflare keeps no row over 2 MB. The picture still shows.
      }
      return { type, body };
    } finally {
      active--;
      waiting.shift()?.();
    }
  }

  function picture(name: string, url: string, refusedFor = 5 * MINUTE): Promise<Picture> {
    const kept = db.prepare('SELECT type, body FROM covers WHERE name = ?').get(name) as unknown as Picture | undefined;
    if (kept) return Promise.resolve(kept);
    if (retries.at(`picture:${url}`) > Date.now()) return Promise.reject(new HttpError(404, 'No cover'));
    const job = running.get(name) ?? download(url, name, refusedFor).finally(() => running.delete(name));
    running.set(name, job);
    return job;
  }

  const link = (issue: number) => db.prepare('SELECT image, series_id AS series FROM issues WHERE id = ?').get(issue) as { image: string | null; series: number } | undefined;
  async function ofIssue(issue: number): Promise<Picture> {
    const name = `issue-${issue}`;
    const known = link(issue);
    // Floppies may have restarted since the week was shown.
    if (!known && !weekly.has(issue)) for (const [id, url] of comics.coversLately()) weekly.set(id, url);
    const url = known?.image ?? weekly.get(issue);
    if (!url) throw new HttpError(404, 'No cover');
    try {
      return await picture(name, url);
    } catch (error) {
      if (!known) throw error;
      await comics.renewCovers(known.series);
      const renewed = link(issue)?.image;
      if (!renewed || renewed === url) throw error;
      return picture(name, renewed);
    }
  }

  /** Only the covers the recommendations name can be asked for, so nothing else is ever fetched. */
  let recommended: Map<string, string | null> | undefined;
  async function ofRecommendation(id: string): Promise<Picture> {
    recommended ??= new Map(RECOMMENDATIONS.flatMap((g) => g.series.map((p) => [p[0], p[7]] as const)));
    const path = recommended.get(id);
    if (!path) throw new HttpError(404, 'No cover');
    // The browser then gets it from the source itself, so the server can wait long before it tries again.
    return picture(`recommendation-${id}`, COVERS + encodeURI(path), DAY);
  }

  return { ofIssue, ofRecommendation, /** Where the cover of an issue is, when its series isn't stored. */ remember: (issue: number, url: string) => void weekly.set(issue, url) };
}
