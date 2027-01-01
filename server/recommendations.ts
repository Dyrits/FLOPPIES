import type { createComics } from './comics.ts';
import { HttpError } from './errors.ts';
import { plain } from './ranking.ts';
import type { ShelfSeries } from './contract.ts';
import { type Pick, RECOMMENDATIONS } from './recommendations-data.ts';
import type { State } from './state.ts';
import { createNotes } from './timeline/notes.ts';

let byId: Map<string, { pick: Pick; publisher: string }> | undefined;
/** A recommended series by its id. */
export const pickOf = (id: string) => (byId ??= new Map(RECOMMENDATIONS.flatMap((g) => g.series.map((pick) => [pick[0], { pick, publisher: g.publisher }] as const)))).get(id);

/** The series recommended to you are part of the screen. What is stored is which of them you took off the list, and which series of the comics database each one turned out to be. */
export function createRecommendations(state: State, comics: globalThis.Pick<ReturnType<typeof createComics>, 'named'>, shelf: () => ShelfSeries[]) {
  const { note, setNote, noted } = createNotes(state);
  /** The word the publisher's name is sure to hold. */
  const house = (publisher: string) => plain(publisher.split('-')[0]!);
  const from = (publisher: string | null, listed: string) => plain(publisher ?? '').includes(house(listed));
  const bare = (title: string) => title.replace(/ \(\d{4}\)$/, '');
  /** The copy to open: the one a series moved to, once that is stored. */
  const now = (series: number) => { const moved = note<number>(`moved:${series}`); return moved && state.series().has(moved) ? moved : series; };

  /** Which recommended series you have finished, and which you dropped, going by your library. Finished as a wrapped series is: nothing left waiting. */
  function standing() {
    const mine = shelf();
    const byId = new Map(mine.map((s) => [s.id, s]));
    const byName = Map.groupBy(mine, (s) => plain(s.name));
    const opened = noted<number>('recommended');
    const read: string[] = [], dropped: string[] = [];
    for (const g of mine.length ? RECOMMENDATIONS : []) for (const [id, title, year] of g.series) {
      // The one you opened from here, or else one of the same name, year and publisher.
      const s = byId.get(now(opened.get(id) ?? 0)) ?? byName.get(plain(bare(title)))?.find((x) => x.year !== null && Math.abs(x.year - year) <= 1 && from(x.publisher, g.publisher));
      if (!s) continue;
      if (s.hold === 'dropped') dropped.push(id);
      else if (s.hold === 'wrapped' || (!s.hold && s.done > 0 && s.done + s.skipped >= s.total)) read.push(id);
    }
    return { read, dropped };
  }

  return {
    standing,
    removed: () => [...noted('unrecommended').keys()],
    remove(id: unknown, removed: unknown) {
      if (typeof id !== 'string' || id.length > 200 || !/^[a-z0-9-]+\/\S+$/.test(id) || typeof removed !== 'boolean') throw new HttpError(400, 'Say which series.');
      setNote(`unrecommended:${id}`, removed ? 1 : null);
    },
    /** The comics database's number for a recommended series. Null where it can't be told for sure: a wrong series is worse than a search. */
    async series(id: string): Promise<{ series: number | null; title: string }> {
      const found = pickOf(id);
      if (!found) throw new HttpError(404, 'That series isn’t recommended.');
      const [, listed, year] = found.pick;
      const title = bare(listed);
      const known = note<number>(`recommended:${id}`);
      if (known) return { series: now(known), title };
      const fits = async (begun?: number) => (await comics.named(title, year, year, year, begun)).filter((s) => plain(s.name) === plain(title) && Math.abs(s.year - year) <= 1);
      try {
        let matches = await fits(year);
        if (!matches.length) matches = await fits();
        // Of several by that name, the one from the same publisher.
        const same = (s: (typeof matches)[number]) => Number(from(s.publisher, found.publisher));
        const best = matches.sort((a, b) => same(b) - same(a) || Math.abs(a.year - year) - Math.abs(b.year - year) || b.count - a.count)[0];
        if (best) setNote(`recommended:${id}`, best.id);
        return { series: best?.id ?? null, title };
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        return { series: null, title }; // The database is down or its limit is used up: the search says so.
      }
    },
  };
}
