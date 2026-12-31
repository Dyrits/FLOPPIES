import type { Stats } from './contract.ts';
import { type createPeople, rank } from './people.ts';
import type { State } from './state.ts';

/** Looking back over the whole log. */
export function createOverview(state: State, people: ReturnType<typeof createPeople>) {
  function stats(): Stats {
    const [reads, owners, series] = [state.reads(), state.ownersOfReads(), state.series()];
    const known = [...reads].flatMap(([issue, all]) => { const s = series.get(owners.get(issue) ?? 0); return s ? [{ s, n: all.length }] : []; });
    // By series, not by what it is called: two can share a name and a year.
    const bySeries = new Map<number, { label: string; n: number; id: number }>();
    for (const { s, n } of known) if (s.year) bySeries.set(s.id, { label: `${s.name} (${s.year})`, id: s.id, n: (bySeries.get(s.id)?.n ?? 0) + n });
    return {
      issues: known.reduce((sum, { n }) => sum + n, 0), series: [...bySeries.values()].sort((a, b) => b.n - a.n || (a.label < b.label ? -1 : 1)).slice(0, 8),
      publishers: rank(known.flatMap(({ s, n }) => (s.publisher ? [[s.publisher, n] as const] : [])), 8), ...people.ranked(),
    };
  }
  return { stats };
}
