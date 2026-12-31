import { basic, createClient, DAY, MINUTE, query } from './client.ts';
import type { Db } from './db.ts';
import { rank } from './ranking.ts';
import { credits, type Source } from './source.ts';

// The Grand Comics Database, API v2. Schema: https://www.comics.org/api/v2/schema/swagger-ui/
interface Item { id: number; name: string }
export interface GcdSeries {
  id: number; name: string; year_began: number; year_ended: number | null; country: string; language: string; publisher: Item | null;
  publication_type: string | null; publishing_format: string; notes: string; issue_count: number;
}
interface GcdIssue { id: number; series: Item; number: string; title: string; key_date: string; on_sale_date: string; price: string; isbn: string; cover_url: string }
interface GcdStory { type: Item; title: string; script: string[]; pencils: string[]; inks: string[]; colors: string[]; letters: string[]; characters: string; synopsis: string }

/** "2009-04-00" means April 2009. Without a month there is nothing worth showing. */
export const cleanDate = (d: string | null | undefined) => (d && /^\d{4}-(0[1-9]|1[0-2])-\d\d$/.test(d) ? d.replace(/-00$/, '-01') : null);

export interface GcdOptions { username?: string; password?: string; base?: string }

export function createGcd(db: Db, { username, password, base = 'https://www.comics.org/api/v2' }: GcdOptions): Source {
  const account = Boolean(username && password);
  const { get, pages, kept } = createClient(db, {
    name: 'The Grand Comics Database', base, prefix: '', ...(account && { authorization: basic(username!, password!) }),
    limited: (wait) => account ? `The Grand Comics Database's daily limit is used up. Try again in ${wait}.`
      : `The Grand Comics Database allows 30 requests an hour without an account. Try again in ${wait}: what was already found is kept. A free account raises the limit (see the README).`,
  });
  const WEEK = '/issues/?on_sale_iso_week=';
  return {
    async search(search, language, options) {
      // What you type is read a few pages deep. A story's own lookup stops at one, so the hourly limit goes further.
      // Where the limit runs out on the way, what was read is the answer.
      const results = await pages<GcdSeries>(`/series/?${query({ search, ...(language && { language }), page_size: 100 })}`, DAY, options ? 1 : 3, true);
      const { best, more } = rank(search, results);
      const show = (s: GcdSeries) => ({ id: s.id, gcdId: null, name: s.name, year: s.year_began, yearEnd: s.year_ended, publisher: s.publisher?.name ?? null, language: s.language, count: s.issue_count });
      return { best: best.map(show), more: more.map(show) };
    },
    async series(id, fresh) {
      const s = await get<GcdSeries>(`/series/${id}/`, fresh ? 0 : DAY);
      // In order and without variant covers. Cover links are signed and expire, so this is kept for a short time only.
      const issues = await pages<GcdIssue>(`/issues/?${query({ series: id, variant_of: 'false', page_size: 200 })}`, fresh ? 0 : 10 * MINUTE);
      return {
        series: { id, gcdId: null, name: s.name, year: s.year_began, yearEnd: s.year_ended ?? null, publisher: s.publisher?.name ?? null, type: s.publishing_format ?? '', language: s.language, description: s.notes ?? '' },
        issues: issues.map((i) => ({ id: i.id, number: i.number, title: i.title ?? '', coverDate: cleanDate(i.key_date), storeDate: cleanDate(i.on_sale_date), image: i.cover_url || null })),
      };
    },
    /** From the comic stories in the issue. Unknown credits are written "?" there. */
    async details(id) {
      const { stories: all, page_count } = await get<{ stories: GcdStory[]; page_count?: string | null }>(`/issues/${id}/`, 30 * DAY);
      const stories = all.filter((s) => s.type.name === 'comic story');
      const people = credits();
      const add = (names: string[], role: string) => names.forEach((n) => n && !/^(\?|typeset)/i.test(n) && people.add(n, role));
      for (const s of stories) for (const [key, role] of [['script', 'Writer'], ['pencils', 'Pencils'], ['inks', 'Inks'], ['colors', 'Colours'], ['letters', 'Letters']] as const) add(s[key], role);
      for (const s of all) if (s.type.name === 'cover') add(s.pencils, 'Cover');
      return {
        stories: [...new Set(stories.map((s) => s.title).filter(Boolean))], synopsis: stories.map((s) => s.synopsis).filter(Boolean).join('\n\n'),
        characters: [...new Set(stories.map((s) => s.characters).filter(Boolean))].join('; '), pages: Math.round(Number(page_count)) || null, credits: people.list(), link: `https://www.comics.org/issue/${id}/`, from: 'the Grand Comics Database',
      };
    },
    async released(week, follows) {
      // It covers the whole world. Keep what is sold in the US, plus anything you follow. An ISBN means a book, usually a collection.
      const issues = await pages<GcdIssue>(`${WEEK}${week}&${query({ variant_of: 'false', page_size: 200 })}`, 6 * 60 * MINUTE, 3);
      return issues.filter((i) => follows(i.series.id) || (/USD/.test(i.price) && !i.isbn)).map((i) => ({ id: i.id, seriesId: i.series.id, name: i.series.name, number: i.number, image: i.cover_url || null }));
    },
    coversLately: () => new Map(kept<GcdIssue>(WEEK).filter((i) => i.cover_url).map((i) => [i.id, i.cover_url])),
  };
}
