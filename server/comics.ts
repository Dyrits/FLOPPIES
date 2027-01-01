import { MINUTE } from './client.ts';
import type { ComicSearch, FoundSeries, Issue, NewIssue, Series, SeriesInfo } from './contract.ts';
import { HttpError } from './errors.ts';
import { fromMetron } from './metron.ts';
import { annual, plain } from './ranking.ts';
import { clean, numberOf } from './ranges.ts';
import type { Found, Source, SourceSeries } from './source.ts';
import type { State } from './state.ts';

/** Comics come from Metron when Floppies has a login for it, otherwise from the Grand Comics Database. Series keep the source they came from. */
export function createComics(state: State, gcd: Source, metron: Source | null, namedByStories: (series: number) => Set<string> = () => new Set()) {
  const { db } = state;
  const main = metron ?? gcd;
  const running = new Map<number, { job: Promise<void>; fresh: boolean }>();
  const sourceOf = (id: number) => {
    if (!fromMetron(id)) return gcd;
    if (!metron) throw new HttpError(503, 'This comes from Metron. Give Floppies your Metron login again to see it.');
    return metron;
  };

  /** Copies a series and every issue in it. Never touches your reads or skips. */
  function sync(id: number, fresh = false): Promise<void> {
    // One fetch at a time. Asked for anew while one that may answer from what is kept is on its way, it goes again after that.
    const existing = running.get(id);
    if (existing && (existing.fresh || !fresh)) return existing.job;
    const job: Promise<void> = (async () => {
      await existing?.job.catch(() => {});
      const { series, issues } = await sourceOf(id).series(id, fresh);
      const now = Date.now();
      db.transaction(() => {
        db.prepare(`INSERT INTO series (id, name, year, year_end, publisher, type, language, description, synced_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET name = excluded.name, year = excluded.year, year_end = excluded.year_end, publisher = excluded.publisher,
            type = excluded.type, language = excluded.language, description = excluded.description, synced_at = excluded.synced_at`)
          .run(id, series.name, series.year, series.yearEnd, series.publisher, series.type, series.language, series.description, now, now);
        const put = db.prepare(`INSERT INTO issues (id, series_id, number, title, sort, cover_date, store_date, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET series_id = excluded.series_id, number = excluded.number, title = excluded.title, sort = excluded.sort,
            cover_date = excluded.cover_date, store_date = excluded.store_date, image = excluded.image
          WHERE (series_id, number, title, sort, cover_date, store_date, image) IS NOT (excluded.series_id, excluded.number, excluded.title, excluded.sort, excluded.cover_date, excluded.store_date, excluded.image)`);
        const from = db.prepare('SELECT DISTINCT series_id AS id FROM issues WHERE id IN (SELECT value FROM json_each(?))').all(JSON.stringify(issues.map((i) => i.id)));
        for (const s of from) if (s.id !== id) db.prepare('DELETE FROM lists WHERE series = ?').run(Number(s.id));
        issues.forEach((i, position) => put.run(i.id, id, i.number, i.title, position, i.coverDate, i.storeDate, i.image));
        adopt(series);
      });
    })().finally(() => { if (running.get(id)?.job === job) running.delete(id); });
    running.set(id, { job, fresh });
    return job;
  }

  const seriesRow = (id: number) =>
    db.prepare('SELECT id, name, year, year_end AS yearEnd, publisher, type, language, description, in_library AS inLibrary, hold, synced_at AS syncedAt FROM series WHERE id = ?').get(id);
  const issuesOf = (id: number) => {
    const [reads, skipped] = [state.reads(), state.skipped()];
    return state.list(id).map((i): Issue => ({
      id: i.id, seriesId: id, number: i.number, title: i.title, coverDate: i.date, storeDate: i.store, skipped: Number(skipped.has(i.id)), hasCover: Number(i.hasCover), reads: reads.get(i.id)?.length ?? 0,
    }));
  };

  /**
   * Moves what you recorded on the Grand Comics Database's copy of a series over to Metron's, matching issues by number.
   * If a single issue you read, skipped or named in a story has no match, nothing moves and the old copy stays as it is.
   * Otherwise it is noted that the series moved, so that stories you gave the old copy look at the new one.
   */
  function adopt({ id, gcdId }: SourceSeries) {
    const old = gcdId ? seriesRow(gcdId) : undefined;
    if (!old) return;
    const from = issuesOf(gcdId!);
    const to = issuesOf(id);
    if (!to.length) return;
    const bare = (n: string) => n.trim().toLowerCase().replace(/^0+(?=\d)/, '');
    const match = new Map(to.map((i) => [bare(i.number), i.id]));
    // Written another way, such as "30 [471]" for 30: only where that means one issue on each side.
    // Not numberOf: an issue without a number is not thereby #1.
    const sole = (list: Issue[]) => { const by = Map.groupBy(list, (i) => clean(i.number)); return (n: string) => (by.get(n)?.length === 1 ? by.get(n)![0] : undefined); };
    const [mine, theirs] = [sole(from), sole(to)];
    const target = (i: Issue) => (from.length === 1 && to.length === 1 ? to[0]!.id : (match.get(bare(i.number)) ?? (mine(clean(i.number)) && theirs(clean(i.number))?.id)));
    const marked = from.filter((i) => i.reads || i.skipped);
    const named = namedByStories(gcdId!);
    if (from.some((i) => (i.reads || i.skipped || named.has(numberOf(i))) && !target(i))) return;
    const at = `moved:${gcdId}`;
    if (state.note<number>(at) !== id) state.setNote(at, id);
    if (!old.inLibrary && !marked.length) return;
    for (const i of marked) {
      db.prepare("UPDATE reads SET ref = ? WHERE kind = 'issue' AND ref = ?").run(String(target(i)), String(i.id));
      if (i.skipped) db.prepare('UPDATE issues SET skipped = 1 WHERE id = ?').run(target(i)!);
    }
    db.prepare('UPDATE issues SET skipped = 0 WHERE series_id = ?').run(gcdId!);
    if (old.inLibrary) db.prepare('UPDATE series SET in_library = 1, hold = ?, updated_at = (SELECT updated_at FROM series WHERE id = ?) WHERE id = ?').run(old.hold ?? null, gcdId!, id);
    db.prepare('UPDATE series SET in_library = 0, hold = NULL WHERE id = ?').run(gcdId!);
  }

  /** Series whose move to Metron failed, how often in a row, and when last. */
  const stuck = new Map<number, { times: number; at: number }>();
  /** One failure is tried again at once. After a second, the series is left as it is for five minutes. */
  const leftAlone = (id: number) => { const s = stuck.get(id); return Boolean(s && s.times > 1 && Date.now() - s.at < 5 * MINUTE); };
  const failedToMove = (id: number) => void stuck.set(id, { times: (stuck.get(id)?.times ?? 0) + 1, at: Date.now() });

  async function getSeries(id: number, fresh = false): Promise<Series> {
    const known = seriesRow(id);
    if (metron && known?.inLibrary && !fromMetron(id) && (fresh || !leftAlone(id))) {
      try {
        // Followed since before Metron. If Metron has it too, answer with that copy: the page follows its id.
        const twin = await metron.twin?.(id);
        if (twin) await sync(twin, fresh);
        stuck.delete(id);
        if (twin && !seriesRow(id)!.inLibrary) return getSeries(twin);
      } catch (error) {
        // Whatever fails here, the copy you have still shows.
        if (!(error instanceof HttpError)) console.error(error);
        failedToMove(id);
      }
    }
    if (fresh || !known) await sync(id, fresh);
    return { ...(seriesRow(id) as unknown as SeriesInfo), issues: issuesOf(id) };
  }

  /** The last time the links of a series were asked for anew, and how that went. */
  const renewals = new Map<number, { at: number; job: Promise<void> }>();
  /** New cover links for a series whose links expired. At most once every five minutes, however many covers ask, and whether or not it works. */
  function renewCovers(seriesId: number): Promise<void> {
    const last = renewals.get(seriesId);
    if (last && Date.now() - last.at < 5 * MINUTE) return last.job;
    const row = seriesRow(seriesId) as { syncedAt: number } | undefined;
    if (!row || Date.now() - row.syncedAt <= 5 * MINUTE) return Promise.resolve();
    const job = sync(seriesId, true);
    renewals.set(seriesId, { at: Date.now(), job });
    return job;
  }

  async function search(name: string, language: string): Promise<ComicSearch> {
    const { best, more } = await main.search(name, language);
    const show = ({ gcdId, ...s }: Found) => ({ ...s, inLibrary: [s.id, gcdId].some((id) => Boolean(id && state.series().get(id)?.mine)) });
    return { best: best.map(show), more: more.map(show) };
  }

  /** What came out in one ISO week, your library's series first. */
  async function newThisWeek(week: string, { onCover, onMissing }: { onCover: (issue: number, url: string) => void; onMissing: (series: number) => void }): Promise<NewIssue[]> {
    if (!/^\d{4}-W\d\d$/.test(week)) throw new HttpError(400, 'Give a week to look at.');
    const mine = new Set([...state.series().values()].filter((s) => s.mine).map((s) => s.id));
    const issues = await main.released(week, (series) => mine.has(series));
    const stored = new Map<number, Set<number>>();
    const has = (series: number, issue: number) => {
      let ids = stored.get(series);
      if (!ids) stored.set(series, ids = new Set(state.list(series).map((x) => x.id)));
      return ids.has(issue);
    };
    for (const i of issues) {
      if (i.image) onCover(i.id, i.image);
      if (mine.has(i.seriesId) && !has(i.seriesId, i.id)) onMissing(i.seriesId);
    }
    return issues.map(({ image, ...i }) => ({ ...i, hasCover: Boolean(image), mine: mine.has(i.seriesId) }))
      .sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name));
  }

  /** Series that could be the one called `name`, likeliest first: right name, right year, then out in the years `from` to `to`. With `begun`, only those that began that year, which is quicker. */
  async function named(name: string, year: number | null, from: number, to: number, begun?: number, source = main): Promise<Found[]> {
    // Every word has to be in the title, so what may be written another way is left out.
    const words = name.replace(/[’‘]/g, "'").replace(/\s[–-]\s/g, ' ').replace(/[:,](?=\s|$)/g, '');
    const fits = (list: Found[]) => {
      const possible = list.filter((s) => s.year <= to + 1 && (s.yearEnd ?? 9999) >= from - 1);
      const exact = possible.filter((s) => plain(s.name) === plain(name));
      const away = (s: Found) => (year ? Math.min(2, Math.abs(s.year - year)) : 0);
      return (exact.length ? exact : possible.filter((s) => plain(s.name).startsWith(plain(name)) && s.year >= from - 1)).sort((a, b) => away(a) - away(b) || b.year - a.year).slice(0, 3);
    };
    const look = async (q: string) => { const { best, more } = await source.search(q, source === metron ? '' : 'en', begun ? { year: begun } : { far: true }); return fits([...best, ...more]); };
    const found = await look(source === metron ? words : name.replace(/[’‘]/g, "'"));
    // "Rann-Thanagar War" can be filed as "Rann/Thanagar War", and "&" as "and".
    const apart = words.replace(/[-–/]/g, ' ').replace(/(^|\s)(&|and)(?=\s)/gi, ' ').replace(/\s+/g, ' ').trim();
    return found.length || apart === words ? found : look(apart);
  }

  /** Series that can hold the annual of one year, under any of the names it may be filed under. */
  async function annuals(name: string, number: string, source = main): Promise<Found[]> {
    const wanted = annual(name, number);
    for (const q of wanted?.searches ?? []) {
      const { best, more } = await source.search(q, source === metron ? '' : 'en', { far: true });
      const found = [...best, ...more].flatMap((s) => { const fit = wanted!.fits(s); return fit ? [{ s, dated: fit.dated }] : []; });
      if (found.length) return found.sort((a, b) => Number(b.dated) - Number(a.dated)).slice(0, 3).map((f) => f.s);
    }
    return [];
  }

  return { getSeries, renewCovers, search, newThisWeek, named, annuals, /** Where to look for what Metron doesn't have. */ second: metron ? gcd : null, issueDetails: (id: number) => sourceOf(id).details(id),
    firstCovers: async (name: string) => (await main.firstCovers?.(name)) ?? [], coversLately: main.coversLately };
}
