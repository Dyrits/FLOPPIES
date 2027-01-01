import { exportCount, exportJson, exportList, exportWhole, exportWord, wrongExport } from './backup.ts';
import type { createComics } from './comics.ts';
import { HttpError, positiveId, shortText } from './errors.ts';
import type { Retries } from './retries.ts';
import type { State } from './state.ts';
import { parseStandings } from './status.ts';
import { isPublisher } from './timelines.ts';
import { createEditor } from './timeline/editor.ts';
import { createLookup } from './timeline/lookup.ts';
import { createMatcher } from './timeline/match.ts';
import { migrate } from './timeline/migrate.ts';
import { createOrder, type Order, ownNumber } from './timeline/order.ts';
import type { Publisher, Wanted } from './timeline/types.ts';
import { createViews } from './timeline/views.ts';
import { createWishes } from './timeline/wishes.ts';

export { createOrder } from './timeline/order.ts';
export type { Publisher, TimelineData, TimelineEntry } from './timeline/types.ts';

/** The series of an own story: each a name, a year, a series number and its issue numbers. One bad part would stop the timeline from opening. */
const readableParts = (parts: unknown) => Array.isArray(parts) && parts.length > 0
  && parts.every((p) => Array.isArray(p) && typeof p[0] === 'string' && (p[1] === null || typeof p[1] === 'number') && Number.isSafeInteger(p[2]) && typeof p[3] === 'string');
const TIMELINE_NOTES = /^(series|passed|reading|edit|was|gone):/;

/** The reading order of each publisher's stories. It holds issues, never editions, and what you have read of it follows from your log. */
export function createTimeline(state: State, comics: ReturnType<typeof createComics>, retries: Retries, order: Order = createOrder(state)) {
  const { db } = state;
  const matcher = createMatcher(state, order);
  const wishes = createWishes(state, order, matcher);
  const { page, story } = createViews(state, order, matcher);
  const { match, correct } = createLookup(state, comics, order, matcher, wishes, retries);
  const editor = createEditor(state, comics, order, matcher);
  migrate(state, order, matcher, wishes);
  const { lastRead, followSeries, advance } = wishes;

  const create = (publisher: Publisher, wanted: Wanted) => editor.save(publisher, wanted);
  const update = (id: string, wanted: Wanted) => {
    const own = ownNumber(id);
    const publisher = order.publisherOf(id);
    return own ? editor.save(publisher, wanted, positiveId(own)) : editor.change(publisher, id, wanted);
  };
  const remove = (id: string) => (id.startsWith('own-') ? editor.remove(id) : editor.reset(id));

  /** Applies one change to a story: skip, hide, collect, start/pause, or set one series's hold. */
  function patch(id: string, body: Record<string, unknown>) {
    if (typeof body.passed === 'boolean') {
      order.entry(id);
      state.setNote(`passed:${id}`, body.passed ? 1 : null);
      return { ok: true };
    }
    if (typeof body.removed === 'boolean') {
      editor.hide(id, body.removed);
      return { ok: true };
    }
    if (body.library === true) return wishes.collect(id);
    if (typeof body.reading === 'boolean') return wishes.startOrPause(id, body.reading);
    if (body.series && (body.hold === 'reading' || body.hold === 'paused' || body.hold === 'dropped')) {
      return wishes.status(id, positiveId(body.series), body.hold);
    }
    throw new HttpError(400, 'Nothing to change.');
  }

  /** Puts back an undone status change, a reset edit, or a removed own story. */
  function undo(body: Record<string, unknown>) {
    const { row, followers, status } = body;
    if (status && typeof status === 'object') {
      const s = status as Record<string, unknown>;
      wishes.putBack({ id: shortText(s.id, 40), wish: (s.wish as { on: boolean; after: number } | null) ?? null, passed: Boolean(s.passed), series: parseStandings(s.series) });
      return;
    }
    if (!row) {
      editor.redo(shortText(body.id, 40));
      return;
    }
    const r = row as Record<string, unknown>;
    if (!isPublisher(r.publisher)) throw new HttpError(404, 'There is no timeline for that.');
    editor.restore({
      row: { ...(r as unknown as Parameters<typeof editor.restore>[0]['row']), id: positiveId(r.id), publisher: r.publisher },
      followers: (Array.isArray(followers) ? followers : []).map(positiveId),
    });
  }

  /** Restores the timeline portion of a Floppies export inside the caller's transaction. */
  function restoreExport(raw: unknown): number {
    const section = (raw && typeof raw === 'object' ? raw : null) as Record<string, unknown> | null;
    if (!section) throw wrongExport();
    const [added, notes] = [exportList(section.added), exportList(section.notes)];
    let stories = 0;

    // Your own stories keep their number if it is free. Where it isn't, whatever pointed at the old one follows.
    const renamed = new Map<string, string>();
    const rows = added.map((row) => {
      const [id, publisher, after, lane, title, main, about, parts] = [exportWhole(row.id), exportWord(row.publisher), exportWord(row.after) ?? '', exportWord(row.lane), exportWord(row.title), row.main ? 1 : 0, exportWord(row.about) ?? '', exportWord(row.parts)];
      if (!isPublisher(publisher) || !lane || !title || !parts || !readableParts(exportJson(parts))) throw wrongExport();
      const sameRow = db.prepare('SELECT id FROM timeline_added WHERE publisher = ? AND lane = ? AND title = ? AND about = ? AND parts = ?').get(publisher, lane, title, about, parts);
      let now = Number(sameRow?.id ?? 0);
      if (!now) {
        const free = !db.prepare('SELECT 1 FROM timeline_added WHERE id = ?').get(id);
        now = db.prepare('INSERT INTO timeline_added (id, publisher, after, lane, title, main, about, parts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(free ? id : null, publisher, after, lane, title, main, about, parts).lastInsertRowid;
        stories++;
      }
      renamed.set(`own-${id}`, `own-${now}`);
      return { now, after, fresh: !sameRow };
    });
    for (const { now, after, fresh } of rows) if (fresh && renamed.has(after)) db.prepare('UPDATE timeline_added SET after = ? WHERE id = ?').run(renamed.get(after)!, now);

    for (const entry of notes) {
      const [key, value] = [exportWord(entry.key), exportWord(entry.value)];
      if (!key || value === null || !TIMELINE_NOTES.test(key)) continue;
      const kind = key.slice(0, key.indexOf(':'));
      const at = kind === 'series' ? key : `${kind}:${renamed.get(key.slice(kind.length + 1)) ?? key.slice(kind.length + 1)}`;
      let data = exportJson(value) as Record<string, unknown>;
      if ((kind === 'edit' || kind === 'was') && renamed.has(String(data?.after))) data = { ...data, after: renamed.get(String(data.after)) };
      // A series chosen for a story counts over a search that found nothing here, and is fetched when the story comes up.
      if (kind === 'series') data = { series: exportCount(data?.series), tried: 0 };
      const here = state.note<Record<string, unknown>>(at);
      if (here === null || (kind === 'series' && data.series && !here.series)) state.setNote(at, data);
    }
    return stories;
  }

  return {
    page, story, match, correct, create, update, remove, patch, undo,
    lastRead, followSeries, advance,
    exported: () => ({ added: db.prepare('SELECT * FROM timeline_added').all(), notes: db.prepare('SELECT * FROM timeline_notes').all() }),
    restoreExport,
  };
}
