import type { createComics } from '../comics.ts';
import { HttpError } from '../errors.ts';
import { WRITER } from '../people.ts';
import { bits, clean, expand, numberOf, rearrange } from '../ranges.ts';
import type { State } from '../state.ts';
import { TIMELINE } from '../timeline-data.ts';
import type { Matcher } from './match.ts';
import type { Notes } from './notes.ts';
import { type Order, ownNumber, written } from './order.ts';
import type { Edit, Entry, OwnPart, OwnRow, Part, Publisher, Wanted } from './types.ts';

/** What was typed for a part, whatever way it was spaced. */
const same = (text: string) => text.replace(/\s*[-–]\s*/g, '-').replace(/[,;\s]+/g, ' ').trim();

/** Your own entries, and your changes to the stories that came with the app. */
export function createEditor(state: State, comics: ReturnType<typeof createComics>, { shipped, entriesOf, entry, publisherOf }: Order, { issuesOf, look }: Matcher, { note, setNote }: Notes) {
  const { db } = state;
  /** "1-6, 8, 12+" as the numbers of a series. Nothing means all of them. A plus, or nothing, keeps up with new issues. */
  function numbersFrom(wanted: string, s: { name: string; issues: { number: string }[] }): [string, 0 | 1] {
    const all = s.issues.map(numberOf);
    const place = (n: string) => {
      const at = all.indexOf(clean(n));
      if (at < 0) throw new HttpError(400, `${s.name} has no issue ${n}.`);
      return at;
    };
    if (!all.length) throw new HttpError(400, `${s.name} has no issues yet.`);
    if (!wanted.trim()) return [all.join(' '), 1];
    let open: 0 | 1 = 0;
    const out = bits(wanted).flatMap((bit) => {
      const range = /^#?([^-+#]+)(?:-#?([^-+#]+)|(\+))$/.exec(bit);
      open = range?.[3] ? 1 : 0;
      if (!range) return [all[place(bit.replace(/^#/, ''))]!];
      const [a, b] = [place(range[1]!), range[3] ? all.length - 1 : place(range[2]!)];
      if (b < a) throw new HttpError(400, `${bit} runs backwards.`);
      return all.slice(a, b + 1);
    });
    return [[...new Set(out)].join(' '), open];
  }
  /** Who wrote these issues, going by the first and the last. A story can be saved without. */
  async function writersOf(ids: number[]) {
    const names = new Set<string>();
    try {
      for (const id of new Set([ids[0]!, ids.at(-1)!])) for (const c of (await comics.issueDetails(id)).credits) if (c.roles.some((r) => WRITER.test(r))) names.add(c.name);
    } catch { /* over the limit, or offline */ }
    return names.size > 3 ? `${[...names].slice(0, 2).join(', ')} and others` : [...names].join(', ');
  }
  function check(publisher: Publisher, w: Wanted) {
    if (!w.title) throw new HttpError(400, 'Give it a title.');
    if (!TIMELINE[publisher].lanes.some((l) => l.key === w.lane)) throw new HttpError(400, 'Choose a universe.');
    if (!w.parts.length || w.parts.length > 30) throw new HttpError(400, 'Choose at least one series.');
  }
  /** After itself, or after something that follows it, would lose both. */
  function checkPlace(publisher: Publisher, after: string, id: string) {
    if (after && !entriesOf(publisher).some((o) => o.id === after)) throw new HttpError(400, 'Choose where it goes.');
    // A story you removed still stands between the one before it and the one behind it.
    const all = entriesOf(publisher, true);
    const seen = new Set<string>();
    for (let up = after; up && !seen.has(up); up = all.find((o) => o.id === up)?.after ?? '') {
      if (up === id) throw new HttpError(400, 'It can’t go after itself, or after a story placed behind it.');
      seen.add(up);
    }
  }
  /** One of your parts, from a series and what you typed. */
  async function partFrom(series: number, numbers: string, before: OwnPart[] = []): Promise<OwnPart> {
    const s = await comics.getSeries(series);
    const [list, open] = numbersFrom(numbers, s);
    const chosen = new Set(list.split(' '));
    const known = before.find((p) => p[2] === s.id && p[3] === list)?.[5];
    return [s.name, s.year, s.id, list, open, known || (await writersOf(s.issues.filter((i) => chosen.has(numberOf(i))).map((i) => i.id)))];
  }
  async function save(publisher: Publisher, w: Wanted, own?: number) {
    check(publisher, w);
    const row = own ? db.prepare('SELECT after, parts FROM timeline_added WHERE id = ?').get(own) : undefined;
    let after = w.after;
    if (row) {
      const order = entriesOf(publisher);
      // What the form holds when you leave the place alone. A story you removed isn't listed there, and yours stays behind it.
      const shown = order.find((o) => o.id === row.after)?.id ?? order[order.findIndex((o) => o.id === `own-${own}`) - 1]?.id ?? '';
      if (w.after === shown) after = String(row.after);
    }
    if (after === w.after) checkPlace(publisher, after, `own-${own}`);
    const before = JSON.parse(String(row?.parts ?? '[]')) as OwnPart[];
    const e = before.length ? entry(`own-${own}`) : null;
    const now = e ? look().items(e).list : [];
    const parts: OwnPart[] = [];
    for (const { from, series, numbers } of w.parts) {
      const old = from === null || from === undefined ? undefined : before[from];
      // A part you left as it was stays exactly that: reading its range again could take in issues that came out since.
      const kept = old && (series === old[2] || series === note<number>(`moved:${old[2]}`)) && same(written(e!, from!, now.filter((i) => i.part === from))) === same(numbers);
      if (!kept) { parts.push(await partFrom(series, numbers, before)); continue; }
      // Only the last part grows. One that becomes the last by this save doesn't start to.
      const becomesLast = parts.length === w.parts.length - 1 && from !== before.length - 1;
      parts.push(becomesLast ? [old[0], old[1], old[2], old[3], 0, old[5]] : old);
    }
    const values = [publisher, after, w.lane, w.title, w.main ? 1 : 0, w.about, JSON.stringify(parts)] as const;
    if (!own) return `own-${db.prepare('INSERT INTO timeline_added (publisher, after, lane, title, main, about, parts) VALUES (?, ?, ?, ?, ?, ?, ?)').run(...values).lastInsertRowid}`;
    db.prepare('UPDATE timeline_added SET publisher = ?, after = ?, lane = ?, title = ?, main = ?, about = ?, parts = ? WHERE id = ?').run(...values, own);
    return `own-${own}`;
  }
  /** Changes a story that came with the app. Only what differs from it is kept. */
  async function change(publisher: Publisher, id: string, w: Wanted) {
    const e = entry(id);
    const base = shipped[publisher].find((o) => o.id === id)!;
    check(publisher, w);
    const { items } = look();
    const { list: now, used } = items(e);
    const parts: Part[] = [], wanted: { from: number | null; numbers: string[] | null }[] = [];
    const seen = new Set<number>();
    let open = false, touched = w.parts.length !== e.parts.length;
    for (const { from, series, numbers } of w.parts) {
      const old = from === null || seen.has(from) ? undefined : e.parts[from];
      if (!old) {
        if (!series) throw new HttpError(400, 'Say which series.');
        const [name, year, found, list, more, writers] = await partFrom(series, numbers);
        parts.push({ name, year, series: found, ...(writers && { writers }) });
        wanted.push({ from: null, numbers: list.split(' ') });
        [open, touched] = [Boolean(more), true];
        continue;
      }
      seen.add(from!);
      parts.push(old);
      const mine = now.filter((i) => i.part === from);
      const shown = written(e, from!, mine);
      if (same(shown) === same(numbers)) { wanted.push({ from, numbers: null }); open = Boolean(e.open) && e.list.at(-1)!.part === from; continue; }
      touched = true;
      const s = used.get(from!);
      if (s) await comics.getSeries(s.id).catch(() => null);
      const all = s ? issuesOf(look().byId.get(s.id) ?? s).inOrder.map(numberOf) : [];
      if (!numbers.trim() && !all.length) throw new HttpError(400, `Say which issues of ${old.name}.`);
      const typed = numbers.trim() ? expand(numbers) : { numbers: all, from: all.at(-1) };
      if ('wrong' in typed) throw new HttpError(400, typed.wrong);
      const list = typed.numbers.map(clean);
      if (typed.from) {
        const known = all.length ? all : mine.map((i) => i.number);
        const at = known.indexOf(clean(typed.from));
        if (at >= 0) list.push(...known.slice(at + 1));
      }
      const { find } = look();
      const had = new Set(mine.map((i) => clean(i.number)));
      const wrong = s && list.find((n) => !had.has(n) && !find(e, old, n, true));
      if (wrong) throw new HttpError(400, `${old.name} has no issue ${wrong}.`);
      // Numbers keep the way the story writes them, so that what stays is recognised.
      const as = new Map(mine.map((i) => [clean(i.number), i.number]));
      wanted.push({ from, numbers: [...new Set(list)].map((n) => as.get(n) ?? n) });
      open = Boolean(typed.from);
    }
    const order = entriesOf(publisher);
    const before = order[order.findIndex((o) => o.id === id) - 1]?.id ?? '';
    const last = note<Edit>(`edit:${id}`);
    if (w.after !== before) checkPlace(publisher, w.after, id);
    const after = w.after !== before ? w.after : last?.after;
    // A story that keeps growing has issues that are not in its list yet.
    const list = touched ? rearrange(now.map(({ part, number }, i) => ({ part, number, ...(e.list[i]?.added && { added: 1 as const }) })), wanted) : [];
    if (touched && !list.length) throw new HttpError(400, 'Choose at least one issue.');
    const edit: Edit = {
      ...(w.title !== base.title && { title: w.title }), ...(w.about !== base.about && { about: w.about }), ...(w.how !== (base.how ?? '') && { how: w.how }), ...(w.lane !== base.lane && { lane: w.lane }),
      ...(after !== undefined && { after }), ...(touched ? { issues: { parts, list, open } } : last?.issues && { issues: last.issues }),
    };
    setNote(`edit:${id}`, Object.keys(edit).length ? edit : null);
    return id;
  }
  /** Back to how it came with the app. Your version is kept aside once, for undo. */
  function reset(id: string) {
    const edit = note<Edit>(`edit:${id}`);
    if (!edit) throw new HttpError(404, 'That is as it came.');
    db.transaction(() => { setNote(`was:${id}`, edit); setNote(`edit:${id}`, null); });
    return { id };
  }
  function redo(id: string) {
    const edit = note<Edit>(`was:${id}`);
    if (!edit) throw new HttpError(404, 'There is nothing to put back.');
    db.transaction(() => { setNote(`edit:${id}`, edit); setNote(`was:${id}`, null); });
  }
  /** Takes a story that came with the app out of the timeline, or puts it back where it was. What you read stays read. */
  function hide(id: string, on: boolean) {
    if (!shipped[publisherOf(id)].some((e) => e.id === id)) throw new HttpError(404, 'That is not in the timeline.');
    setNote(`gone:${id}`, on ? 1 : null);
  }
  /** Whatever followed it now follows what it followed. The answer puts it back. */
  function remove(id: string) {
    const own = Number(ownNumber(id) ?? 0);
    const row = db.prepare('SELECT * FROM timeline_added WHERE id = ?').get(own) as unknown as OwnRow | undefined;
    if (!row) throw new HttpError(404, 'That is not one of your entries.');
    const followers = (db.prepare('SELECT id FROM timeline_added WHERE after = ?').all(id) as { id: number }[]).map((r) => r.id);
    db.transaction(() => {
      db.prepare('UPDATE timeline_added SET after = ? WHERE after = ?').run(row.after, id);
      db.prepare('DELETE FROM timeline_added WHERE id = ?').run(own);
    });
    return { row, followers };
  }
  function restore({ row, followers }: { row: OwnRow; followers: number[] }) {
    const { id, publisher, after, lane, title, main, about, parts } = row;
    if (!TIMELINE[publisher] || !Array.isArray(JSON.parse(parts))) throw new HttpError(400, 'That can’t be put back.');
    db.transaction(() => {
      db.prepare('INSERT OR REPLACE INTO timeline_added (id, publisher, after, lane, title, main, about, parts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, publisher, after, lane, title, main, about, parts);
      for (const f of followers) db.prepare('UPDATE timeline_added SET after = ? WHERE id = ?').run(`own-${id}`, f);
    });
  }
  return { save, change, reset, redo, hide, remove, restore };
}
