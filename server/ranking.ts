import type { GcdSeries } from './gcd.ts';

type Entry = Pick<GcdSeries, 'name' | 'year_began' | 'country' | 'language' | 'publication_type' | 'publishing_format' | 'issue_count'> & { publisher: { name: string } | null };

/**
 * Omnibuses, trades and other collections, judged from how the Grand Comics Database describes them. Floppies leaves them
 * out: what counts is the issue. Outside English, only what is plainly a collection is, since many originals are books there.
 */
export function isCollection(s: Pick<Entry, 'language' | 'publication_type' | 'publishing_format'>) {
  if (/collect|reprint/i.test(s.publishing_format)) return true;
  return s.language === 'en' && s.publication_type === 'book' && !/graphic novel|limited|one-shot|ongoing|original/i.test(s.publishing_format);
}

/** Extra copies of an issue that exists elsewhere: facsimiles, shop exclusives, giveaways. */
const COPY = /facsimile|reprint|\bedition\b|\bexclusive\b|must haves|milestones|director['’]s cut|\bMGC\b|\bmini[- ]comic|free comic book day|comic ?fest|\[/i;
/** Publishers that sell American comics again in English. */
const RESELLER = /\bpanini\b|gotham entertainment/i;

export const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\bthe\b/g, ' ').replace(/\s+/g, ' ').trim().replace(/^(an?|les?|la|l|une?) (?=.)/, '');
const single = (s: Entry) => /one-shot/i.test(s.publishing_format) || (s.issue_count <= 1 && !/^single issue$/i.test(s.publishing_format)); // Metron calls any ordinary series "Single Issue"

/**
 * `best` holds every series with the title that was searched for, oldest first: "ultimate spider" gives the Ultimate
 * Spider-Man series of 2000, 2009 and 2024. `more` holds the rest: annuals, spin-offs and one-shots, longest first.
 */
export function rank<T extends Entry>(query: string, found: T[]): { best: T[]; more: T[] } {
  const american = new Set(found.filter((s) => s.country === 'us').map((s) => plain(s.name)));
  const kept = found.filter((s) => !isCollection(s) && !/giveaway/i.test(s.publishing_format) && !(s.issue_count <= 2 && COPY.test(s.name))
    && !(s.language === 'en' && RESELLER.test(s.publisher?.name ?? ''))
    // The same title in another country is the American series again.
    && (s.country === 'us' || !american.has(plain(s.name))));

  const q = plain(query);
  const long = kept.filter((s) => !single(s));
  const longest = (list: T[]) => [...list].sort((a, b) => b.issue_count - a.issue_count);
  const exact = (s: T) => plain(s.name) === q;
  const starts = (s: T) => plain(s.name).startsWith(q);
  // A one-shot gives the title only when no real series has it.
  const title = q && (long.find(exact) ?? kept.find(exact) ?? longest(long.filter(starts))[0] ?? kept.find(starts));
  const same = title ? kept.filter((s) => plain(s.name) === plain(title.name)) : [];
  const best = (same.some((s) => !single(s)) ? same.filter((s) => !single(s)) : same).sort((a, b) => a.year_began - b.year_began);
  return { best, more: longest(kept.filter((s) => !best.includes(s))) };
}

/** Titles under which the annuals of a series were also filed. New X-Men was called X-Men in the small print. */
const ALSO: Record<string, string[]> = { 'new x men': ['X-Men'] };
/**
 * The annual of one year, which every source files its own way: "Annual #2001", "2001 Annual #1", "Annual 2001", or just
 * the title and the year. Null when `name` and `number` don't say which year.
 */
export function annual(name: string, number: string) {
  const words = plain(name);
  if (!/\bannual\b/.test(words)) return null;
  const year = Number(/\b((?:19|20)\d\d) annual\b|\bannual ((?:19|20)\d\d)\b/.exec(words)?.slice(1).find(Boolean) ?? /^(?:19|20)\d\d$/.exec(number.trim())?.[0]);
  if (!year) return null;
  const bare = (t: string) => t.replace(new RegExp(`\\b(annual|${year})\\b`, 'g'), ' ').replace(/\s+/g, ' ').trim();
  // As written, because one source only finds "X-Men" with its hyphen.
  const titles = [name.replace(/[’‘]/g, "'").replace(new RegExp(`\\s*\\b(annual|${year})\\b`, 'gi'), '').trim(), ...(ALSO[bare(words)] ?? [])];
  const bases = titles.map(plain);
  return {
    year,
    searches: titles.flatMap((t) => [`${t} Annual`, `${t} ${year}`]),
    /** Whether a series can hold it. `dated` tells that its name or its first year is the right one, so that its #1 is the annual. */
    fits(series: { name: string; year: number | null }) {
      const t = plain(series.name);
      const named = new RegExp(`\\b${year}\\b`).test(t);
      return (named || /\bannual\b/.test(t)) && bases.includes(bare(t)) ? { dated: named || series.year === year } : null;
    },
  };
}
