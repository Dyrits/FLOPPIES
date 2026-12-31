import type { State } from '../state.ts';
import type { Matcher } from './match.ts';
import type { Notes } from './notes.ts';
import type { Order } from './order.ts';
import type { Link, Wish } from './types.ts';
import type { Wishes } from './wishes.ts';

/** Changes to a stored log that each happen once, in this order. */
export function migrate(state: State, { shipped, everyStory }: Order, { look }: Matcher, { note, setNote, noted }: Notes, { begin, started }: Wishes) {
  const { db } = state;
  // Once: stories were started here without their series, and a series could be paused before it was begun.
  if (!note('synced')) db.transaction(() => {
    for (const s of state.series().values()) if (s.hold === 'paused' && !started(s)) db.prepare('UPDATE series SET hold = NULL WHERE id = ?').run(s.id);
    for (const e of everyStory()) if (note<Wish>(`reading:${e.id}`)?.on) begin(look().items(e).list);
    setNote('synced', 1);
  });

  // Once: what was not found before the search knew other spellings is looked for again.
  if (note<number>('synced') === 1) db.transaction(() => {
    for (const [key, link] of noted<Link>('series')) if (!link.series) setNote(`series:${key}`, null);
    setNote('synced', 2);
  });

  // Once: long stories were cut into their named parts, which are left out if the whole was.
  if (note<number>('synced') === 2) db.transaction(() => {
    for (const entries of Object.values(shipped)) for (const e of entries) if (e.of && note(`passed:${e.of}`)) setNote(`passed:${e.id}`, 1);
    setNote('synced', 3);
  });

  // Once: what Metron doesn't have is now looked for in the Grand Comics Database, and annuals under their other names.
  if (note<number>('synced')! < 5) db.transaction(() => {
    for (const [key, link] of noted<Link>('series')) if (!link.series) setNote(`series:${key}`, null);
    setNote('synced', 5);
  });
}
