import type { State } from '../state.ts';
import { type Matcher, waiting } from './match.ts';
import type { Notes } from './notes.ts';
import type { Order } from './order.ts';
import type { Edit, Entry, Link, Wish } from './types.ts';
import type { Wishes } from './wishes.ts';

/** Long stories that were cut in two or three, each with the pieces that came out of it. The first piece kept its id. */
const CUT: Record<string, string[]> = {
  'marvel-av1': ['marvel-av1w'], 'marvel-av2': ['marvel-av2i'], 'marvel-bnd': ['marvel-bndp'], 'marvel-bnde': ['marvel-bnde2'], 'marvel-loki': ['marvel-lokit'],
  'marvel-black-panther-1998': ['marvel-black-panther-1998-2'], 'marvel-xf6': ['marvel-xf6b'], 'marvel-bw14': ['marvel-bw14b'],
  'dc-jsa1999-59': ['dc-jsa1999-68', 'dc-jsa1999-76'], 'dc-i-vampire-2011': ['dc-i-vampire-2011-2'], 'dc-nightwing2016-1': ['dc-nightwing2016-1b'],
};

/** Changes to a stored log that each happen once, in this order. */
export function migrate(state: State, { shipped, everyStory }: Order, { look }: Matcher, { note, setNote, noted }: Notes, { begin }: Wishes) {
  const { db } = state;
  // Once: stories were started here without their series, and a series could be paused before it was begun.
  if (!note('synced')) db.transaction(() => {
    for (const s of state.series().values()) if (s.hold === 'paused' && !state.started(s.id)) db.prepare('UPDATE series SET hold = NULL WHERE id = ?').run(s.id);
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

  // Once: what you decided about a story that was then cut in pieces holds for all of it.
  if (note<number>('synced') === 5) db.transaction(() => {
    for (const [id, pieces] of Object.entries(CUT)) {
      const all = Object.values(shipped).flat();
      const [first, ...rest] = [id, ...pieces].map((k) => all.find((e) => e.id === k)!) as [Entry, ...Entry[]];
      const edit = note<Edit>(`edit:${id}`);
      // A story whose issues you changed still lists them all, so the new pieces would only repeat it.
      const whole = Boolean(edit?.issues);
      for (const piece of rest) {
        if (whole || note(`gone:${id}`)) setNote(`gone:${piece.id}`, 1);
        if (note(`passed:${id}`)) setNote(`passed:${piece.id}`, 1);
        // A series you chose for the story is meant for its pieces too.
        for (const [key, link] of noted<Link>('series')) if (key.startsWith(`${id}|`)) setNote(`series:${piece.id}${key.slice(id.length)}`, link);
      }
      if (whole) continue;
      let previous = id;
      for (const piece of rest) {
        const carried: Edit = { ...(edit?.lane && { lane: edit.lane }), ...(edit?.after !== undefined && { after: previous }) };
        if (Object.keys(carried).length) setNote(`edit:${piece.id}`, carried);
        previous = piece.id;
      }
      // What you put after the story now follows its last piece.
      for (const [other, change] of noted<Edit>('edit')) if (change.after === id && !pieces.includes(other)) setNote(`edit:${other}`, { ...change, after: previous });
      db.prepare('UPDATE timeline_added SET after = ? WHERE after = ?').run(previous, id);
      const wish = note<Wish>(`reading:${id}`);
      // Put aside is put aside, all of it. Started goes to the piece you are in.
      if (wish && !wish.on) for (const piece of rest) setNote(`reading:${piece.id}`, wish);
      if (wish?.on) {
        const { items } = look();
        const lists = [first, ...rest].map((e) => ({ e, list: items(e).list }));
        const next = waiting(lists.flatMap((p) => p.list))[0];
        const home = lists.find((p) => next && p.list.includes(next))?.e.id;
        if (home && home !== id) { setNote(`reading:${id}`, null); setNote(`reading:${home}`, wish); }
      }
    }
    for (const [id, name] of [['dc-arrow2b', 'green arrow'], ['dc-gr1', 'grayson']]) {
      const link = note<Link>(`series:${id}|futures end|`);
      if (link) setNote(`series:${id}|${name} futures end|`, link);
    }
    setNote('synced', 6);
  });
}
