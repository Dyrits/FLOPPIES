import type { Stats } from './contract.ts';
import { type createPeople, rank } from './people.ts';
import type { State } from './state.ts';

/** Looking back over the whole log. */
export function createOverview(state: State, people: ReturnType<typeof createPeople>) {
  function stats(): Stats {
    const [reads, owners, series] = [state.reads(), state.ownersOfReads(), state.series()];
    const known = [...reads].flatMap(([issue, all]) => { const s = series.get(owners.get(issue) ?? 0); return s ? [{ s, n: all.length }] : []; });
    const ids = new Map(known.map(({ s }) => [`${s.name} (${s.year})`, s.id]));
    return {
      issues: known.reduce((sum, { n }) => sum + n, 0), series: rank(known.flatMap(({ s, n }) => (s.year ? [[`${s.name} (${s.year})`, n] as const] : [])), 8).map((b) => ({ ...b, id: ids.get(b.label) })),
      publishers: rank(known.flatMap(({ s, n }) => (s.publisher ? [[s.publisher, n] as const] : [])), 8), ...people.ranked(),
    };
  }
  return { stats };
}
