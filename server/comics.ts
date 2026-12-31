import { HttpError } from './errors.ts';
import { fromMetron } from './metron.ts';
import { annual, plain } from './ranking.ts';
import type { Found, Source, SourceSeries } from './source.ts';
import type { State } from './state.ts';

/** SELECT list for an issue. `reads` counts its readings. */
export const ISSUE_COLUMNS = `i.id, i.series_id AS seriesId, i.number, i.title, i.cover_date AS coverDate, i.store_date AS storeDate, i.skipped, i.image IS NOT NULL AS hasCover,
  (SELECT COUNT(*) FROM reads r WHERE r.kind = 'issue' AND r.ref = CAST(i.id AS TEXT)) AS reads`;

export interface IssueRow { id: number; seriesId: number; number: string; title: string; coverDate: string | null; storeDate: string | null; skipped: number; hasCover: number; reads: number }

/** Comics come from Metron when Floppies has a login for it, otherwise from the Grand Comics Database. Series keep the source they came from. */
export function createComics(state: State, gcd: Source, metron: Source | null) {
  const { db } = state;
  const main = metron ?? gcd;
  const running = new Map<number, Promise<void>>();
  const sourceOf = (id: number) => {
    if (!fromMetron(id)) return gcd;
    if (!metron) throw new HttpError(503, 'This comes from Metron. Give Floppies your Metron login again to see it.');
    return metron;
  };

  /** Copies a series and every issue in it. Never touches your reads or skips. */
  function sync(id: number, fresh = false): Promise<void> {
    const existing = running.get(id);
    if (existing) return existing;
    const job = (async () => {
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
        for (const s of from) if (s.id !== id) state.forget(Number(s.id));
        issues.forEach((i, position) => put.run(i.id, id, i.number, i.title, position, i.coverDate, i.storeDate, i.image));
        adopt(series);
      });
    })().finally(() => running.delete(id));
    running.set(id, job);
    return job;
  }

  const seriesRow = (id: number) =>
    db.prepare('SELECT id, name, year, year_end AS yearEnd, publisher, type, language, description, in_library AS inLibrary, hold, synced_at AS syncedAt FROM series WHERE id = ?').get(id);
  const issuesOf = (id: number) => {
    const [reads, skipped] = [state.reads(), state.skipped()];
    return state.list(id).map((i): IssueRow => ({
      id: i.id, seriesId: id, number: i.number, title: i.title, coverDate: i.date, storeDate: i.store, skipped: Number(skipped.has(i.id)), hasCover: Number(i.hasCover), reads: reads.get(i.id)?.length ?? 0,
    }));
  };

  /**
   * Moves what you recorded on the Grand Comics Database's copy of a series over to Metron's, matching issues by number.
   * If a single issue you read or skipped has no match, nothing moves and the old copy stays as it is.
   */
  function adopt({ id, gcdId }: SourceSeries) {
    const old = gcdId ? seriesRow(gcdId) : undefined;
    if (!old) return;
    const from = issuesOf(gcdId!);
    const marked = from.filter((i) => i.reads || i.skipped);
    if (!old.inLibrary && !marked.length) return;
    const to = issuesOf(id);
    const plain = (n: string) => n.trim().toLowerCase().replace(/^0+(?=\d)/, '');
    const match = new Map(to.map((i) => [plain(i.number), i.id]));
    const target = (i: IssueRow) => (from.length === 1 && to.length === 1 ? to[0]!.id : match.get(plain(i.number)));
    if (marked.some((i) => !target(i))) return;
    for (const i of marked) {
      db.prepare("UPDATE reads SET ref = ? WHERE kind = 'issue' AND ref = ?").run(String(target(i)), String(i.id));
      if (i.skipped) db.prepare('UPDATE issues SET skipped = 1 WHERE id = ?').run(target(i)!);
    }
    db.prepare('UPDATE issues SET skipped = 0 WHERE series_id = ?').run(gcdId!);
    if (old.inLibrary) db.prepare('UPDATE series SET in_library = 1, hold = ?, updated_at = (SELECT updated_at FROM series WHERE id = ?) WHERE id = ?').run(old.hold ?? null, gcdId!, id);
    db.prepare('UPDATE series SET in_library = 0, hold = NULL WHERE id = ?').run(gcdId!);
  }

  async function getSeries(id: number, fresh = false): Promise<unknown> {
    const known = seriesRow(id);
    if (metron && known?.inLibrary && !fromMetron(id)) {
      // Followed since before Metron. If Metron has it too, answer with that copy: the page follows its id.
      const twin = await metron.twin?.(id).catch(() => null);
      if (twin) {
        await sync(twin, fresh);
        if (!seriesRow(id)!.inLibrary) return getSeries(twin);
      }
    }
    if (fresh || !known) await sync(id, fresh);
    return { ...seriesRow(id), issues: issuesOf(id) };
  }

  /** New cover links for a series whose links expired. At most once every five minutes, however many covers ask. */
  async function renewCovers(seriesId: number) {
    const row = seriesRow(seriesId) as { syncedAt: number } | undefined;
    if (row && Date.now() - row.syncedAt > 5 * 60_000) await sync(seriesId, true);
  }

  async function search(name: string, language: string) {
    const { best, more } = await main.search(name, language);
    const show = ({ gcdId, ...s }: Found) => ({ ...s, inLibrary: [s.id, gcdId].some((id) => id && state.series().get(id)?.mine) });
    return { best: best.map(show), more: more.map(show) };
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

  return { getSeries, renewCovers, search, named, annuals, /** Where to look for what Metron doesn't have. */ second: metron ? gcd : null, issueDetails: (id: number) => sourceOf(id).details(id), released: main.released,
    firstCovers: async (name: string) => (await main.firstCovers?.(name)) ?? [], coversLately: main.coversLately };
}
