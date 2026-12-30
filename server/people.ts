import type { Db } from './db.ts';
import { HttpError } from './errors.ts';
import { fromMetron, METRON } from './metron.ts';
import type { Details } from './source.ts';

const MINUTE = 60_000;
export const WRITER = /^(writer|script|scripter|story|plot|plotter|co-writer)$/i;
/** Who drew the pages. Inks, colours, letters and covers are left out. */
const ARTIST = /^(artist|penciller|penciler|pencils|co-artist|illustrator|painter|breakdowns|layouts)$/i;

/**
 * Who is in what you read, and who made it. No list has that, only each issue's own page, so those of the issues you read
 * are fetched one by one in the background, and kept for good.
 */
export function createPeople(db: Db, { details, metron, pace }: { details: (id: number) => Promise<Details>; metron: boolean; /** Milliseconds between two requests. Metron allows 20 a minute, and you need some too. */ pace: number }) {
  const READ = "SELECT DISTINCT CAST(ref AS INTEGER) AS id FROM reads WHERE kind = 'issue'";
  /** Without a login, what came from Metron can't be asked for. */
  const reachable = metron ? '' : `AND id < ${METRON}`;
  // An issue can be listed before its characters are.
  const missing = `SELECT id FROM (${READ}) LEFT JOIN people ON issue = id WHERE (issue IS NULL OR (id > ${METRON} AND characters = '[]' AND at < ?)) ${reachable}`;
  const stale = () => Date.now() - 30 * 1440 * MINUTE;
  let failed = new Set<number>();

  function note(id: number, d: Details) {
    const with_ = (role: RegExp) => d.credits.filter((c) => c.roles.some((r) => role.test(r))).map((c) => c.name);
    // The Grand Comics Database describes its characters in sentences, under other names than Metron's.
    const characters = fromMetron(id) ? [...new Set(d.characters.split('; ').filter(Boolean))] : [];
    db.prepare('INSERT OR REPLACE INTO people (issue, characters, writers, artists, at) VALUES (?, ?, ?, ?, ?)')
      .run(id, JSON.stringify(characters), JSON.stringify(with_(WRITER)), JSON.stringify(with_(ARTIST)), Date.now());
  }

  /** Fetches one issue. Answers how long to wait for the next one, or null when there is none left. */
  async function step(): Promise<number | null> {
    // Metron's first: the other database allows 30 requests an hour.
    const left = (db.prepare(`${missing} ORDER BY id DESC`).all(stale()) as { id: number }[]).map((r) => r.id);
    const id = left.find((i) => !failed.has(i));
    if (id === undefined) { failed = new Set(); return left.length ? 60 * MINUTE : null; }
    try {
      note(id, await details(id));
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      if (error.status === 404) note(id, { stories: [], synopsis: '', characters: '', pages: null, credits: [], link: '', from: '' });
      else { failed.add(id); return 10 * MINUTE; } // Over a limit, or down.
    }
    return left.length > 1 ? (fromMetron(id) ? pace : Math.max(pace, pace && 3 * MINUTE)) : null;
  }

  function ranked() {
    const top = (what: 'characters' | 'writers' | 'artists') => db.prepare(`SELECT value AS label, COUNT(*) AS n FROM reads JOIN people ON issue = CAST(ref AS INTEGER), json_each(people.${what}) WHERE kind = 'issue' GROUP BY value ORDER BY n DESC, value LIMIT 10`).all();
    const { n: all } = db.prepare(`SELECT COUNT(*) AS n FROM (${READ}) WHERE 1 ${reachable}`).get() as { n: number };
    const { n: known } = db.prepare(`SELECT COUNT(*) AS n FROM (${READ}) JOIN people ON issue = id WHERE 1 ${reachable}`).get() as { n: number };
    return { characters: top('characters'), writers: top('writers'), artists: top('artists'), known, all };
  }
  return { note, step, ranked };
}
