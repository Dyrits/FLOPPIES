
/** What Floppies knows about comics, whichever database it comes from. */
export interface SourceSeries { id: number; name: string; year: number; yearEnd: number | null; publisher: string | null; type: string; language: string; description: string; /** The same series in the Grand Comics Database. */ gcdId: number | null }
export interface SourceIssue { id: number; number: string; title: string; coverDate: string | null; storeDate: string | null; image: string | null }
export interface Found { id: number; gcdId: number | null; name: string; year: number; yearEnd: number | null; publisher: string | null; language: string; count: number }
export interface Released { id: number; seriesId: number; name: string; number: string; image: string | null }
export interface Details { stories: string[]; synopsis: string; characters: string; /** As counted there, usually with the ads. */ pages: number | null; credits: { name: string; roles: string[] }[]; link: string; from: string }

export interface Source {
  /** `best` holds the series that were meant, `more` the related ones. */
  search(name: string, language: string, options?: { /** Only series that began that year. */ year?: number; /** Look further than a person would wait for. */ far?: boolean }): Promise<{ best: Found[]; more: Found[] }>;
  /** With `fresh`, nothing comes from the cache. */
  series(id: number, fresh: boolean): Promise<{ series: SourceSeries; issues: SourceIssue[] }>;
  details(id: number): Promise<Details>;
  /** Issues out in an ISO week such as 2026-W51, books left out. `follows` tells which series to keep whatever they are. */
  released(week: string, follows: (seriesId: number) => boolean): Promise<Released[]>;
  /** This database's number for a series of the Grand Comics Database, if it has it. */
  twin?(gcdId: number): Promise<number | null>;
  /** The first issue of every series whose title matches, for its cover. */
  firstCovers?(name: string): Promise<{ series: number; issue: number; image: string }[]>;
  /** Covers of new and first issues already fetched. */
  coversLately(): Map<number, string>;
}

/** Groups credits by person, in the order they come. */
export function credits() {
  const people = new Map<string, Set<string>>();
  return {
    add: (name: string, role: string) => void people.set(name, (people.get(name) ?? new Set()).add(role)),
    list: () => [...people].map(([name, roles]) => ({ name, roles: [...roles] })),
  };
}
