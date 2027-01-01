import { DAY, MINUTE } from './client.ts';
import type { Known } from './contract.ts';
import { HttpError } from './errors.ts';
import { fromMetron } from './metron.ts';
import type { Retries } from './retries.ts';
import type { Details } from './source.ts';
import type { State } from './state.ts';

export const WRITER = /^(writer|script|scripter|story|plot|plotter|co-writer)$/i;
/** Who drew the pages. Inks, colours, letters and covers are left out. */
const ARTIST = /^(artist|penciller|penciler|pencils|co-artist|illustrator|painter|breakdowns|layouts)$/i;

/** The names that add up to the most. */
export function rank(counts: (readonly [string, number])[], limit: number) {
  const sums = new Map<string, number>();
  for (const [name, n] of counts) sums.set(name, (sums.get(name) ?? 0) + n);
  return [...sums].map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n || (a.label < b.label ? -1 : 1)).slice(0, limit);
}

/**
 * Who is in what you read, and who made it. No list has that, only each issue's own page, so those of the issues you read
 * are fetched one by one in the background, and kept for good.
 */
export function createPeople(state: State, { details, metron, pace, retries }: { details: (id: number) => Promise<Details>; metron: boolean; /** Milliseconds between two requests. Metron allows 20 a minute, and you need some too. */ pace: number; retries: Retries }) {
  /** Without a login, what came from Metron can't be asked for. */
  const reachable = (id: number) => metron || !fromMetron(id);
  const read = () => [...state.reads().keys()].filter(reachable);
  // An issue can be listed before its characters are.
  const missing = () => { const known = state.people(); return read().filter((id) => { const p = known.get(id); return !p || (fromMetron(id) && !p.characters.length && p.at < stale()); }); };
  const stale = () => Date.now() - 30 * DAY;
  const held = (id: number) => `issue:${id}`;

  function record(id: number, d: Details) {
    const byRole = (role: RegExp) => d.credits.filter((c) => c.roles.some((r) => role.test(r))).map((c) => c.name);
    // The Grand Comics Database describes its characters in sentences, under other names than Metron's.
    const characters = fromMetron(id) ? [...new Set(d.characters.split('; ').filter(Boolean))] : [];
    state.db.prepare('INSERT OR REPLACE INTO people (issue, characters, writers, artists, at) VALUES (?, ?, ?, ?, ?)')
      .run(id, JSON.stringify(characters), JSON.stringify(byRole(WRITER)), JSON.stringify(byRole(ARTIST)), Date.now());
  }

  /** Fetches one issue. Answers how long to wait for the next one, or null when there is none left. */
  async function step(): Promise<number | null> {
    const pause = retries.at('people') - Date.now();
    if (pause > 0) return pause;
    // Metron's first: the other database allows 30 requests an hour.
    const left = missing().sort((a, b) => b - a);
    const id = left.find((i) => retries.at(held(i)) <= Date.now());
    if (id === undefined) return left.length ? Math.max(MINUTE, Math.min(...left.map((i) => retries.at(held(i)))) - Date.now()) : null;
    try {
      record(id, await details(id));
      retries.clear(held(id));
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) record(id, { stories: [], synopsis: '', characters: '', pages: null, credits: [], link: '', from: '' });
      else {
        // Over a limit, down, or an answer that can't be read.
        if (!(error instanceof HttpError)) console.error(error);
        retries.hold(held(id), 60 * MINUTE);
        retries.hold('people', 10 * MINUTE);
        return 10 * MINUTE;
      }
    }
    return left.length > 1 ? (fromMetron(id) ? pace : Math.max(pace, pace && 3 * MINUTE)) : null;
  }

  function ranked() {
    const [reads, people] = [state.reads(), state.people()];
    const top = (what: 'characters' | 'writers' | 'artists') => rank([...reads].flatMap(([issue, all]) => (people.get(issue)?.[what] ?? []).map((name) => [name, all.length] as const)), 10);
    const all = read();
    return { characters: top('characters'), writers: top('writers'), artists: top('artists'), known: all.filter((id) => people.has(id)).length, all: all.length, quick: all.every((id) => people.has(id) || fromMetron(id)) };
  }
  /** What you read by someone, or with a character in it. "Bendis" finds Brian Michael Bendis, but a character needs the whole name. */
  function named(query: string): Known[] {
    const simple = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const q = simple(query);
    if (!q) return [];
    const [reads, owners, series] = [state.reads(), state.ownersOfReads(), state.series()];
    const found = new Map<string, { name: string; role: Known['role']; n: number; series: Map<number, { issue: number; n: number }> }>();
    for (const [issue, p] of state.people()) {
      const owner = owners.get(issue);
      if (!reads.has(issue) || !owner || !series.has(owner)) continue;
      for (const role of ['writers', 'artists', 'characters'] as const) for (const name of p[role]) {
        const it = simple(name);
        if (it !== q && (role === 'characters' || !it.endsWith(` ${q}`))) continue;
        const key = `${role} ${name}`;
        if (!found.has(key)) found.set(key, { name, role, n: 0, series: new Map() });
        const f = found.get(key)!, s = f.series.get(owner);
        f.n++;
        f.series.set(owner, { issue: Math.min(issue, s?.issue ?? issue), n: (s?.n ?? 0) + 1 });
      }
    }
    return [...found.values()].sort((a, b) => b.n - a.n).slice(0, 6).map((f) => ({
      name: f.name, role: f.role, series: [...f.series].map(([id, s]) => ({ id, name: series.get(id)!.name, year: series.get(id)!.year, ...s })).sort((a, b) => b.n - a.n || (a.year ?? 0) - (b.year ?? 0)),
    }));
  }
  return { record, step, ranked, named };
}
