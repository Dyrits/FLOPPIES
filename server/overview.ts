import type { Stats } from './contract.ts';
import { type createPeople, rank } from './people.ts';
import type { State } from './state.ts';
import type { createTimeline } from './timeline.ts';

/** SELECT list for an issue. `reads` counts its readings. */
const ISSUE_COLUMNS = `i.id, i.series_id AS seriesId, i.number, i.title, i.cover_date AS coverDate, i.store_date AS storeDate, i.skipped, i.image IS NOT NULL AS hasCover,
  (SELECT COUNT(*) FROM reads r WHERE r.kind = 'issue' AND r.ref = CAST(i.id AS TEXT)) AS reads`;

/** Looking back over the whole log: the statistics, and the copy you can take with you. */
export function createOverview(state: State, people: ReturnType<typeof createPeople>, timeline: ReturnType<typeof createTimeline>) {
  const { db } = state;
  function stats(): Stats {
    const [reads, owners, series] = [state.reads(), state.ownersOfReads(), state.series()];
    const known = [...reads].flatMap(([issue, all]) => { const s = series.get(owners.get(issue) ?? 0); return s ? [{ s, n: all.length }] : []; });
    const ids = new Map(known.map(({ s }) => [`${s.name} (${s.year})`, s.id]));
    return {
      issues: known.reduce((sum, { n }) => sum + n, 0), series: rank(known.flatMap(({ s, n }) => (s.year ? [[`${s.name} (${s.year})`, n] as const] : [])), 8).map((b) => ({ ...b, id: ids.get(b.label) })),
      publishers: rank(known.flatMap(({ s, n }) => (s.publisher ? [[s.publisher, n] as const] : [])), 8), ...people.ranked(),
    };
  }
  const everything = () => ({
    series: db.prepare('SELECT id, name, year, publisher, hold FROM series WHERE in_library = 1').all(),
    issues: db.prepare(`SELECT ${ISSUE_COLUMNS}, s.name AS series, s.year FROM issues i JOIN series s ON s.id = i.series_id WHERE s.in_library = 1 ORDER BY s.name, i.sort`).all(),
    reads: db.prepare('SELECT kind, ref, date FROM reads').all(),
    timeline: timeline.exported(),
  });
  return { stats, everything };
}
