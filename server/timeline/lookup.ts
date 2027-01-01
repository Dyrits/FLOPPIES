import { DAY, MINUTE } from '../client.ts';
import type { createComics } from '../comics.ts';
import { HttpError } from '../errors.ts';
import type { Retries } from '../retries.ts';
import type { State } from '../state.ts';
import { lately, type Matcher } from './match.ts';
import { type Order, seriesKey } from './order.ts';
import type { Link, Wish } from './types.ts';
import type { Wishes } from './wishes.ts';

/** Looking up the series behind a story, and your corrections of what was found. */
export function createLookup(state: State, comics: ReturnType<typeof createComics>, { entry }: Order, { look }: Matcher, { begin }: Wishes, retries: Retries) {
  const { note, setNote } = state;
  /** What the last failed lookup said, to say it again without asking anyone. */
  const said = new Map<string, HttpError>();
  /** Finds the series behind one part and copies its issues, so they can be ticked. Tries a few series of that name until every number is there. */
  async function match(id: string, index: number, again: boolean) {
    const e = entry(id);
    const p = e.parts[index];
    if (!p) throw new HttpError(404, 'That is not in the timeline.');
    const missing = () => look().items(e).list.filter((i) => i.part === index && !i.issue && i.out).length;
    const key = seriesKey(e, p);
    const link = note<Link>(key);
    if (!missing() || (lately(link) && !again)) return { missing: missing() };
    // It fails the same way for a while, however often the story is opened.
    const held = `lookup:${key}`;
    if (!again && retries.at(held) > Date.now()) throw said.get(key) ?? new HttpError(503, 'This could not be looked up just now. Try again in a few minutes.');
    const chosen = p.series ?? link?.series;
    const [from, to] = e.years as [number, number];
    let tried = Date.now();
    const seen = new Set<number>();
    const fetch = async (list: { id: number }[]) => {
      for (const s of list) if (missing() && !seen.has(s.id)) { seen.add(s.id); await comics.getSeries(s.id, Boolean(look().byId.get(s.id))); }
    };
    const lost = () => look().items(e).list.find((i) => i.part === index && !i.issue && i.out)!.number;
    const search = async () => {
      // Without a Metron login, the copy a series moved from is the one that can still be fetched.
      if (chosen) await comics.getSeries((comics.second && note<number>(`moved:${chosen}`)) || chosen, true);
      else {
        // A renumbered series goes on under another year, so a year is where to begin, not the only place to look.
        for (const begun of p.year ? [p.year, undefined] : [undefined]) if (missing()) await fetch(await comics.named(p.name, p.year, from, to, begun));
        if (missing()) await fetch(await comics.annuals(p.name, lost()));
        if (missing() && comics.second) try {
          await fetch(await comics.annuals(p.name, lost(), comics.second));
          if (missing()) await fetch(await comics.named(p.name, p.year, from, to, undefined, comics.second));
        } catch (error) {
          if (!(error instanceof HttpError)) throw error;
          tried += 60 * MINUTE - DAY; // Its hourly limit is used up, or it is down: again in an hour.
        }
      }
    };
    try {
      await search();
    } catch (error) {
      retries.hold(held, 5 * MINUTE);
      if (error instanceof HttpError) said.set(key, error);
      throw error;
    }
    retries.clear(held);
    // Read again: you may have corrected it while this was looking.
    setNote(key, { series: note<Link>(key)?.series ?? null, tried } satisfies Link);
    // Started before its series was known.
    if (note<Wish>(`reading:${id}`)?.on) begin(look().items(entry(id)).list);
    return { missing: missing() };
  }
  /** Your correction of a match, or null to go back to the automatic one. */
  async function correct(id: string, index: number, series: number | null) {
    const e = entry(id);
    const p = e.parts[index];
    if (!p || p.series) throw new HttpError(400, 'That can’t be changed here.');
    if (series) await comics.getSeries(series);
    retries.clear(`lookup:${seriesKey(e, p)}`);
    setNote(seriesKey(e, p), series ? { series, tried: Date.now() } satisfies Link : null);
  }
  return { match, correct };
}
