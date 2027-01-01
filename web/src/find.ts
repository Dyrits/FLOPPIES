/** Finding stories in a timeline: by title, series, writer, year, universe or issue number. */
export interface Findable { lane: string; also: string[]; section: number; title: string; by: string; about: string; how: string; year: number | null; issues: string[] }
interface Around { lanes: { key: string; name: string }[]; sections: { title: string }[] }

/** Without accents or capitals, for comparing what you typed. */
export const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const norm = (t: string) => t.normalize('NFD').replace(/[̀-ͯ’‘'.]/g, '').toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim();
/** Every word with a space before it, so that a search finds the start of words. "spiderman" finds "Spider-Man" too. */
const words = (t: string) => ` ${norm(t)} ${norm(t.replace(/[-–]/g, ''))}`;
const YEAR = /^(19[89]|20[0-4])\d$/;
const SMALL = /^(by|the|and|a|of|in)$/;

/** "Avengers (2013) by Jonathan Hickman #1–17 (2012–13)": what comes before the issues, the credited writers, the issues, and when they came out. */
export function line(text: string) {
  const at = text.lastIndexOf(' #');
  const head = at < 0 ? text : text.slice(0, at);
  const byAt = head.lastIndexOf(' by ');
  const [, numbers = '', from, to] = /^([^(]*)(?:\((?:[a-z]+ )*(\d{4})(?:–(\d{2,4}))?\))?/.exec(at < 0 ? '' : text.slice(at + 2)) ?? [];
  const ranges = [...numbers.matchAll(/(\d+)(?:\.\w+)?(?:–(\d+))?/g)].map((m) => [Number(m[1]), Number(m[2] ?? m[1])] as const);
  return { name: head, by: byAt < 0 ? '' : head.slice(byAt + 4), ranges, years: from ? [Number(from), Number(to ? from.slice(0, 4 - to.length) + to : from)] as const : null };
}
const creditedTo = (names: string, q: string) => names.split(/, | and /).some((n) => plain(n) === q || plain(n).endsWith(` ${q}`));
/** Whether a story credits a writer matching `query` (full name or surname). */
export function matchesCreator(entry: Pick<Findable, 'by' | 'issues'>, query: string): boolean {
  const q = plain(query);
  if (!q) return false;
  return creditedTo(entry.by.replace(/^By | and others$/g, ''), q) || entry.issues.some((l) => creditedTo(line(l).by, q));
}
const inside = (list: (readonly [number, number])[], n: number) => list.some(([a, b]) => n >= a && n <= b);

/** Says how well each story fits: 2 for a match, 1 when only its description has the words, 0 for neither. */
export function finder(entries: Findable[], { lanes, sections }: Around): (query: string) => number[] {
  const name = (key: string) => lanes.find((l) => l.key === key)?.name ?? '';
  const index = entries.map((e) => {
    const lines = e.issues.map(line);
    return {
      main: words([e.title, e.by, ...lines.map((l) => l.name), ...[e.lane, ...e.also].map(name)].join(' | ')), note: words(`${e.about} ${e.how}`), section: norm(sections[e.section]?.title ?? ''),
      ranges: lines.flatMap((l) => l.ranges), years: [...lines.flatMap((l) => (l.years ? [l.years] : [])), ...(e.year ? [[e.year, e.year] as const] : [])],
    };
  });
  return (query) => {
    const all = query.split(/\s+/).map(norm).filter(Boolean);
    const some = all.filter((w) => !SMALL.test(w));
    const wanted = some.length ? some : all;
    return index.map((e) => {
      if (e.section && e.section === norm(query)) return 2;
      let best = 2;
      for (const w of wanted) {
        const n = Number(w.replace('#', ''));
        // A low number alone says little, but "x-men 5" asks for an issue.
        const issue = Number.isInteger(n) && (w[0] === '#' || n >= 100 || wanted.length > 1) && inside(e.ranges, n);
        if (w[0] === '#' ? w === '#' || issue : e.main.includes(` ${w}`) || issue || (YEAR.test(w) && inside(e.years, n))) continue;
        if (w[0] !== '#' && e.note.includes(` ${w}`)) best = 1; else return 0;
      }
      return best;
    });
  };
}
