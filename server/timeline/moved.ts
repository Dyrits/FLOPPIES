import { clean } from '../ranges.ts';
import type { State } from '../state.ts';
import { TIMELINE } from '../timeline-data.ts';
import { linkKey } from './order.ts';
import type { Edit, OwnPart, Part } from './types.ts';

/**
 * The numbers your stories list for a series you gave them: in your own entries, in stories you changed, and in stories
 * where you corrected which series was meant.
 */
export function namedByStories(state: State, series: number): Set<string> {
  const numbers: string[] = [];
  const corrected = new Set<string>();
  for (const [key, value] of state.notes()) {
    const kind = key.slice(0, key.indexOf(':'));
    if (kind === 'series' && (JSON.parse(value) as { series?: number }).series === series) corrected.add(key.slice(kind.length + 1));
    if (kind !== 'edit' && kind !== 'was') continue;
    const { issues } = JSON.parse(value) as Edit;
    for (const step of issues?.list ?? []) if (issues!.parts[step.part]?.series === series) numbers.push(step.number);
  }
  // A correction holds for the parts of that name that have no series of their own.
  if (corrected.size) for (const e of Object.values(TIMELINE).flatMap((t) => t.entries)) {
    const changed = state.note(`edit:${e.id}`);
    const issues = changed === null ? undefined : (JSON.parse(changed) as Edit).issues;
    const parts: Part[] = issues?.parts ?? e.parts.map(([name, year]) => ({ name: String(name), year: year as number | null, series: null }));
    const list = issues?.list ?? e.runs.flatMap(([part, run]) => String(run).split(' ').map((number) => ({ part: Number(part), number })));
    for (const step of list) {
      const p = parts[step.part];
      if (p && !p.series && corrected.has(linkKey(e, p))) numbers.push(step.number);
    }
  }
  for (const row of state.db.prepare('SELECT parts FROM timeline_added').all()) {
    for (const part of JSON.parse(String(row.parts)) as OwnPart[]) if (part[2] === series) numbers.push(...part[3].split(' '));
  }
  return new Set(numbers.map(clean));
}
