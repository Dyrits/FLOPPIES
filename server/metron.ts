import { basic, createClient, DAY, MINUTE, query } from './client.ts';
import type { Db } from './db.ts';
import { rank } from './ranking.ts';
import { credits, type Source } from './source.ts';

// Metron, a database of American comics. API: https://github.com/Metron-Project/metron/blob/master/api/README.md
interface Item { id: number; name: string }
interface MetronFound { id: number; series: string; year_began: number; year_end: number | null; issue_count: number; publisher: Item; series_type: Item; gcd_id: number | null }
interface MetronSeries { id: number; name: string; year_began: number; year_end: number | null; publisher: Item; series_type: Item; language: string; desc: string; gcd_id: number | null }
interface MetronIssue { id: number; series: Item; number: string; issue: string; cover_date: string | null; store_date: string | null; image: string | null }
interface MetronDetails { page?: number | null; title: string; name: string[]; desc: string; characters: Item[]; credits: { creator: string; role: Item[] }[]; attribution?: { source: string }[] }

export interface MetronOptions { token?: string; username?: string; password?: string; base?: string }

/** Metron and the Grand Comics Database number things separately. Metron's numbers are raised by this much, so both fit in one log. */
export const METRON = 1_000_000_000;
export const fromMetron = (id: number) => id > METRON;

/** Editions of issues that exist elsewhere. */
const COLLECTED = /^(trade paperback|hardcover|omnibus|digital chapters)$/i;
/** Metron writes the kind and the year behind a title: "Ultimate Spider-Man TPB (2001)". */
const SUFFIX = /(?: (TPB|HC|GN))? \(\d{4}\)( Digital)?$/;
const OFFICE = /editor|president|publisher|chief|production|executive|director|design|consult|manager/i;

/** Monday and Sunday of an ISO week such as 2026-W51. */
export function daysOf(week: string): [string, string] {
  const [year, number] = week.split('-W').map(Number) as [number, number];
  // 4 January is always in the first week.
  const first = new Date(Date.UTC(year, 0, 4));
  const day = (n: number) => new Date(Date.UTC(year, 0, 4 - ((first.getUTCDay() + 6) % 7) + (number - 1) * 7 + n)).toISOString().slice(0, 10);
  return [day(0), day(6)];
}

export function createMetron(db: Db, { token, username, password, base = 'https://metron.cloud/api' }: MetronOptions): Source {
  const { get, pages, kept } = createClient(db, {
    name: 'Metron', base, prefix: 'metron:', authorization: token ? `Bearer ${token}` : basic(username ?? '', password ?? ''),
    limited: (wait) => `Metron's limit is used up. Try again in ${wait}: what was already found is kept.`,
  });
  const WEEK = '/issue/?store_date_range_after=';
  const FIRST = '/issue/?number=1&series_q=';
  return {
    async search(name, language, { year, far } = {}) {
      // Every word has to be in the title. Sorted by title, so a common word needs a few pages.
      const found = await pages<MetronFound>(`/series/?${query({ q: name, ...(language && { language }), ...(year && { year_began: year }) })}`, DAY, far ? 10 : 4);
      const { best, more } = rank(name, found.filter((s) => !COLLECTED.test(s.series_type.name)).map((s) => ({
        id: s.id + METRON, gcdId: s.gcd_id, name: s.series.replace(SUFFIX, ''), year: s.year_began, yearEnd: s.year_end, language, count: s.issue_count,
        year_began: s.year_began, country: 'us', publication_type: 'magazine', publishing_format: s.series_type.name, issue_count: s.issue_count, publisher: s.publisher,
      })));
      const show = ({ id, gcdId, name, year, yearEnd, publisher, language, count }: (typeof best)[number]) => ({ id, gcdId, name, year, yearEnd, publisher: publisher?.name ?? null, language, count });
      return { best: best.map(show), more: more.map(show) };
    },
    async series(id, fresh) {
      const key = id - METRON;
      const s = await get<MetronSeries>(`/series/${key}/`, fresh ? 0 : DAY);
      const issues = await pages<MetronIssue>(`/series/${key}/issue_list/`, fresh ? 0 : 60 * MINUTE);
      return {
        series: { id, gcdId: s.gcd_id, name: s.name, year: s.year_began, yearEnd: s.year_end, publisher: s.publisher.name, type: s.series_type.name, language: s.language, description: s.desc },
        issues: issues.map((i) => ({ id: i.id + METRON, number: i.number, title: '', coverDate: i.cover_date, storeDate: i.store_date, image: i.image })),
      };
    },
    async details(id) {
      const d = await get<MetronDetails>(`/issue/${id - METRON}/`, 30 * DAY);
      const people = credits();
      for (const c of d.credits) for (const r of c.role) if (!OFFICE.test(r.name)) people.add(c.creator, r.name);
      const sources = [...new Set((d.attribution ?? []).map((a) => a.source))].filter(Boolean);
      return {
        stories: d.name?.length ? d.name : [d.title].filter(Boolean), synopsis: d.desc + (d.desc && sources.length ? `\n\nText from ${sources.join(' and ')}.` : ''),
        characters: d.characters.map((c) => c.name).join('; '), pages: d.page || null, credits: people.list(), link: `https://metron.cloud/issue/${id - METRON}/`, from: 'Metron',
      };
    },
    async released(week, follows) {
      const [monday, sunday] = daysOf(week);
      const issues = await pages<MetronIssue>(`${WEEK}${monday}&store_date_range_before=${sunday}`, 6 * 60 * MINUTE, 6);
      return issues.filter((i) => follows(i.series.id + METRON) || !/ (TPB|HC|GN) \(\d{4}\)| \(\d{4}\) Digital|\bomnibus\b/i.test(i.issue))
        .map((i) => ({ id: i.id + METRON, seriesId: i.series.id + METRON, name: i.series.name, number: i.number, image: i.image }));
    },
    async firstCovers(name) {
      const issues = await pages<MetronIssue>(FIRST + encodeURIComponent(name.toLowerCase()), 7 * DAY, 2);
      return issues.filter((i) => i.image).map((i) => ({ series: i.series.id + METRON, issue: i.id + METRON, image: i.image! }));
    },
    async twin(gcdId) {
      const { results } = await get<{ results: MetronFound[] }>(`/series/?gcd_id=${gcdId}`, 7 * DAY);
      return results[0] ? results[0].id + METRON : null;
    },
    coversLately: () => new Map([...kept<MetronIssue>(WEEK), ...kept<MetronIssue>(FIRST)].filter((i) => i.image).map((i) => [i.id + METRON, i.image!])),
  };
}
