import { RUNS } from './runs.ts';

/** A story as the ranking needs it. `waits` is an issue neither read nor passed over. */
export interface Ranking { id: string; publisher: 'marvel' | 'dc'; title: string; by: string; passed: boolean; issues: { issue: number | null; read: number; out: boolean; waits: boolean; hasCover: boolean }[] }
/** Something to rank: a run, a story on its own, or a series that is in no timeline. */
export interface Item { id: string; title: string; by: string; publisher: string; cover: number | null; stories: number; done: number; read: number; total: number; finished: boolean; last: number }
type Kept = Item & { members: Ranking[]; issues: Set<number> };

const GROUP = new Map<string, { id: string; title: string; by: string }>(Object.entries(RUNS).flatMap(([publisher, runs]) => runs.flatMap(([title, by, ids]) => {
  const run = { id: `${publisher}-${ids.split(' ')[0]}`, title, by };
  return ids.split(' ').map((id) => [`${publisher}-${id}`, run] as const);
})));

/** Puts everything together. `order` holds the ids from best to worst, `loose` the series that are in no story. */
export function ranking(stories: Ranking[], loose: Item[], order: string[]) {
  const all = new Map<string, Kept>();
  for (const [id, members] of Map.groupBy(stories, (s) => GROUP.get(s.id)?.id ?? s.id)) {
    const run = GROUP.get(id);
    // A story you skipped, or that isn't out, doesn't hold back the rest.
    const issues = members.flatMap((m) => m.issues), read = issues.filter((i) => i.read);
    const open = members.filter((m) => !m.passed && m.issues.some((i) => i.out));
    const done = members.filter((m) => m.issues.some((i) => i.read) && !m.issues.some((i) => i.out && i.waits));
    all.set(id, {
      id, title: run?.title ?? members[0]!.title, by: run?.by ?? members[0]!.by.split(', ')[0]!, publisher: members[0]!.publisher === 'dc' ? 'DC' : 'Marvel', members,
      cover: issues.find((i) => i.issue && i.hasCover)?.issue ?? null, stories: open.length, done: done.length, read: read.length, total: open.reduce((n, m) => n + m.issues.filter((i) => i.out).length, 0),
      finished: read.length > 0 && open.every((m) => !m.issues.some((i) => i.out && i.waits)), last: Math.max(0, ...read.map((i) => i.read)), issues: new Set(issues.flatMap((i) => i.issue ?? [])),
    });
  }
  for (const item of loose) all.set(item.id, { ...item, members: [], issues: new Set() });
  // A run is kept under its first story, but an older ranking can hold another one of it.
  const place = (id: string) => GROUP.get(id)?.id ?? id;
  const ids = [...new Set(order.map(place))].filter((id) => all.has(id));
  const plain = ({ members: _, issues: __, ...item }: Kept): Item => item;
  const ranked = ids.map((id) => plain(all.get(id)!));
  const left = [...all.values()].filter((i) => i.read && !ids.includes(i.id));
  return {
    ranked, waiting: left.map(plain).sort((a, b) => Number(b.finished) - Number(a.finished) || b.last - a.last), has: (id: string) => all.has(id), place,
    /** What was just finished by reading these, if it isn't ranked yet. */
    offer: (read: number[], series: number[] = []) => { const hit = left.find((i) => i.finished && (read.some((r) => i.issues.has(r)) || series.some((s) => i.id === `series-${s}`))); return hit ? plain(hit) : null; },
    /** What a story says about it: its place, or an offer to rank it, made by the last story of a run only. */
    about(story: string) {
      const run = all.get(place(story));
      if (!run) return null;
      const at = ids.indexOf(run.id);
      const name = { id: run.id, title: run.title, by: run.by, run: run.members.length > 1 };
      if (at >= 0) return { ...name, at: at + 1, of: ids.length };
      const last = run.members.findLast((m) => !m.passed && m.issues.some((i) => i.read));
      return run.finished && last?.id === story ? { ...name, at: null, of: ids.length } : null;
    },
  };
}
/** The order with one more in it, right after another, or first. */
export const placed = (order: string[], id: string, after: string | null) => {
  const rest = order.filter((o) => o !== id);
  rest.splice(after === null ? 0 : rest.indexOf(after) + 1, 0, id);
  return rest;
};
